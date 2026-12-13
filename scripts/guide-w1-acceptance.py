#!/usr/bin/env python3
"""Isolated-profile GUI acceptance for the W1 guidance panel (C4).

Proves the whole first-run -> authorization flow through the real web UI,
against a throw-away DSH home/profile, with a deterministic model and no
credentials:

    load GUI -> create the parent session (one mock-model turn)
    -> open the native `guide-panel` right-sidebar tab
    -> first-run wizard visible, `.guide/PROJECT.md` absent
    -> fill the goal, click one-click create
    -> project brief exists with W1, thread recorded, authorization card shown
    -> click 规划 -> confirmation card shows `/guide-mode plan W1` + criteria
    -> confirm -> child runtime record `mode=plan`, `grant.workItemId=W1`,
       child events carry `command/run` `/guide-mode plan W1` + `command/done`
    -> click 执行 -> confirm -> `mode=execute`
    -> click 暂停 -> `mode=discuss`, `paused=true`
    -> click 讨论 -> `mode=discuss`, `paused=false`

Safety boundaries (hard-coded, not conventions):

* Everything the run creates lives under `.scratch/guide-w1-acceptance/<run-id>`.
* The live DSH home and the live desktop profile are only READ (hashes + PIDs
  are recorded before/after and the run fails if either changed). No file below
  them is created, changed or removed.
* The live port (14224) is refused; every run picks a fresh free port.
* The isolated profile's non-guide `node_modules` entries are Windows junctions
  into the live profile's `node_modules`; the seven `@local` guide packages and
  the browser fixture are COPIED into the isolated profile (junctions would
  break the preset's dynamic `@deepseek-ai/dsh-session` import).
* No credential is copied into `.scratch`: the deterministic `li-deterministic`
  model is registered by `scripts/validation/guide-w1-fixture.mjs`. Any
  credential file the isolated Host materializes is deleted after it stops, and
  the one-time token URL is redacted from the Host logs and never written to
  evidence.
* Only the recorded isolated Host PID tree is stopped in `finally`.

The script exits 0 only when every required assertion passed, the evidence
screenshots exist, and the live profile PIDs/hashes are unchanged.

Usage:
    python scripts/guide-w1-acceptance.py
    python scripts/guide-w1-acceptance.py --run-id w1-c4 --keep-failure-shots
"""
from __future__ import annotations

import argparse
import asyncio
import hashlib
import json
import os
import re
import secrets
import shutil
import socket
import subprocess
import sys
import time
import traceback
import uuid
from datetime import datetime, timezone
from pathlib import Path

import psutil
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parent.parent
DSH_INSTALL = Path(os.environ.get("LOCALAPPDATA", Path.home() / "AppData/Local")) / "Programs/DeepSeek Harness"
EXE = DSH_INSTALL / "DeepSeek Harness.exe"
CLI = DSH_INSTALL / "resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js"
EDGE = Path(r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe")
USER_HOME = Path.home()
LIVE_HOME = USER_HOME / ".dsh"
LIVE_PROFILE = LIVE_HOME / "profiles" / "desktop"
LIVE_PORT = 14224
PROFILE_NAME = "acceptance"
OUTPUT_ROOT = ROOT / ".scratch" / "guide-w1-acceptance"

# The seven workspace guide packages, copied into the isolated profile's @local
# (copy, not junction: the preset dynamically imports @deepseek-ai/dsh-session,
# which only resolves when the package lives below the profile).
GUIDE_PACKAGES = {
    "dsh-guide-admission": ROOT / "guide-admission",
    "dsh-guide-goal-adapter": ROOT / "guide-goal-adapter",
    "dsh-guide-manager": ROOT / "guide-manager",
    "dsh-guide-panel": ROOT / "guide-panel",
    "dsh-guide-preset": ROOT / "guide-preset",
    "dsh-guide-shield": ROOT / "guide-shield",
    "dsh-guide-sidebar-adapter": ROOT / "guide-sidebar-adapter",
}
BROWSER_FIXTURE_DIR = ROOT / "guide-sidebar-adapter" / "test" / "browser-fixture"
BROWSER_FIXTURE_NAME = "dsh-guide-browser-fixture"
HOST_FIXTURE = ROOT / "scripts" / "validation" / "guide-w1-fixture.mjs"

BUNDLES = [
    "@deepseek-ai/dsh-base",
    "@deepseek-ai/dsh-web-app",
    *[f"@local/{name}" for name in GUIDE_PACKAGES],
    f"@local/{BROWSER_FIXTURE_NAME}",
]

GOAL = "验收 W1 授权入口与首次向导"
PARENT_MESSAGE = "请用一句话说明你当前在做什么。"

# Console noise that says nothing about the guidance panel in an isolated,
# offline desktop shell. Everything else of type `error` is reported.
CONSOLE_IGNORE = (
    "WebSocket is closed before the connection is established",
    "Failed to load resource: the server responded with a status of 404",
    "Failed to load resource: net::ERR_",
    "favicon",
    "EventSource",
    "HMR",
    "ResizeObserver loop",
    "503 (Service Unavailable)",
)

SCREENSHOTS = ("wizard.png", "auth.png", "confirm.png", "after-plan.png", "after-pause.png")
EXTRA_SCREENSHOTS = ("after-execute.png", "after-discuss.png")


# ---------------------------------------------------------------------------
# small helpers
# ---------------------------------------------------------------------------

def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def write_json(path: Path, value) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def tail_text(path: Path, limit: int = 6000) -> str:
    try:
        text = path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return ""
    return text[-limit:]


def strip_ansi(text: str) -> str:
    return re.sub(r"\x1b\[[0-9;?]*[ -/]*[@-~]", "", text)


def truncate(value, limit: int = 8000):
    if isinstance(value, str):
        return value[:limit]
    try:
        text = json.dumps(value, ensure_ascii=False)
    except (TypeError, ValueError):
        text = str(value)
    if len(text) <= limit:
        return value
    return text[:limit] + f"…<truncated {len(text) - limit} chars>"


def live_snapshot() -> dict:
    """Durable live state: desktop-profile owner PIDs + key profile file hashes."""
    pids = {}
    for process in psutil.process_iter(["pid", "name", "create_time", "cmdline"]):
        if process.info["name"] != "DeepSeek Harness.exe":
            continue
        command = " ".join(process.info.get("cmdline") or []).replace("/", "\\").lower()
        if "profiles\\desktop" in command or ".dsh\\profiles\\desktop" in command:
            # String keys so a JSON round-trip of evidence cannot change equality.
            pids[str(process.info["pid"])] = process.info["create_time"]
    hashes = {}
    for name in ("package.json", "cordis.patch.yml", "cordis.yml",
                 "node_modules/.modules.yaml", "node_modules/.pnpm-workspace-state-v1.json"):
        path = LIVE_PROFILE / name
        if path.is_file():
            hashes[name] = digest(path)
    return {"pids": pids, "hashes": hashes}


def asar_path_exists(path: Path) -> bool:
    """Check a path inside app.asar: only the Electron runtime can see it."""
    try:
        result = subprocess.run(
            [str(EXE), "-e", "process.exit(require('node:fs').existsSync(process.argv[1]) ? 0 : 1)", str(path)],
            env={**os.environ, "ELECTRON_RUN_AS_NODE": "1"},
            capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=30)
        return result.returncode == 0
    except Exception:  # noqa: BLE001
        return False


def free_port() -> int:
    for _ in range(20):
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        if port != LIVE_PORT:
            return port
    raise RuntimeError("could not pick a port distinct from the live port")


def run(args, cwd=None, env=None, timeout=180) -> subprocess.CompletedProcess:
    result = subprocess.run(args, cwd=cwd, env=env, capture_output=True, text=True,
                            encoding="utf-8", errors="replace", timeout=timeout)
    if result.returncode != 0:
        raise RuntimeError(f"command failed {args!r}\nstdout:\n{result.stdout}\nstderr:\n{result.stderr}")
    return result


def make_junctions(links: list[dict], plan_path: Path) -> None:
    """Create all links in one PowerShell process (junctions need no privilege)."""
    if not links:
        return
    write_json(plan_path, links)
    script = (
        "$ErrorActionPreference = 'Stop'; "
        f"$items = Get-Content -LiteralPath '{str(plan_path).replace(chr(39), chr(39) * 2)}' -Raw -Encoding UTF8 "
        "| ConvertFrom-Json; "
        "$failed = @(); "
        "foreach ($item in $items) { "
        "  try { New-Item -ItemType Junction -Path $item.link -Target $item.target -Force | Out-Null } "
        "  catch { $failed += ($item.link + ' :: ' + $_.Exception.Message) } "
        "}; "
        "if ($failed.Count -gt 0) { $failed | ForEach-Object { Write-Output $_ }; exit 1 }; "
        "Write-Output ('junction-ok ' + $items.Count)"
    )
    run(["pwsh", "-NoProfile", "-NonInteractive", "-Command", script], timeout=300)


def copy_guide_package(source: Path, target: Path) -> None:
    if not (source / "package.json").is_file():
        raise RuntimeError(f"workspace guide package missing package.json: {source}")
    shutil.copytree(source, target, ignore=shutil.ignore_patterns(
        "node_modules", ".git", "__pycache__", "*.log", ".scratch"))


# ---------------------------------------------------------------------------
# isolated profile
# ---------------------------------------------------------------------------

# Minimal user layer: locale + chat transcript shape + no-secret model wiring.
# `welcomeNoticeVersion` skips the preview notice; the account section mirrors
# the live non-secret completion marker so no first-run account modal appears.
PATCH_TEMPLATE = """\
# Isolated W1 GUI acceptance profile user layer (generated per run).
- id: locale
  name: "@deepseek-ai/dsh-client-locale"
  config:
    preference: zh
- id: ui-chat
  name: "@deepseek-ai/dsh-client-ui-chat"
  config:
    transcriptView: verbose
    performanceUsage: detailed
- id: ui-settings-general
  name: "@deepseek-ai/dsh-client-ui-settings-general"
  config:
    # Current WELCOME_NOTICE_VERSION in dsh-client-ui-settings-models; an exact
    # match acknowledges the preview notice so its blocking modal never opens
    # (the modal makes the app root inert, which would swallow the composer).
    welcomeNoticeVersion: 2026-09-28.1
- id: ui-settings-account
  name: "@deepseek-ai/dsh-client-ui-settings-account"
  config:
    version: 1
    step: done
    usage: detailed
    developerTools: true
    purpose: null
    process: standard
    completion: api-key
# No approval prompt may block the isolated flow; writes stay inside the
# isolated workspace (workspace-write + approval never).
- id: permission
  name: "@deepseek-ai/dsh-permission-presets"
  config:
    presets:
      read-only:
        sandbox: read-only
        approval: ask
      workspace-write:
        sandbox: workspace-write
        approval: never
      danger-full-access:
        sandbox: danger-full-access
        approval: never
    defaultPreset: workspace-write
# Deterministic offline model (also imported from home/settings.yaml).
- id: agent-default-model
  name: "@deepseek-ai/dsh-agent-default-model"
  config:
    provider: li-deterministic
    model: mock
- insert:
    - id: guide-w1-fixture
      name: '{host_fixture}'
"""

SETTINGS_TEMPLATE = """\
# Imported once by the isolated Host into its settings store, then renamed to
# settings.yaml.imported. Non-secret: the deterministic model registered by the
# guide-w1-fixture host plugin.
agent-default-model:
  provider: li-deterministic
  model: mock
"""


def build_isolated_profile(run_dir: Path) -> dict:
    """Create <run>/home/profiles/acceptance with copied guide packages."""
    home = run_dir / "home"
    profile = home / "profiles" / PROFILE_NAME
    workspace = run_dir / "workspace"
    if profile.exists():
        raise RuntimeError(f"isolated profile already exists: {profile}")
    if not LIVE_PROFILE.is_dir():
        raise RuntimeError(f"live desktop profile not found: {LIVE_PROFILE}")
    live_modules = LIVE_PROFILE / "node_modules"
    if not live_modules.is_dir():
        raise RuntimeError(f"live node_modules not found: {live_modules}")

    workspace.mkdir(parents=True)
    profile.mkdir(parents=True)
    modules = profile / "node_modules"
    modules.mkdir()

    links: list[dict] = []
    copied: list[dict] = []
    for entry in os.scandir(live_modules):
        if entry.name == "@local":
            continue
        link_path = modules / entry.name
        if entry.is_symlink():
            target = Path(os.path.realpath(entry.path))
            if target.is_dir():
                links.append({"link": str(link_path), "target": str(target)})
            else:
                shutil.copy2(entry.path, link_path)
                copied.append({"link": str(link_path), "from": str(target), "kind": "symlink-file"})
        elif entry.is_dir():
            links.append({"link": str(link_path), "target": str(entry.path)})
        else:
            shutil.copy2(entry.path, link_path)
            copied.append({"link": str(link_path), "from": str(entry.path), "kind": "file"})

    local = modules / "@local"
    local.mkdir()
    dependencies = {}
    for name, source in GUIDE_PACKAGES.items():
        copy_guide_package(source, local / name)
        manifest = json.loads((source / "package.json").read_text(encoding="utf-8"))
        dependencies[f"@local/{name}"] = str(manifest.get("version", "0.0.0"))
        copied.append({"link": str(local / name), "from": str(source), "kind": "copy-dir"})
    copy_guide_package(BROWSER_FIXTURE_DIR, local / BROWSER_FIXTURE_NAME)
    copied.append({"link": str(local / BROWSER_FIXTURE_NAME), "from": str(BROWSER_FIXTURE_DIR), "kind": "copy-dir"})
    dependencies[f"@local/{BROWSER_FIXTURE_NAME}"] = "1.0.0"

    make_junctions(links, run_dir / "plan-node-modules.json")

    # Fail loudly if a junction did not materialize before the Host boots.
    checks = {
        "@deepseek-ai/dsh-base (installation)": modules / "@deepseek-ai",
        "@local/dsh-guide-panel/package.json": local / "dsh-guide-panel" / "package.json",
        "@local/dsh-guide-preset/package.json": local / "dsh-guide-preset" / "package.json",
        "@local/dsh-guide-sidebar-adapter/client.js": local / "dsh-guide-sidebar-adapter" / "client.js",
        "@local/dsh-guide-browser-fixture/client.js": local / BROWSER_FIXTURE_NAME / "client.js",
    }
    missing = [name for name, path in checks.items() if not path.exists()]
    if missing:
        raise RuntimeError(f"isolated node_modules entries missing: {missing}")

    manifest = {
        "name": f"dsh-profile-{PROFILE_NAME}",
        "private": True,
        "dependencies": dependencies,
        "dsh": {"profile": {"bundles": list(BUNDLES)}},
    }
    (profile / "package.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n",
                                          encoding="utf-8")
    (profile / "cordis.patch.yml").write_text(
        PATCH_TEMPLATE.replace("{host_fixture}", HOST_FIXTURE.as_posix()), encoding="utf-8")

    # One default workspace owned by this run.
    workspace_json = home / "storages" / "workspace.json"
    workspace_json.parent.mkdir(parents=True, exist_ok=True)
    wid = str(uuid.uuid4())
    stamp = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    write_json(workspace_json, {
        "unit": {"name": "workspace", "version": 2},
        "global": {
            "initialized": True,
            "workspaceIds": [wid],
            "archivedSessionIds": [],
            "pinnedSessionIds": [],
            "defaultWorkspaceId": wid,
        },
        "tables": {"workspaces": {wid: {
            "path": str(workspace),
            "title": "guide-w1-acceptance",
            "sessionIds": [],
            "createdAt": stamp,
            "updatedAt": stamp,
        }}},
    })

    # The legacy settings document is imported by the settings service after the
    # Loader settles, then renamed to settings.yaml.imported (no credentials).
    (home / "settings.yaml").write_text(SETTINGS_TEMPLATE, encoding="utf-8")

    return {
        "home": str(home),
        "profile": str(profile),
        "workspace": str(workspace),
        "workspaceId": wid,
        "junctions": links,
        "copied": copied,
        "bundles": list(BUNDLES),
        "hostFixture": str(HOST_FIXTURE),
        "probeRoute": "/probe-w1",
    }


def credential_files(home: Path) -> list[Path]:
    """Credential material the isolated Host may have materialized.

    Only real files below the run's home are considered. The profile's
    `node_modules` contains junctions into the live profile, so junctioned
    descendants are pruned and every candidate must resolve back below the
    isolated home; a live file must never look removable.
    """
    found: list[Path] = []
    if str(home) in ("", "."):
        return found
    try:
        root = home.resolve()
    except OSError:
        return found
    for directory, dirnames, filenames in os.walk(home, followlinks=False):
        current = Path(directory)
        kept = []
        for name in dirnames:
            candidate = current / name
            try:
                if candidate.is_symlink():
                    continue
                if hasattr(candidate, "is_junction") and candidate.is_junction():
                    continue
                if root not in candidate.resolve().parents:
                    continue
            except OSError:
                continue
            kept.append(name)
        dirnames[:] = kept
        for name in filenames:
            lower = name.lower()
            if not (lower in (".credentials.yaml", "credentials.yaml")
                    or "credential" in lower or "secret" in lower):
                continue
            path = current / name
            try:
                if root not in path.resolve().parents:
                    continue
            except OSError:
                continue
            found.append(path)
    return found


def scrub_credentials(home: Path) -> list[str]:
    """Delete credential material the isolated Host may have materialized."""
    removed: list[str] = []
    for path in credential_files(home):
        try:
            path.unlink()
            removed.append(str(path))
        except OSError:
            pass
    return removed


def redact_token_in_logs(run_dir: Path, token: str) -> list[str]:
    """Replace the one-time token in every text artifact except evidence (never written)."""
    if not token:
        return []
    redacted = []
    for path in run_dir.rglob("*"):
        if not path.is_file():
            continue
        if path.name in ("evidence.json", "launch.json"):
            continue
        try:
            text = path.read_text(encoding="utf-8")
        except (OSError, UnicodeDecodeError):
            continue
        if token in text:
            path.write_text(text.replace(token, "[redacted]"), encoding="utf-8")
            redacted.append(str(path))
    return redacted


# ---------------------------------------------------------------------------
# page-side JavaScript (defensive: a missing service is evidence, not a crash)
# ---------------------------------------------------------------------------

FIXTURE_PROBE_JS = """() => {
  const ctx = window.__liFixture?.ctx
  if (!ctx) return { fixture: false }
  const safe = (fn) => { try { return fn() } catch (error) { return { error: String(error?.message ?? error) } } }
  const isError = (value) => value !== null && typeof value === 'object' && typeof value.error === 'string'
  const describe = (value) => {
    if (isError(value)) return value
    if (value === null || value === undefined) return { type: String(value) }
    if (typeof value !== 'object') return { type: typeof value }
    return { type: typeof value, keys: Object.keys(value).slice(0, 60) }
  }
  const methodsOf = (value, limit = 80) => {
    if (value === null || typeof value !== 'object') return []
    const out = new Set()
    let node = value
    for (let depth = 0; depth < 4 && node; depth += 1) {
      for (const name of Object.getOwnPropertyNames(node)) {
        if (name === 'constructor') continue
        try { if (typeof value[name] === 'function') out.add(name) } catch {}
      }
      node = Object.getPrototypeOf(node)
    }
    return [...out].slice(0, limit)
  }
  const service = (name) => safe(() => ctx.get(name))
  const sessions = service('sessions')
  const list = isError(sessions) ? undefined : sessions?.list
  const snapshot = list ? safe(() => list.getSnapshot()) : undefined
  const summary = snapshot && !isError(snapshot) ? {
    keys: Object.keys(snapshot).slice(0, 40),
    ids: Array.isArray(snapshot.ids) ? snapshot.ids.slice(0, 40) : null,
    byIdKeys: snapshot.byId && typeof snapshot.byId === 'object' ? Object.keys(snapshot.byId).slice(0, 40) : null,
  } : snapshot
  return {
    fixture: true,
    services: {
      uiWorkspace: describe(service('uiWorkspace')),
      sessions: describe(sessions),
      sidebarRight: describe(service('sidebarRight')),
      sidebarRightTabs: describe(service('sidebarRightTabs')),
      locales: describe(service('locale')),
      modules: describe(service('modules')),
      guidePanelClientCompatibility: safe(() => service('guidePanelClientCompatibility')?.getState?.()),
    },
    uiWorkspaceMethods: methodsOf(service('uiWorkspace')),
    sidebarRightMethods: methodsOf(service('sidebarRight')),
    sidebarRightTabsMethods: methodsOf(service('sidebarRightTabs')),
    sessionSnapshot: summary,
    workspaceSelection: safe(() => ctx.get('uiWorkspace')?.selection?.getSnapshot?.()),
    panelTabDefinition: safe(() => ctx.get('sidebarRightTabs')?.get?.('guide-panel')),
    panelCompatibility: safe(() => ctx.get('guidePanelClientCompatibility')?.getState?.()),
  }
}"""

SESSION_PROBE_JS = """() => {
  const ctx = window.__liFixture?.ctx
  const safe = (fn) => { try { return fn() } catch (error) { return { error: String(error?.message ?? error) } } }
  const sessions = safe(() => ctx?.get?.('sessions'))
  const list = sessions && !sessions.error ? sessions.list : undefined
  const snapshot = list ? safe(() => list.getSnapshot()) : undefined
  const selection = safe(() => ctx?.get?.('uiWorkspace')?.selection?.getSnapshot?.())
  const candidates = []
  if (snapshot && !snapshot.error) {
    for (const key of ['sessionId', 'activeSessionId', 'currentSessionId', 'selectedSessionId']) {
      if (typeof snapshot[key] === 'string') candidates.push(snapshot[key])
    }
  }
  if (selection && !selection.error) {
    for (const key of ['sessionId', 'activeSessionId', 'currentSessionId']) {
      if (typeof selection[key] === 'string') candidates.push(selection[key])
    }
  }
  return {
    ids: snapshot && !snapshot.error && Array.isArray(snapshot.ids) ? snapshot.ids.slice(0, 100) : [],
    byIdKeys: snapshot && !snapshot.error && snapshot.byId && typeof snapshot.byId === 'object'
      ? Object.keys(snapshot.byId).slice(0, 100) : [],
    candidates,
    snapshotKeys: snapshot && !snapshot.error ? Object.keys(snapshot).slice(0, 40) : null,
    selectionKeys: selection && !selection.error && typeof selection === 'object' ? Object.keys(selection).slice(0, 40) : null,
    selection: selection && !selection.error ? selection : null,
    startError: window.__sessionStartError ?? null,
  }
}"""

SESSION_START_JS = """() => {
  const ctx = window.__liFixture?.ctx
  const safe = (fn) => { try { return fn() } catch (error) { return { error: String(error?.message ?? error) } } }
  const workspace = safe(() => ctx?.get?.('uiWorkspace'))
  if (!workspace || workspace.error) return { called: false, reason: 'uiWorkspace-missing', error: workspace?.error }
  if (typeof workspace.startSession !== 'function') {
    return { called: false, reason: 'startSession-missing', methods: Object.keys(workspace).slice(0, 40) }
  }
  try {
    const result = workspace.startSession()
    if (result && typeof result.then === 'function') {
      result.catch((error) => { window.__sessionStartError = String(error?.message ?? error) })
    }
    return { called: true, returnedThenable: Boolean(result && typeof result.then === 'function') }
  } catch (error) {
    return { called: false, reason: 'threw', error: String(error?.message ?? error) }
  }
}"""

OPEN_SESSION_JS = """(sessionId) => {
  const ctx = window.__liFixture?.ctx
  const safe = (fn) => { try { return fn() } catch (error) { return { error: String(error?.message ?? error) } } }
  const workspace = safe(() => ctx?.get?.('uiWorkspace'))
  if (!workspace || workspace.error || typeof workspace.openSession !== 'function') {
    return { ok: false, error: workspace?.error ?? 'openSession-missing' }
  }
  try { workspace.openSession(sessionId); return { ok: true } }
  catch (error) { return { ok: false, error: String(error?.message ?? error) } }
}"""

PANEL_OPEN_JS = """(sessionId) => {
  const ctx = window.__liFixture?.ctx
  const safe = (fn) => { try { return fn() } catch (error) { return { error: String(error?.message ?? error) } } }
  const result = { registered: null, openTab: null, openTabIn: null, expandClicked: false }
  const tabs = safe(() => ctx?.get?.('sidebarRightTabs'))
  if (tabs && !tabs.error && typeof tabs.get === 'function') {
    const definition = safe(() => tabs.get('guide-panel'))
    result.registered = definition && !definition.error
      ? { id: definition.id ?? null, kind: definition.kind ?? null, priority: definition.priority ?? null }
      : (definition ?? null)
  }
  const right = safe(() => ctx?.get?.('sidebarRight'))
  if (!right || right.error) return { ...result, error: right?.error ?? 'sidebarRight-missing' }
  if (typeof right.openTab === 'function') result.openTab = safe(() => right.openTab('guide-panel'))
  if (typeof right.openTabIn === 'function' && typeof sessionId === 'string' && sessionId !== '') {
    result.openTabIn = safe(() => right.openTabIn(sessionId, 'guide-panel'))
  }
  const expand = document.querySelector('[data-sidebar-right-expand]')
  if (expand instanceof HTMLElement && expand.getAttribute('disabled') === null) {
    try { expand.click(); result.expandClicked = true } catch {}
  }
  return result
}"""

REOPEN_PARENT_JS = """(sessionId) => {
  const ctx = window.__liFixture?.ctx
  try {
    const workspace = ctx?.get?.('uiWorkspace')
    if (typeof workspace?.openSession !== 'function') return { ok: false, error: 'openSession-missing' }
    workspace.openSession(sessionId)
    return { ok: true }
  } catch (error) { return { ok: false, error: String(error?.message ?? error) } }
}"""

PANEL_DOM_JS = """() => {
  const visible = (node) => {
    if (!node) return false
    const box = node.getBoundingClientRect()
    return box.width > 0 && box.height > 0
  }
  const read = (selector, limit = 2500) => {
    const node = document.querySelector(selector)
    return node === null ? null : {
      present: true,
      visible: visible(node),
      text: (node.innerText || '').trim().slice(0, limit),
      html: node.outerHTML.slice(0, 5000),
    }
  }
  const actions = [...document.querySelectorAll('[data-guide-action]')].map((node) => ({
    action: node.getAttribute('data-guide-action'),
    disabled: node.disabled === true,
    visible: visible(node),
    text: (node.innerText || '').trim(),
  }))
  const select = document.querySelector('[data-guide-item-select]')
  const projectError = document.querySelector('[data-guide-project-error]')
  const legacy = document.querySelector('[data-guide-legacy-layout]')
  const capacity = document.querySelector('[data-guide-capacity]')
  return {
    wizard: read('[data-guide-wizard]'),
    auth: read('[data-guide-auth]'),
    confirm: read('[data-guide-confirm]'),
    confirmSend: (() => { const node = document.querySelector('[data-guide-confirm-send]'); return node === null ? null : { present: true, visible: visible(node), disabled: node.disabled === true, text: (node.innerText || '').trim() } })(),
    actions,
    selectValue: select instanceof HTMLSelectElement ? select.value : null,
    selectOptions: select instanceof HTMLSelectElement ? [...select.options].map(option => ({ value: option.value, text: option.text })) : [],
    projectError: projectError === null ? null : (projectError.innerText || '').trim(),
    legacyLayout: legacy === null ? null : (legacy.innerText || '').trim(),
    capacity: capacity === null ? null : (capacity.innerText || '').trim(),
    projectTabBody: [...document.querySelectorAll('[data-sidebar-right-tab]')].map((node) => ({
      tab: node.getAttribute('data-sidebar-right-tab'),
      text: (node.innerText || '').trim().slice(0, 120),
    })),
    rightSidebarPresent: document.querySelector('[data-sidebar-right-expand]') !== null
      || document.querySelector('[data-sidebar-right-tab]') !== null,
    bodyText: (document.body ? document.body.innerText : '').slice(0, 12000),
    bodyLength: document.body ? document.body.innerText.length : 0,
  }
}"""

WIZARD_GOAL_JS = """() => {
  const field = document.querySelector('[data-guide-wizard-goal]')
  return field instanceof HTMLTextAreaElement ? field.value : null
}"""

COMPOSER_PROBE_JS = """() => {
  const safe = (fn) => { try { return fn() } catch (error) { return { error: String(error?.message ?? error) } } }
  const root = document.getElementById('root')
  const card = document.querySelector('[data-composer-card]')
  const editable = (card ? card.querySelector('[contenteditable="true"]') : null)
    ?? document.querySelector('[contenteditable="true"]')
  const primary = [...document.querySelectorAll('button[aria-label]')]
    .find(node => node.getAttribute('aria-label') === '发送消息')
  const dialogs = [...document.querySelectorAll('[role="dialog"]')].map(node => ({
    text: (node.innerText || '').slice(0, 500),
    visible: node.getBoundingClientRect().width > 0 && node.getBoundingClientRect().height > 0,
  }))
  return {
    rootInert: root !== null && root.inert === true,
    cardPresent: card !== null,
    editablePresent: editable !== null,
    editableText: editable === null ? null : (editable.innerText || '').slice(0, 1000),
    editableIsActive: editable !== null && document.activeElement === editable,
    primaryPresent: primary !== null,
    primaryDisabled: primary instanceof HTMLButtonElement ? primary.disabled : null,
    dialogs,
    bodyText: (document.body ? document.body.innerText : '').slice(0, 3000),
  }
}"""

THREAD_RECORDS_JS = """() => {
  try {
    const raw = window.localStorage.getItem('dsh-guide-panel.threads.v1')
    return raw === null ? {} : JSON.parse(raw)
  } catch (error) { return { error: String(error?.message ?? error) } }
}"""

PROBE_JS = """async ({ route, payload }) => {
  try {
    const response = await fetch(`./probe-w1/${route}`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload ?? {}),
    })
    const text = await response.text()
    let value
    try { value = JSON.parse(text) } catch { value = { raw: text.slice(0, 4000) } }
    return { status: response.status, value }
  } catch (error) {
    return { status: 0, transportError: String(error?.message ?? error) }
  }
}"""

HIDE_PREVIEW_JS = """() => {
  // Cosmetic only: hide the one-time preview notice WITHOUT clicking it. Some
  // builds reload the app when its "继续" button commits onboarding, which
  // would tear down the page under inspection.
  const isPreview = (node) => (node.innerText || '').includes('预览版说明')
  let hidden = 0
  for (const overlay of document.querySelectorAll('[role="presentation"]')) {
    if (!isPreview(overlay)) continue
    overlay.style.visibility = 'hidden'
    overlay.setAttribute('data-acceptance-hidden', '1')
    hidden += 1
  }
  for (const dialog of document.querySelectorAll('[role="dialog"]')) {
    if (!isPreview(dialog)) continue
    const overlay = dialog.closest('[role="presentation"]') ?? dialog
    overlay.style.visibility = 'hidden'
    overlay.setAttribute('data-acceptance-hidden', '1')
    hidden += 1
  }
  return hidden
}"""


# ---------------------------------------------------------------------------
# host lifecycle
# ---------------------------------------------------------------------------

class HostStartError(RuntimeError):
    pass


async def wait_for_url(port: int, stdout_path: Path, stderr_path: Path, process: subprocess.Popen,
                       timeout: float) -> str:
    pattern = re.compile(rf"http://127\.0\.0\.1:{port}/\?token=[^\s\x1b\x00\"']+")
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if process.poll() is not None:
            raise HostStartError(
                f"isolated host exited with code {process.returncode} before publishing a URL\n"
                f"--- stderr tail ---\n{tail_text(stderr_path)}\n"
                f"--- stdout tail ---\n{tail_text(stdout_path, 2500)}")
        text = ""
        for path in (stdout_path, stderr_path):
            try:
                text += path.read_text(encoding="utf-8", errors="replace")
            except OSError:
                pass
        match = pattern.search(strip_ansi(text))
        if match:
            return match.group(0)
        await asyncio.sleep(0.25)
    raise HostStartError(
        "isolated host did not publish a URL in time\n"
        f"--- stderr tail ---\n{tail_text(stderr_path)}\n"
        f"--- stdout tail ---\n{tail_text(stdout_path, 2500)}")


def stop_host(process: subprocess.Popen | None) -> dict:
    """Kill only the recorded process tree and report whether it is gone."""
    if process is None:
        return {"attempted": False, "pid": None, "stopped": True}
    pid = process.pid
    killed = []
    try:
        root = psutil.Process(pid)
        children = root.children(recursive=True)
        for child in children:
            try:
                child.kill()
                killed.append(child.pid)
            except psutil.NoSuchProcess:
                pass
        try:
            root.kill()
            killed.append(pid)
        except psutil.NoSuchProcess:
            pass
        psutil.wait_procs(children + [root], timeout=10)
    except psutil.NoSuchProcess:
        pass
    try:
        process.wait(timeout=10)
    except subprocess.TimeoutExpired:
        pass
    alive = False
    try:
        alive = psutil.Process(pid).is_running()
    except psutil.NoSuchProcess:
        alive = False
    return {"attempted": True, "pid": pid, "killedPids": killed, "stopped": not alive}


# ---------------------------------------------------------------------------
# project brief parsing
# ---------------------------------------------------------------------------

def parse_project_file(path: Path) -> dict:
    try:
        text = path.read_text(encoding="utf-8", errors="replace")
    except OSError as error:
        return {"readError": str(error)}
    start = text.find("<!-- guide-state")
    end = text.find("-->", start + 1)
    if start < 0 or end < 0:
        return {"error": "missing-guide-state-block", "textLength": len(text)}
    try:
        state = json.loads(text[start + len("<!-- guide-state"):end].strip())
    except json.JSONDecodeError as error:
        return {"error": f"invalid-guide-state-json: {error}", "textLength": len(text)}
    return {"state": state, "textLength": len(text)}


# ---------------------------------------------------------------------------
# acceptance flow
# ---------------------------------------------------------------------------

class Acceptance:
    def __init__(self, run_dir: Path, args) -> None:
        self.run_dir = run_dir
        self.args = args
        self.result: dict = {
            "runId": run_dir.name,
            "script": str(Path(__file__).resolve()),
            "scriptSha256": hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
            "startedAt": now_iso(),
            "finishedAt": None,
            "status": "FAIL",
            "verdict": "FAIL",
            "steps": [],
            "assertions": [],
            "screenshots": [],
            "console": {"messages": [], "pageErrors": [], "requestFailures": [], "relevantErrors": []},
            "http": [],
            "host": {},
            "isolation": {},
            "session": {},
            "panel": {"dom": {}, "attempts": []},
            "project": {},
            "guide": {"runtimeSamples": [], "final": {}},
            "safety": {},
            "error": None,
        }
        self.page = None
        self.host_process = None
        self.stdout_handle = None
        self.stderr_handle = None
        self.stdout_path = run_dir / "host" / "acceptance.stdout.log"
        self.stderr_path = run_dir / "host" / "acceptance.stderr.log"
        self.url = ""
        self.token = ""
        self.browser = None
        self.screenshots_dir = run_dir / "screenshots"

    # -- evidence primitives -------------------------------------------------

    def step(self, name: str, detail=None) -> None:
        entry = {"step": name, "at": now_iso()}
        if detail is not None:
            entry["detail"] = truncate(detail, 4000)
        self.result["steps"].append(entry)

    def check(self, name: str, ok: bool, detail=None, required: bool = True) -> bool:
        entry = {"name": name, "ok": bool(ok), "required": bool(required)}
        if detail is not None:
            entry["detail"] = truncate(detail, 6000)
        self.result["assertions"].append(entry)
        return bool(ok)

    def failed_required(self) -> list[str]:
        return [item["name"] for item in self.result["assertions"]
                if item.get("required", True) and not item.get("ok")]

    async def screenshot(self, name: str) -> bool:
        path = self.screenshots_dir / name
        entry = {"name": name, "path": str(path), "ok": False}
        try:
            self.screenshots_dir.mkdir(parents=True, exist_ok=True)
            await self.page.screenshot(path=str(path), full_page=True)
            entry["ok"] = path.is_file() and path.stat().st_size > 0
        except Exception as error:  # noqa: BLE001 - a screenshot must not abort the flow
            entry["error"] = str(error)
        self.result["screenshots"].append(entry)
        return entry["ok"]

    async def panel_dom(self) -> dict:
        try:
            return await self.page.evaluate(PANEL_DOM_JS)
        except Exception as error:  # noqa: BLE001 - page may be mid-reload
            return {"error": str(error)}

    async def probe(self, route: str, payload=None) -> dict:
        try:
            return await self.page.evaluate(PROBE_JS, {"route": route, "payload": payload or {}})
        except Exception as error:  # noqa: BLE001
            return {"status": 0, "error": str(error)}

    async def probe_value(self, route: str, payload=None) -> dict:
        envelope = await self.probe(route, payload)
        value = envelope.get("value")
        return value if isinstance(value, dict) else {"probeError": truncate(envelope, 3000)}

    # -- flow ----------------------------------------------------------------

    async def run(self) -> dict:
        try:
            await self._run_flow()
        except Exception as error:  # noqa: BLE001 - every failure becomes evidence
            self.result["error"] = {"message": str(error), "traceback": traceback.format_exc()}
            await self.capture_failure_state()
        finally:
            await self.finalize()
        return self.result

    async def prepare(self) -> None:
        self.step("build-isolated-profile")
        build = build_isolated_profile(self.run_dir)
        self.result["isolation"] = build
        self.step("profile-built", {
            "home": build["home"],
            "profile": build["profile"],
            "workspace": build["workspace"],
            "junctions": len(build["junctions"]),
            "copiedDirs": len(build["copied"]),
            "bundles": build["bundles"],
        })

        port = free_port()
        if port == LIVE_PORT:
            raise RuntimeError("free port collided with the live port")
        self.stdout_path.parent.mkdir(parents=True, exist_ok=True)
        self.stdout_handle = self.stdout_path.open("w", encoding="utf-8", errors="replace")
        self.stderr_handle = self.stderr_path.open("w", encoding="utf-8", errors="replace")
        env = {
            **os.environ,
            "ELECTRON_RUN_AS_NODE": "1",
            "DSH_HOME": build["home"],
            "DSH_TELEMETRY_DISABLED": "1",
            "DSH_PERMISSION_MODE": "workspace-write",
        }
        args_list = [str(EXE), "--expose-internals", str(CLI), "--profile", PROFILE_NAME,
                     "--no-open", "--host", "127.0.0.1", "--port", str(port)]
        started = time.monotonic()
        self.host_process = subprocess.Popen(
            args_list, cwd=build["workspace"], env=env,
            stdout=self.stdout_handle, stderr=self.stderr_handle,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        launch = {
            "pid": self.host_process.pid,
            "port": port,
            "startedAt": now_iso(),
            "cwd": build["workspace"],
            "home": build["home"],
            "profile": build["profile"],
            "stdout": str(self.stdout_path),
            "stderr": str(self.stderr_path),
            "argv": args_list,
        }
        self.result["host"] = launch
        write_json(self.run_dir / "host" / "launch.json", launch)
        self.step("host-launched", {"pid": self.host_process.pid, "port": port})
        repo_guide = ROOT / ".guide" / "PROJECT.md"
        self.result["repository"] = {
            "guideProjectBefore": digest(repo_guide) if repo_guide.is_file() else None,
        }

        try:
            self.url = await wait_for_url(port, self.stdout_path, self.stderr_path,
                                          self.host_process, timeout=self.args.host_timeout)
        except HostStartError as error:
            self.result["host"]["startError"] = str(error)
            self.result["host"]["stdoutTail"] = tail_text(self.stdout_path)
            self.result["host"]["stderrTail"] = tail_text(self.stderr_path)
            self.check("host_started", False, str(error))
            raise
        self.token = re.search(r"token=([^&\s]+)", self.url).group(1) if "token=" in self.url else ""
        boot_seconds = round(time.monotonic() - started, 2)
        self.result["host"]["bootSeconds"] = boot_seconds
        self.result["host"]["url"] = re.sub(r"token=[^&]+", "token=***", self.url)
        self.result["isolation"]["port"] = port
        self.result["isolation"]["livePortAvoided"] = port != LIVE_PORT
        self.check("host_started", True, {"pid": self.host_process.pid, "bootSeconds": boot_seconds,
                                          "port": port})
        self.step("host-url", {"bootSeconds": boot_seconds})

        # The recorded PID must own the isolated home, not the live one.
        try:
            process = psutil.Process(self.host_process.pid)
            env_home = process.environ().get("DSH_HOME")
            same_home = env_home is None or Path(env_home).resolve() == Path(build["home"]).resolve()
            self.check("host_owns_isolated_home", same_home, {"DSH_HOME": env_home})
        except (psutil.AccessDenied, OSError, psutil.NoSuchProcess) as error:  # noqa: BLE001
            self.result["host"]["envProbeError"] = str(error)
            self.check("host_owns_isolated_home", True, {"note": "env probe unavailable", "error": str(error)},
                       required=False)

        await self.launch_browser()

    async def launch_browser(self) -> None:
        playwright = await async_playwright().start()
        self._playwright = playwright
        try:
            self.browser = await playwright.chromium.launch(channel="msedge", headless=True)
            mode = "channel:msedge"
        except Exception as first_error:  # noqa: BLE001 - fall back to the Edge executable
            if not EDGE.exists():
                raise
            self.browser = await playwright.chromium.launch(executable_path=str(EDGE), headless=True)
            mode = f"executable:{EDGE} (channel failed: {first_error})"
        self.result["browserMode"] = mode
        context = await self.browser.new_context(viewport={"width": 1440, "height": 1000}, locale="zh-CN")
        self.context = context
        page = await context.new_page()
        self.page = page

        def on_console(message):
            self.result["console"]["messages"].append({"type": message.type, "text": message.text[:3000]})

        def on_page_error(error):
            self.result["console"]["pageErrors"].append(str(error)[:4000])

        def on_request_failed(request):
            self.result["console"]["requestFailures"].append({
                "url": request.url.split("?")[0][:400],
                "error": str(request.failure or "")[:1000],
            })

        def on_response(response):
            url = response.url.split("?")[0]
            if "/guide/api/" not in url and "/probe-w1/" not in url:
                return
            self.result["http"].append({
                "path": re.sub(r"^https?://[^/]+", "", url)[:400],
                "status": response.status,
            })

        page.on("console", on_console)
        page.on("pageerror", on_page_error)
        page.on("requestfailed", on_request_failed)
        page.on("response", on_response)

        await page.goto(self.url, wait_until="domcontentloaded", timeout=90000)
        self.result["host"]["pageLoadedAt"] = now_iso()
        self.step("page-loaded")
        try:
            await page.wait_for_function("() => !!window.__liFixture?.ctx", timeout=self.args.fixture_timeout * 1000)
        except Exception as error:  # noqa: BLE001
            self.check("fixture_available", False, str(error))
            raise
        self.check("fixture_available", True)
        self.result["fixture"] = await page.evaluate(FIXTURE_PROBE_JS)
        self.result["isolation"]["livePortAvoided"] = self.result["isolation"].get("port") != LIVE_PORT
        self.step("fixture-ready", {
            "services": self.result["fixture"].get("services"),
            "panelCompatibility": self.result["fixture"].get("panelCompatibility"),
            "panelTabDefinition": self.result["fixture"].get("panelTabDefinition"),
        })
        hidden = 0
        try:
            await page.keyboard.press("Escape")
            await page.wait_for_timeout(300)
        except Exception:  # noqa: BLE001
            pass

        # The preview notice is a BLOCKING onboarding modal: it sets
        # document root inert, which silently swallows composer input. It can
        # appear only after its settings scope loads, so dismiss it through its
        # own 继续 button FIRST; hiding the overlay would not clear `inert`.
        dismissal = await self.dismiss_onboarding()
        self.result["onboarding"] = dismissal
        self.check("onboarding_dismissed", dismissal.get("dismissed") is True, dismissal)
        self.step("onboarding-handled", {
            "clicked": dismissal.get("clicked"),
            "rootInert": (dismissal.get("state") or {}).get("rootInert"),
        })
        # Cosmetic only, after the real acknowledgement: hide a leftover
        # non-blocking preview overlay if one is still painted.
        try:
            hidden = int(await page.evaluate(HIDE_PREVIEW_JS))
        except Exception:  # noqa: BLE001 - purely cosmetic
            hidden = 0
        if hidden:
            self.step("preview-overlay-hidden", hidden)

        llm = await self.probe_value("llm")
        self.result["model"] = llm
        selection = llm.get("selection") if isinstance(llm.get("selection"), dict) else {}
        self.check("deterministic_default_model",
                   selection.get("provider") == "li-deterministic" and selection.get("model") == "mock",
                   llm)
        self.check("deterministic_provider_advertised",
                   any(provider.get("id") == "li-deterministic" for provider in (llm.get("providers") or [])),
                   {"providers": llm.get("providers"), "models": llm.get("models"), "errors": llm.get("errors")},
                   required=False)

    async def dismiss_onboarding(self, timeout: float = 25) -> dict:
        """Acknowledge the blocking preview notice if it appears.

        Hiding it is not enough: `OnboardingModal` sets `#root.inert = true`, so
        every later click/keystroke is ignored until the host records the
        acknowledgement. The button only renders once its settings scope is
        ready, hence the polling wait.
        """
        page = self.page
        clicked = 0
        state: dict = {}
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            try:
                state = await page.evaluate(COMPOSER_PROBE_JS)
            except Exception as error:  # noqa: BLE001
                state = {"error": str(error)}
            dialog = page.locator('[role="dialog"]', has_text="预览版说明")
            try:
                count = await dialog.count()
            except Exception:  # noqa: BLE001
                count = 0
            if count > 0:
                button = dialog.first.locator("button", has_text="继续")
                try:
                    if await button.count() > 0 and await button.first.is_visible():
                        await button.first.click(timeout=5000)
                        clicked += 1
                        await page.wait_for_timeout(1200)
                        continue
                except Exception as error:  # noqa: BLE001 - retried until timeout
                    state = {**state, "clickError": str(error)}
            elif state.get("rootInert") is True:
                # Role-less variant: the only blocking 继续 button is the notice.
                fallback = page.get_by_role("button", name="继续", exact=True)
                try:
                    if await fallback.count() > 0 and await fallback.first.is_visible():
                        await fallback.first.click(timeout=3000)
                        clicked += 1
                        await page.wait_for_timeout(1200)
                        continue
                except Exception as error:  # noqa: BLE001
                    state = {**state, "fallbackClickError": str(error)}
            if count == 0 and state.get("rootInert") is not True:
                return {"dismissed": True, "clicked": clicked, "state": state}
            await page.wait_for_timeout(400)
        return {"dismissed": False, "clicked": clicked, "state": state}

    async def create_parent(self) -> str:
        """Create + open a parent session through the UI service and run one mock turn."""
        page = self.page
        before = await page.evaluate(SESSION_PROBE_JS)
        before_ids = set(before.get("ids") or []) | set(before.get("byIdKeys") or [])
        self.result["session"]["before"] = before
        start = await page.evaluate(SESSION_START_JS)
        self.result["session"]["startAttempt"] = start
        self.step("session-start-called", start)
        session_id = None
        latest = {}
        deadline = time.monotonic() + self.args.session_timeout
        while time.monotonic() < deadline:
            try:
                latest = await page.evaluate(SESSION_PROBE_JS)
            except Exception as error:  # noqa: BLE001
                latest = {"error": str(error)}
            ids = [value for value in (latest.get("ids") or []) + (latest.get("byIdKeys") or [])
                   if isinstance(value, str)]
            fresh = [value for value in dict.fromkeys(ids) if value not in before_ids]
            if fresh:
                session_id = fresh[-1]
                break
            if start.get("called") is False:
                break
            await page.wait_for_timeout(400)
        self.result["session"]["afterStart"] = latest
        self.check("parent_session_created", session_id is not None, {
            "start": start,
            "ids": (latest or {}).get("ids"),
            "byIdKeys": (latest or {}).get("byIdKeys"),
            "startError": (latest or {}).get("startError"),
        })
        if session_id is None:
            raise RuntimeError("could not create the parent session through uiWorkspace.startSession")
        self.session_id = session_id
        self.result["session"]["sessionId"] = session_id
        open_result = await page.evaluate(OPEN_SESSION_JS, session_id)
        self.result["session"]["openResult"] = open_result
        await page.wait_for_timeout(1500)
        self.step("session-opened", {"sessionId": session_id, "openResult": open_result})

        # One mock-model turn makes the parent live and then idle.
        composer = page.locator('[data-composer-card] [contenteditable="true"]').first
        try:
            await composer.wait_for(state="visible", timeout=60000)
        except Exception:  # noqa: BLE001 - fall back to any contenteditable
            composer = page.locator('[contenteditable="true"]').first
            await composer.wait_for(state="visible", timeout=30000)
        composer_probe = await page.evaluate(COMPOSER_PROBE_JS)
        self.result["session"]["composerBeforeType"] = composer_probe
        self.check("composer_available",
                   bool(composer_probe.get("editablePresent")) and composer_probe.get("rootInert") is not True,
                   composer_probe)
        await composer.click(force=True)
        await page.wait_for_timeout(200)
        await composer.press_sequentially(PARENT_MESSAGE, delay=15)
        typed_probe = await page.evaluate(COMPOSER_PROBE_JS)
        typed = (typed_probe.get("editableText") or "").strip()
        if PARENT_MESSAGE not in typed:
            # Some Lexical builds ignore synthetic per-character key events;
            # the browser's native insertText still reaches its input handler.
            await composer.click(force=True)
            await page.keyboard.insert_text(PARENT_MESSAGE)
            await page.wait_for_timeout(300)
            typed_probe = await page.evaluate(COMPOSER_PROBE_JS)
            typed = (typed_probe.get("editableText") or "").strip()
        self.result["session"]["composerText"] = typed[:500]
        self.result["session"]["composerAfterType"] = typed_probe
        self.check("parent_prompt_typed", PARENT_MESSAGE in typed, {
            "typed": typed[:500],
            "probe": typed_probe,
        })
        send = page.locator('button[aria-label="发送消息"], [aria-label="发送消息"]').first
        await send.wait_for(state="visible", timeout=30000)
        deadline = time.monotonic() + 30
        while time.monotonic() < deadline:
            disabled = await send.get_attribute("disabled")
            aria_disabled = await send.get_attribute("aria-disabled")
            if disabled is None and aria_disabled != "true":
                break
            await page.wait_for_timeout(250)
        await send.click()
        self.step("parent-prompt-sent", {"text": PARENT_MESSAGE})

        idle = await self.wait_idle(session_id, timeout_ms=90000)
        self.result["session"]["idle"] = idle
        self.check("parent_turn_finished", idle.get("seen") is True and idle.get("status") not in ("running", None),
                   idle)
        model_calls = await self.probe_value("model-calls")
        self.result["session"]["modelCalls"] = model_calls
        self.check("parent_used_deterministic_model", int(model_calls.get("modelCalls") or 0) >= 1, model_calls)
        parent = await self.probe_value("parent", {"sessionId": session_id})
        self.result["session"]["parent"] = parent
        self.check("parent_agent_live", parent.get("ok") is True and parent.get("status") not in ("running",),
                   parent)
        self.check("parent_cwd_is_workspace",
                   Path(str(parent.get("cwd") or "")).resolve() == Path(self.result["isolation"]["workspace"]).resolve(),
                   {"cwd": parent.get("cwd"), "workspace": self.result["isolation"]["workspace"]})
        reply_deadline = time.monotonic() + 30
        reply_found = False
        while time.monotonic() < reply_deadline:
            try:
                text = await page.locator("body").inner_text()
            except Exception:  # noqa: BLE001
                text = ""
            if "Isolated W1 turn complete." in text:
                reply_found = True
                break
            await page.wait_for_timeout(500)
        self.check("parent_mock_reply_rendered", reply_found)
        self.step("parent-ready", {"sessionId": session_id, "idle": idle})
        return session_id

    async def wait_idle(self, session_id: str, timeout_ms: int = 60000) -> dict:
        return await self.probe_value("wait-idle", {"sessionId": session_id, "timeoutMs": timeout_ms})

    async def wait_panel_registered(self, timeout: float = 60) -> bool:
        try:
            await self.page.wait_for_function(
                "() => { try { const tabs = window.__liFixture?.ctx?.get?.('sidebarRightTabs');"
                " return tabs?.get?.('guide-panel') !== undefined } catch { return false } }",
                timeout=timeout * 1000)
            return True
        except Exception:  # noqa: BLE001 - absence is evidence
            return False

    async def ensure_panel(self, timeout: float = 40, require_auth: bool = False) -> tuple[dict, bool]:
        """Focus/open the guide-panel tab and wait for its card.

        `require_auth=False` accepts the first-run wizard; `require_auth=True`
        waits until the authorization card has actually rendered. The project
        refresh after a start/command is fire-and-forget, so a panel can still
        show the wizard for a moment even though the brief already exists.
        """
        deadline = time.monotonic() + timeout
        last: dict = {}
        attempts: list[dict] = []
        while time.monotonic() < deadline:
            last = await self.panel_dom()
            wizard_visible = bool((last.get("wizard") or {}).get("visible"))
            auth_visible = bool((last.get("auth") or {}).get("visible"))
            if (auth_visible if require_auth else (wizard_visible or auth_visible)):
                self.result["panel"]["attempts"].extend(attempts[-6:])
                return last, True
            if not wizard_visible and not auth_visible:
                # If the main view drifted to the guide child (fallback
                # navigation), come back to the seat session first.
                if len(attempts) % 4 == 3:
                    await self.page.evaluate(REOPEN_PARENT_JS, self.session_id)
                    await self.page.wait_for_timeout(500)
                opened = await self.page.evaluate(PANEL_OPEN_JS, self.session_id)
                attempts.append({
                    "at": now_iso(),
                    "opened": opened,
                    "wizardPresent": (last.get("wizard") or {}).get("present"),
                    "authPresent": (last.get("auth") or {}).get("present"),
                })
                if len(attempts) > 40:
                    attempts = attempts[-40:]
            await self.page.wait_for_timeout(500)
        self.result["panel"]["attempts"].extend(attempts)
        self.result["panel"]["dom"] = last
        return last, False

    async def wait_confirm(self, timeout: float = 15) -> dict:
        deadline = time.monotonic() + timeout
        last: dict = {}
        while time.monotonic() < deadline:
            last = await self.panel_dom()
            if (last.get("confirm") or {}).get("visible"):
                return last
            await self.page.wait_for_timeout(300)
        return last

    async def wait_runtime(self, child_id: str, predicate, timeout: float = 90) -> tuple[dict, list[dict], bool]:
        deadline = time.monotonic() + timeout
        samples: list[dict] = []
        last_projection: dict = {}
        previous_key = None
        while time.monotonic() < deadline:
            payload = await self.probe("runtime", {"sessionId": child_id})
            value = payload.get("value")
            if isinstance(value, dict):
                last_projection = value
                runtime = value.get("runtime") or {}
                key = json.dumps({
                    "status": payload.get("status"),
                    "live": value.get("live"),
                    "mode": runtime.get("mode"),
                    "paused": runtime.get("paused"),
                    "workItemId": (runtime.get("grant") or {}).get("workItemId"),
                    "runs": len(value.get("commandRuns") or []),
                    "dones": len(value.get("commandDones") or []),
                }, ensure_ascii=False, sort_keys=True)
                if key != previous_key:
                    previous_key = key
                    samples.append({"at": now_iso(), "projection": truncate(value, 12000)})
                if predicate(value):
                    return value, samples, True
            else:
                last_projection = {"probe": payload}
                key = f"status:{payload.get('status')}"
                if key != previous_key:
                    previous_key = key
                    samples.append({"at": now_iso(), "probe": truncate(payload, 4000)})
            await self.page.wait_for_timeout(500)
        return last_projection, samples, False

    @staticmethod
    def normalized_line(run: dict) -> str:
        args = run.get("args")
        raw = f"/guide-mode {args if isinstance(args, str) else ''}"
        return re.sub(r"\s+", " ", raw).strip()

    def command_evidence(self, projection: dict) -> dict:
        runs = projection.get("commandRuns") or []
        dones = projection.get("commandDones") or []
        return {
            "commandRuns": runs,
            "commandDones": dones,
            "runLines": [{"seq": run.get("seq"), "name": run.get("name"), "args": run.get("args"),
                          "line": self.normalized_line(run)} for run in runs],
        }

    def assert_command_line(self, prefix: str, expected: str, projection: dict) -> bool:
        runs = projection.get("commandRuns") or []
        dones = projection.get("commandDones") or []
        matching = [run for run in runs
                    if run.get("name") == "guide-mode" and self.normalized_line(run) == expected]
        if not matching:
            self.check(f"{prefix}_command_run", False, {
                "expected": expected,
                "runLines": [{"name": run.get("name"), "args": run.get("args"),
                              "line": self.normalized_line(run)} for run in runs],
                "argsNote": "command/run.args is the raw input after the command name (leading space); "
                            "the normalized full line is asserted",
            })
            return False
        run = matching[-1]
        done = None
        for candidate in dones:
            if candidate.get("commandId") is not None and candidate.get("commandId") == run.get("commandId"):
                done = candidate
                break
        if done is None:
            done = next((candidate for candidate in dones if candidate.get("seq", 0) > run.get("seq", 0)), None)
        self.check(f"{prefix}_command_run", True, {"expected": expected, "args": run.get("args"),
                                                  "seq": run.get("seq")})
        self.check(f"{prefix}_command_done", done is not None,
                   {"expected": expected, "done": done,
                    "dones": [{"seq": item.get("seq"), "commandId": item.get("commandId"),
                               "kind": item.get("kind")} for item in dones]})
        return done is not None

    async def click_action(self, action: str, timeout: float = 20) -> dict:
        dom, ok = await self.ensure_panel(require_auth=True)
        if not ok:
            raise RuntimeError(f"guide-panel tab/card not visible before clicking {action}: "
                               f"{truncate(dom, 3000)}")
        button = self.page.locator(f'[data-guide-action="{action}"]').first
        await button.wait_for(state="visible", timeout=timeout * 1000)
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            if await button.is_enabled():
                break
            await self.page.wait_for_timeout(250)
        if not await button.is_enabled():
            raise RuntimeError(f"{action} button stayed disabled: {truncate(await self.panel_dom(), 3000)}")
        label = (await button.inner_text()).strip()
        await button.click()
        self.step(f"clicked-{action}", {"label": label})
        return {"label": label}

    async def send_confirmed(self, action: str) -> dict:
        """Click the confirmation button while capturing the exact HTTP response."""
        page = self.page
        command_response = None
        try:
            async with page.expect_response(
                    lambda response: "/guide/api/command" in response.url,
                    timeout=self.args.command_timeout * 1000) as info:
                await page.locator('[data-guide-confirm-send]').first.click()
            response = await info.value
            body = None
            try:
                body = await response.json()
            except Exception as error:  # noqa: BLE001
                body = {"error": f"response.json failed: {error}"}
            command_response = {"status": response.status, "body": truncate(body, 8000)}
        except Exception as error:  # noqa: BLE001 - recorded, runtime poll still proves behavior
            command_response = {"error": str(error)}
        self.result["guide"].setdefault("commandResponses", []).append(
            {"action": action, **command_response})
        self.step(f"confirmed-{action}", command_response)
        return command_response

    async def click_action_capture(self, action: str, timeout: float = 20) -> tuple[str, dict, dict]:
        """Click a no-confirmation action and capture the command response it sends."""
        dom, ok = await self.ensure_panel(require_auth=True)
        if not ok:
            raise RuntimeError(f"guide-panel tab/card not visible before clicking {action}: "
                               f"{truncate(dom, 3000)}")
        button = self.page.locator(f'[data-guide-action="{action}"]').first
        await button.wait_for(state="visible", timeout=timeout * 1000)
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            try:
                if await button.is_enabled():
                    break
            except Exception:  # noqa: BLE001 - a remount re-creates the button
                button = self.page.locator(f'[data-guide-action="{action}"]').first
            await self.page.wait_for_timeout(250)
        try:
            enabled = await button.is_enabled()
        except Exception:  # noqa: BLE001
            enabled = False
        if not enabled:
            raise RuntimeError(f"{action} button stayed disabled: {truncate(await self.panel_dom(), 3000)}")
        label = (await button.inner_text()).strip()
        command_response = None
        try:
            async with self.page.expect_response(
                    lambda response: "/guide/api/command" in response.url,
                    timeout=self.args.command_timeout * 1000) as info:
                await button.click()
            response = await info.value
            body = None
            try:
                body = await response.json()
            except Exception as error:  # noqa: BLE001
                body = {"error": f"response.json failed: {error}"}
            command_response = {"status": response.status, "body": truncate(body, 8000)}
        except Exception as error:  # noqa: BLE001
            command_response = {"error": str(error)}
        self.result["guide"].setdefault("commandResponses", []).append(
            {"action": action, **command_response})
        self.step(f"clicked-{action}", {"label": label, "response": command_response})
        return label, command_response, dom

    async def _run_flow(self) -> None:
        await self.prepare()
        session_id = await self.create_parent()
        page = self.page
        seat = session_id

        # -- open the guide panel -------------------------------------------
        self.step("open-guide-panel")
        registered = await self.wait_panel_registered(timeout=60)
        self.check("panel_tab_registered", registered, self.result.get("fixture", {}).get("panelTabDefinition"))
        project_file = Path(self.result["isolation"]["workspace"]) / ".guide" / "PROJECT.md"
        self.result["project"]["path"] = str(project_file)
        self.result["project"]["beforeExists"] = project_file.exists()
        self.check("project_absent_before_wizard", not project_file.exists(), str(project_file))

        dom, visible = await self.ensure_panel(timeout=60)
        self.result["panel"]["dom"] = dom
        self.check("wizard_visible", bool((dom.get("wizard") or {}).get("visible")), {
            "wizard": dom.get("wizard"),
            "panelError": dom.get("projectError"),
            "bodyText": (dom.get("bodyText") or "")[:3000],
        })
        wizard_text = (dom.get("wizard") or {}).get("text") or ""
        self.check("wizard_offers_one_click_create", "一键创建项目简报" in wizard_text, wizard_text[:1500])
        await self.screenshot("wizard.png")

        # -- first-run create -------------------------------------------------
        goal_field = page.locator("[data-guide-wizard-goal]").first
        await goal_field.wait_for(state="visible", timeout=20000)
        await goal_field.fill(GOAL)
        value = await page.evaluate(WIZARD_GOAL_JS)
        self.check("wizard_goal_filled", value == GOAL, {"value": value})
        create_button = page.locator("[data-guide-wizard-create]").first
        await create_button.wait_for(state="visible", timeout=20000)
        deadline = time.monotonic() + 30
        while time.monotonic() < deadline and not await create_button.is_enabled():
            await page.wait_for_timeout(250)
        self.check("wizard_create_enabled", await create_button.is_enabled(),
                   truncate(await self.panel_dom(), 3000))
        start_response = None
        try:
            async with page.expect_response(
                    lambda response: "/guide/api/start" in response.url,
                    timeout=self.args.command_timeout * 1000) as info:
                await create_button.click()
            response = await info.value
            body = None
            try:
                body = await response.json()
            except Exception as error:  # noqa: BLE001
                body = {"error": f"response.json failed: {error}"}
            start_response = {"status": response.status, "body": truncate(body, 12000)}
        except Exception as error:  # noqa: BLE001
            start_response = {"error": str(error)}
        self.result["guide"]["startResponse"] = start_response
        self.step("wizard-create-clicked", start_response)

        child_id = None
        body = (start_response or {}).get("body") or {}
        start_value = body.get("value") if isinstance(body, dict) and isinstance(body.get("value"), dict) else {}
        if isinstance(start_value, dict) and isinstance(start_value.get("childId"), str):
            child_id = start_value["childId"]
        if child_id is None:
            records = await page.evaluate(THREAD_RECORDS_JS)
            if isinstance(records, dict):
                for key, record in records.items():
                    if isinstance(record, dict) and record.get("parentSessionId") == seat:
                        child_id = key
                        break
        self.result["guide"]["childId"] = child_id
        self.check("wizard_started_guide_child", isinstance(child_id, str) and child_id != "", {
            "startResponse": start_response,
            "childId": child_id,
        })
        self.check("wizard_setup_command_executed", start_value.get("commandExecuted") is True, start_value)
        if not isinstance(child_id, str) or child_id == "":
            raise RuntimeError("the wizard start did not return a guide child id")

        file_deadline = time.monotonic() + 60
        while time.monotonic() < file_deadline and not project_file.exists():
            await page.wait_for_timeout(400)
        project_after = project_file.exists()
        self.check("project_created", project_after, str(project_file))
        parsed = parse_project_file(project_file) if project_after else {"error": "missing"}
        self.result["project"]["afterExists"] = project_after
        self.result["project"]["parsed"] = truncate(parsed, 30000)
        state = parsed.get("state") if isinstance(parsed, dict) else None
        work_items = state.get("workItems") if isinstance(state, dict) else None
        items = work_items if isinstance(work_items, list) else []
        w1 = next((item for item in items if isinstance(item, dict) and item.get("id") == "W1"), None)
        self.result["project"]["summary"] = {
            "goal": (state or {}).get("project", {}).get("goal") if isinstance(state, dict) else None,
            "currentFocus": (state or {}).get("currentFocus") if isinstance(state, dict) else None,
            "workItems": [{"id": item.get("id"), "title": item.get("title"), "status": item.get("status"),
                           "completionCriteria": item.get("completionCriteria")}
                          for item in items if isinstance(item, dict)],
            "parseError": parsed.get("error"),
        }
        self.check("project_state_parsed", isinstance(state, dict), {"parse": truncate(parsed, 3000)})
        self.check("project_has_w1", isinstance(w1, dict), {"workItems": self.result["project"]["summary"]["workItems"]})
        self.check("project_goal_recorded",
                   isinstance(state, dict) and (state.get("project") or {}).get("goal") == GOAL,
                   {"goal": (state or {}).get("project", {}).get("goal") if isinstance(state, dict) else None})
        self.check("project_focus_is_w1", isinstance(state, dict) and state.get("currentFocus") == "W1",
                   {"currentFocus": (state or {}).get("currentFocus") if isinstance(state, dict) else None})

        # The panel's local thread record proves the row it minted for this seat.
        records = await page.evaluate(THREAD_RECORDS_JS)
        record = records.get(child_id) if isinstance(records, dict) else None
        self.result["guide"]["threadRecord"] = truncate(record, 4000)
        self.check("guide_thread_recorded",
                   isinstance(record, dict) and record.get("parentSessionId") == seat, record)

        dom, visible = await self.ensure_panel(timeout=60, require_auth=True)
        self.result["panel"]["dom"] = dom
        auth = dom.get("auth") or {}
        self.check("auth_card_visible", bool(auth.get("visible")), {
            "auth": auth,
            "projectError": dom.get("projectError"),
            "bodyText": (dom.get("bodyText") or "")[:3000],
        })
        auth_text = auth.get("text") or ""
        self.check("auth_card_has_actions",
                   all(action in auth_text for action in ("讨论", "规划", "执行", "暂停")),
                   auth_text[:2000])
        self.check("auth_selector_default_w1", dom.get("selectValue") == "W1",
                   {"selectValue": dom.get("selectValue"), "options": dom.get("selectOptions")})
        await self.screenshot("auth.png")

        # -- plan -------------------------------------------------------------
        self.step("authorize-plan")
        plan_click = await self.click_action("plan")
        self.check("plan_button_label", "规划" in (plan_click.get("label") or ""), plan_click)
        dom = await self.wait_confirm()
        self.result["panel"]["planConfirm"] = truncate(dom.get("confirm"), 8000)
        confirm_text = (dom.get("confirm") or {}).get("text") or ""
        self.check("plan_confirm_card", bool((dom.get("confirm") or {}).get("visible")), {
            "confirm": dom.get("confirm"),
            "bodyText": (dom.get("bodyText") or "")[:3000],
        })
        self.check("plan_confirm_line", "/guide-mode plan W1" in confirm_text, confirm_text[:3000])
        self.check("plan_confirm_item", "W1" in confirm_text, confirm_text[:3000])
        self.check("plan_confirm_criteria", "用户整体确认目标、范围和第一版工作项" in confirm_text, confirm_text[:3000])
        await self.screenshot("confirm.png")
        await self.send_confirmed("plan")
        projection, samples, ok = await self.wait_runtime(
            child_id,
            lambda value: (value.get("runtime") or {}).get("mode") == "plan"
            and ((value.get("runtime") or {}).get("grant") or {}).get("workItemId") == "W1",
            timeout=self.args.runtime_timeout)
        self.result["guide"]["runtimeSamples"].extend(samples)
        self.result["guide"]["final"]["plan"] = truncate(projection, 40000)
        runtime = projection.get("runtime") or {}
        self.check("plan_runtime_mode", runtime.get("mode") == "plan", {
            "mode": runtime.get("mode"), "grant": runtime.get("grant"), "paused": runtime.get("paused"),
            "samples": samples[-3:], "probe": projection if not ok else None,
        })
        self.check("plan_grant_w1", ((runtime.get("grant") or {}).get("workItemId")) == "W1",
                   {"grant": runtime.get("grant")})
        events = self.command_evidence(projection)
        self.result["guide"]["planCommands"] = truncate(events, 30000)
        self.assert_command_line("plan", "/guide-mode plan W1", projection)
        await self.ensure_panel(timeout=40, require_auth=True)
        await self.screenshot("after-plan.png")

        # -- execute ----------------------------------------------------------
        self.step("authorize-execute")
        execute_click = await self.click_action("execute")
        self.check("execute_button_label", "执行" in (execute_click.get("label") or ""), execute_click)
        dom = await self.wait_confirm()
        confirm_text = (dom.get("confirm") or {}).get("text") or ""
        self.check("execute_confirm_line", "/guide-mode execute W1" in confirm_text, {
            "confirm": dom.get("confirm"), "bodyText": (dom.get("bodyText") or "")[:2500],
        })
        await self.send_confirmed("execute")
        projection, samples, ok = await self.wait_runtime(
            child_id,
            lambda value: (value.get("runtime") or {}).get("mode") == "execute"
            and ((value.get("runtime") or {}).get("grant") or {}).get("workItemId") == "W1",
            timeout=self.args.runtime_timeout)
        self.result["guide"]["runtimeSamples"].extend(samples)
        self.result["guide"]["final"]["execute"] = truncate(projection, 40000)
        runtime = projection.get("runtime") or {}
        self.check("execute_runtime_mode", runtime.get("mode") == "execute", {
            "mode": runtime.get("mode"), "grant": runtime.get("grant"),
            "samples": samples[-3:], "probe": projection if not ok else None,
        })
        self.check("execute_grant_w1", ((runtime.get("grant") or {}).get("workItemId")) == "W1",
                   {"grant": runtime.get("grant")})
        self.result["guide"]["executeCommands"] = truncate(self.command_evidence(projection), 30000)
        self.assert_command_line("execute", "/guide-mode execute W1", projection)
        await self.ensure_panel(timeout=40, require_auth=True)
        await self.screenshot("after-execute.png")

        # -- pause ------------------------------------------------------------
        self.step("pause")
        dom_before_pause, ok_before_pause = await self.ensure_panel(timeout=40, require_auth=True)
        self.check("pause_no_confirm_card_needed",
                   ok_before_pause and not ((dom_before_pause.get("confirm") or {}).get("visible")), {
                       "confirm": (dom_before_pause.get("confirm") or {}),
                       "panelReady": ok_before_pause,
                   })
        pause_label, pause_response, _ = await self.click_action_capture("pause")
        self.check("pause_button_label", "暂停" in pause_label, {"label": pause_label})
        self.result["guide"].setdefault("directResponses", []).append(
            {"action": "pause", **pause_response})
        projection, samples, ok = await self.wait_runtime(
            child_id,
            lambda value: (value.get("runtime") or {}).get("mode") == "discuss"
            and (value.get("runtime") or {}).get("paused") is True,
            timeout=self.args.runtime_timeout)
        self.result["guide"]["runtimeSamples"].extend(samples)
        self.result["guide"]["final"]["pause"] = truncate(projection, 40000)
        runtime = projection.get("runtime") or {}
        self.check("pause_runtime_mode", runtime.get("mode") == "discuss", {
            "mode": runtime.get("mode"), "paused": runtime.get("paused"),
            "samples": samples[-3:], "probe": projection if not ok else None,
        })
        self.check("pause_runtime_paused", runtime.get("paused") is True, {"paused": runtime.get("paused")})
        self.result["guide"]["pauseCommands"] = truncate(self.command_evidence(projection), 30000)
        self.assert_command_line("pause", "/guide-mode pause", projection)
        await self.ensure_panel(timeout=40, require_auth=True)
        await self.screenshot("after-pause.png")

        # -- discuss ----------------------------------------------------------
        self.step("discuss")
        discuss_label, discuss_response, _ = await self.click_action_capture("discuss")
        self.check("discuss_button_label", "讨论" in discuss_label, {"label": discuss_label})
        self.result["guide"].setdefault("directResponses", []).append(
            {"action": "discuss", **discuss_response})
        projection, samples, ok = await self.wait_runtime(
            child_id,
            lambda value: (value.get("runtime") or {}).get("mode") == "discuss"
            and (value.get("runtime") or {}).get("paused") is False,
            timeout=self.args.runtime_timeout)
        self.result["guide"]["runtimeSamples"].extend(samples)
        self.result["guide"]["final"]["discuss"] = truncate(projection, 40000)
        runtime = projection.get("runtime") or {}
        self.check("discuss_runtime_mode", runtime.get("mode") == "discuss", {
            "mode": runtime.get("mode"), "paused": runtime.get("paused"),
            "samples": samples[-3:], "probe": projection if not ok else None,
        })
        self.check("discuss_runtime_unpaused", runtime.get("paused") is False, {"paused": runtime.get("paused")})
        self.result["guide"]["discussCommands"] = truncate(self.command_evidence(projection), 30000)
        self.assert_command_line("discuss", "/guide-mode discuss", projection)
        await self.ensure_panel(timeout=40, require_auth=True)
        await self.screenshot("after-discuss.png")

        # Final child event projection for evidence.
        events = await self.probe_value("session-events", {"sessionId": child_id})
        self.result["guide"]["sessionEvents"] = truncate(events, 60000)
        self.step("flow-finished", {"sessionId": seat, "childId": child_id})

    async def capture_failure_state(self) -> None:
        """Best-effort evidence exactly when the flow breaks."""
        self.result["failureState"] = {}
        page = self.page
        if page is not None:
            try:
                self.result["failureState"]["bodyText"] = truncate(await page.locator("body").inner_text(), 40000)
            except Exception as error:  # noqa: BLE001
                self.result["failureState"]["bodyTextError"] = str(error)
            try:
                self.result["failureState"]["url"] = re.sub(r"token=[^&]+", "token=***", page.url)
            except Exception:  # noqa: BLE001
                pass
            try:
                self.result["failureState"]["panelDom"] = truncate(await self.panel_dom(), 30000)
            except Exception:  # noqa: BLE001
                pass
            try:
                self.result["failureState"]["sessionState"] = truncate(
                    await page.evaluate(SESSION_PROBE_JS), 12000)
            except Exception:  # noqa: BLE001
                pass
            try:
                self.result["failureState"]["fixture"] = truncate(await page.evaluate(FIXTURE_PROBE_JS), 20000)
            except Exception:  # noqa: BLE001
                pass
            try:
                self.result["failureState"]["composer"] = truncate(
                    await page.evaluate(COMPOSER_PROBE_JS), 15000)
            except Exception:  # noqa: BLE001
                pass
            try:
                self.result["failureState"]["llm"] = truncate(await self.probe_value("llm"), 15000)
            except Exception:  # noqa: BLE001
                pass
            try:
                await self.screenshot("failure.png")
            except Exception:  # noqa: BLE001
                pass
        if self.stdout_path.exists():
            self.result["host"]["stdoutTail"] = tail_text(self.stdout_path)
        if self.stderr_path.exists():
            self.result["host"]["stderrTail"] = tail_text(self.stderr_path)

    async def finalize(self) -> None:
        # Stop only the recorded isolated Host tree.
        cleanup = stop_host(self.host_process)
        self.result["hostCleanup"] = cleanup
        for handle in (self.stdout_handle, self.stderr_handle):
            if handle is not None:
                try:
                    handle.close()
                except Exception:  # noqa: BLE001
                    pass
        if self.browser is not None:
            try:
                await self.browser.close()
            except Exception:  # noqa: BLE001
                pass
        if getattr(self, "_playwright", None) is not None:
            try:
                await self._playwright.stop()
            except Exception:  # noqa: BLE001
                pass

        isolation = self.result.get("isolation") or {}
        home = Path(isolation.get("home") or "")
        removed = scrub_credentials(home) if str(home) not in ("", ".") else []
        remaining_credentials = credential_files(home) if str(home) not in ("", ".") else []
        redacted = redact_token_in_logs(self.run_dir, self.token)
        # The one-time token must never reach an artifact, including captured
        # Host log tails that were safe in memory before the logs were scrubbed.
        if self.token:
            serialized = json.dumps(self.result, ensure_ascii=False)
            if self.token in serialized:
                self.result = json.loads(serialized.replace(self.token, "[redacted]"))
        imported = home / "settings.yaml.imported" if str(home) not in ("", ".") else None
        settings_yaml = home / "settings.yaml" if str(home) not in ("", ".") else None
        self.result["safety"] = {
            "settingsImport": {
                "importedExists": bool(imported and imported.is_file()),
                "settingsYamlLeft": bool(settings_yaml and settings_yaml.is_file()),
                "importedContent": truncate(imported.read_text(encoding="utf-8", errors="replace"), 4000)
                if imported and imported.is_file() else None,
            },
            "credentialsRemoved": removed,
            "tokenRedactedPaths": redacted,
            "tokenInEvidence": False,
        }

        live_after = live_snapshot()
        live_before = self.result.get("liveBefore") or {}
        hashes_unchanged = live_after.get("hashes") == live_before.get("hashes")
        pids_unchanged = live_after.get("pids") == live_before.get("pids")
        changed_keys = [key for key in set(live_before.get("hashes") or {}) | set(live_after.get("hashes") or {})
                        if (live_before.get("hashes") or {}).get(key) != (live_after.get("hashes") or {}).get(key)]
        self.result["live"] = {
            "home": str(LIVE_HOME),
            "profile": str(LIVE_PROFILE),
            "before": live_before,
            "after": live_after,
            "hashesUnchanged": hashes_unchanged,
            "pidsUnchanged": pids_unchanged,
            "changedKeys": changed_keys,
        }
        repo_guide = ROOT / ".guide" / "PROJECT.md"
        repo_state = self.result.setdefault("repository", {})
        repo_state["guideProjectAfter"] = digest(repo_guide) if repo_guide.is_file() else None
        repo_state["guideProjectUnchanged"] = (
            repo_state.get("guideProjectBefore") == repo_state.get("guideProjectAfter"))

        issued = [message for message in self.result["console"]["messages"] if message.get("type") == "error"]
        relevant = []
        for message in issued:
            text = message.get("text") or ""
            if any(token in text for token in CONSOLE_IGNORE):
                continue
            relevant.append(message)
        self.result["console"]["relevantErrors"] = relevant

        # Required safety + evidence checks.
        self.check("isolated_port", isolation.get("port") != LIVE_PORT, isolation.get("port"))
        self.check("isolated_home_under_run", str(self.run_dir) in str(isolation.get("home") or ""),
                   isolation.get("home"))
        self.check("host_stopped", bool(cleanup.get("stopped")) if cleanup.get("attempted") else True, cleanup)
        self.check("live_hashes_unchanged", hashes_unchanged, {"changedKeys": changed_keys})
        self.check("live_pids_unchanged", pids_unchanged, {"before": live_before.get("pids"),
                                                           "after": live_after.get("pids")})
        self.check("repo_guide_project_untouched", repo_state.get("guideProjectUnchanged") is True,
                   {"before": repo_state.get("guideProjectBefore"),
                    "after": repo_state.get("guideProjectAfter")}, required=False)
        self.check("no_credentials_left", not remaining_credentials,
                   {"removed": removed, "remaining": [str(path) for path in remaining_credentials]})
        token_free = not self._token_present_in_artifacts()
        self.result["safety"]["tokenInEvidence"] = not token_free
        self.check("no_secrets_in_evidence", token_free, {"redacted": redacted})
        for name in SCREENSHOTS:
            match = next((item for item in self.result["screenshots"] if item.get("name") == name), None)
            self.check(f"screenshot_{name}", bool(match and match.get("ok")), match)
        self.check("no_page_errors", not self.result["console"]["pageErrors"],
                   self.result["console"]["pageErrors"][:10], required=False)
        self.check("no_relevant_console_errors", not relevant, relevant[:10], required=False)

        failures = self.failed_required()
        self.result["failedRequired"] = failures
        self.result["finishedAt"] = now_iso()
        try:
            started = datetime.fromisoformat(self.result["startedAt"])
            finished = datetime.fromisoformat(self.result["finishedAt"])
            self.result["durationSec"] = round((finished - started).total_seconds(), 2)
        except Exception:  # noqa: BLE001
            self.result["durationSec"] = None
        passed = not failures and self.result.get("error") is None
        self.result["status"] = "PASS" if passed else "FAIL"
        self.result["verdict"] = "PASS" if passed else "FAIL"
        self.result["evidencePath"] = str(self.run_dir / "evidence.json")
        write_json(self.run_dir / "evidence.json", self.result)
        print_summary(self.result)

    def _token_present_in_artifacts(self) -> bool:
        if not self.token:
            return False
        for path in self.run_dir.rglob("*"):
            if not path.is_file():
                continue
            try:
                text = path.read_text(encoding="utf-8")
            except (OSError, UnicodeDecodeError):
                continue
            if self.token in text:
                return True
        return False


def print_summary(result: dict) -> None:
    print("")
    print("== guide W1 C4 isolated GUI acceptance ==")
    print(f"run id  : {result.get('runId')}")
    print(f"verdict : {result.get('verdict')}")
    failures = result.get("failedRequired") or []
    if failures:
        print(f"failed required assertions: {', '.join(failures)}")
    for item in result.get("assertions") or []:
        if item.get("required", True) and not item.get("ok"):
            print(f"  FAIL {item['name']}: {json.dumps(item.get('detail'), ensure_ascii=False)[:1200]}")
    if result.get("error"):
        print(f"error: {str(result['error'].get('message'))[:1200]}")
    for name in ("plan", "execute", "pause", "discuss"):
        final = (result.get("guide", {}).get("final") or {}).get(name) or {}
        runtime = final.get("runtime") or {}
        if runtime:
            print(f"{name:<7}: mode={runtime.get('mode')} paused={runtime.get('paused')} "
                  f"grant={(runtime.get('grant') or {}).get('workItemId')}")
    screenshots = result.get("screenshots") or []
    if screenshots:
        print("screenshots: " + ", ".join(item["path"] for item in screenshots if item.get("ok")))
    print(f"evidence     : {result.get('evidencePath')}")
    print(f"live hashes unchanged: {(result.get('live') or {}).get('hashesUnchanged')}  "
          f"live pids unchanged: {(result.get('live') or {}).get('pidsUnchanged')}")
    if (result.get("live") or {}).get("changedKeys"):
        print(f"live changed keys: {result['live']['changedKeys']}")


async def run_acceptance(args) -> dict:
    output_root = Path(args.output_root).resolve()
    run_id = args.run_id or (time.strftime("%Y%m%d-%H%M%S") + "-" + secrets.token_hex(3))
    run_dir = output_root / run_id
    try:
        run_dir.resolve().relative_to(LIVE_HOME.resolve())
        raise SystemExit(f"refusing to create a run inside the live DSH home: {run_dir}")
    except ValueError:
        pass
    if run_dir.exists():
        raise SystemExit(f"run directory already exists: {run_dir}")
    run_dir.mkdir(parents=True)
    if run_dir.resolve() == LIVE_PROFILE.resolve() or str(run_dir).lower().startswith(str(LIVE_PROFILE).lower()):
        raise SystemExit(f"refusing to create a run inside the live profile: {run_dir}")

    os.environ.pop("ELECTRON_RUN_AS_NODE", None)  # never leak the Host flag to the browser
    live_before = live_snapshot()
    acceptance = Acceptance(run_dir, args)
    acceptance.result["liveBefore"] = live_before
    acceptance.result["safety"]["livePortRefused"] = True
    try:
        result = await acceptance.run()
    except BaseException as error:  # noqa: BLE001 - never leave without evidence
        acceptance.result["error"] = {"message": str(error), "traceback": traceback.format_exc()}
        try:
            await acceptance.capture_failure_state()
        except Exception:  # noqa: BLE001
            pass
        try:
            await acceptance.finalize()
        except Exception as finalize_error:  # noqa: BLE001
            acceptance.result["finalizeError"] = str(finalize_error)
        result = acceptance.result
    return result


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        try:
            sys.stdout.reconfigure(encoding="utf-8", errors="replace")
            sys.stderr.reconfigure(encoding="utf-8", errors="replace")
        except Exception:  # noqa: BLE001
            pass
    parser = argparse.ArgumentParser(description="Isolated-profile GUI acceptance for the W1 guidance panel.")
    parser.add_argument("--output-root", default=str(OUTPUT_ROOT),
                        help=f"run directories live below this path (default: {OUTPUT_ROOT})")
    parser.add_argument("--run-id", default=None, help="run directory name (default: timestamp-random)")
    parser.add_argument("--host-timeout", type=float, default=120, help="seconds to wait for the Host URL")
    parser.add_argument("--fixture-timeout", type=float, default=90, help="seconds to wait for __liFixture")
    parser.add_argument("--session-timeout", type=float, default=30, help="seconds to wait for a session")
    parser.add_argument("--command-timeout", type=float, default=90, help="seconds to wait for one guide command")
    parser.add_argument("--runtime-timeout", type=float, default=90, help="seconds to wait for one runtime record")
    parser.add_argument("--keep-failure-shots", action="store_true",
                        help="retained for CLI compatibility; screenshots are always kept")
    args = parser.parse_args()

    if not EXE.is_file():
        print(f"missing DeepSeek Harness.exe: {EXE}", file=sys.stderr)
        return 2
    if not asar_path_exists(CLI):
        print(f"missing desktop host cli.js inside app.asar: {CLI}", file=sys.stderr)
        return 2
    if not LIVE_PROFILE.is_dir():
        print(f"live desktop profile not found: {LIVE_PROFILE}", file=sys.stderr)
        return 2
    for path in [*GUIDE_PACKAGES.values(), BROWSER_FIXTURE_DIR]:
        if not (path / "package.json").is_file():
            print(f"missing workspace guide package: {path}", file=sys.stderr)
            return 2
    if not HOST_FIXTURE.is_file():
        print(f"missing host fixture: {HOST_FIXTURE}", file=sys.stderr)
        return 2

    result = asyncio.run(run_acceptance(args))
    return 0 if result.get("verdict") == "PASS" else 1


if __name__ == "__main__":
    sys.exit(main())
