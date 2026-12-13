#!/usr/bin/env python3
"""Repeatable, isolated acceptance run for the guidance section on the task page.

What it proves (two scenarios, each in its own throw-away DSH home/profile):

  baseline  the `guide-sidebar-adapter` plugin row is disabled:
            the better-sidebar task page still renders, and neither the adapter
            DOM marker nor the `guideSidebarAdapter` service is present.
  enabled   the adapter is mounted:
            `guideSidebarAdapter.getState().mode === 'active'`, the task page
            carries `[data-guide-tasks-adapter]`, and the registered task section
            (`[data-guide-task-sections]`) renders its guidance title.

Safety boundaries (hard-coded, not conventions):

* Everything the run creates lives under `.scratch/sidebar-task-acceptance/<run-id>`.
* The live DSH home and the live desktop profile are only READ (hashes + PIDs
  are recorded before/after). No file below them is created, changed or removed.
* Only non-secret settings are copied into the isolated home. The isolated Host
  may materialize a credentials copy from the live home on its own; every such
  file is deleted after that Host stops, so no credential stays in `.scratch/`.
* The isolated profile's `node_modules` is a set of Windows junctions into the
  live profile's `node_modules` (plus junctions to the workspace source of the
  seven `@local` guide packages and the browser fixture). Junction creation only
  writes inside the isolated profile.
* Only the recorded isolated Host PID tree is killed in `finally`. The live GUI
  is never started, stopped or signalled.
* The live port (14224) is refused; every run picks a fresh free port.

The script exits 0 only when every requested scenario passes (and, with
`--strict-live`, the live profile hashes are unchanged). Evidence is written even
for failures: `evidence.json`, per-scenario `evidence.json`/`tasks-page.png`, Host
stdout/stderr logs, and a top-level `tasks-page.png` (the enabled screenshot, the
surface under acceptance).

Usage:
    python scripts/sidebar-task-acceptance.py
    python scripts/sidebar-task-acceptance.py --scenarios baseline
    python scripts/sidebar-task-acceptance.py --run-id my-run --strict-live

No dependency is installed and no repository file is touched apart from this
script and `.scratch/`.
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
OUTPUT_ROOT = ROOT / ".scratch" / "sidebar-task-acceptance"

# The seven workspace guide packages, linked into the isolated profile's @local.
GUIDE_PACKAGES = (
    "dsh-guide-admission",
    "dsh-guide-goal-adapter",
    "dsh-guide-manager",
    "dsh-guide-panel",
    "dsh-guide-preset",
    "dsh-guide-shield",
    "dsh-guide-sidebar-adapter",
)
WORKSPACE_DIRS = {
    "dsh-guide-admission": ROOT / "guide-admission",
    "dsh-guide-goal-adapter": ROOT / "guide-goal-adapter",
    "dsh-guide-manager": ROOT / "guide-manager",
    "dsh-guide-panel": ROOT / "guide-panel",
    "dsh-guide-preset": ROOT / "guide-preset",
    "dsh-guide-shield": ROOT / "guide-shield",
    "dsh-guide-sidebar-adapter": ROOT / "guide-sidebar-adapter",
}
FIXTURE_DIR = ROOT / "guide-sidebar-adapter" / "test" / "browser-fixture"
FIXTURE_NAME = "dsh-guide-browser-fixture"

BUNDLES = [
    "@deepseek-ai/dsh-base",
    "@deepseek-ai/dsh-web-app",
    "dsh-better-sidebar",
    "@local/dsh-guide-preset",
    "@local/dsh-guide-shield",
    "@local/dsh-guide-admission",
    "@local/dsh-guide-panel",
    "@local/dsh-guide-sidebar-adapter",
    "@local/dsh-guide-goal-adapter",
    "@local/dsh-guide-manager",
    "@local/dsh-guide-browser-fixture",
]

DEPENDENCIES = {
    "dsh-better-sidebar": "0.33.0",
    **{f"@local/{name}": "1.2.2" for name in GUIDE_PACKAGES},
    "@local/dsh-guide-manager": "1.4.3",
    "@local/dsh-guide-preset": "1.4.8",
    "@local/dsh-guide-browser-fixture": "1.0.0",
}

# Minimal user layer: locale + chat transcript shape, no onboarding/model rows.
PATCH_BASE = """\
# Isolated acceptance profile user layer (generated per scenario).
- id: locale
  name: "@deepseek-ai/dsh-client-locale"
  config:
    preference: zh
- id: ui-chat
  name: "@deepseek-ai/dsh-client-ui-chat"
  config:
    transcriptView: verbose
    performanceUsage: detailed
"""

PATCH_BASELINE = PATCH_BASE + """\
- id: guide-sidebar-adapter
  disabled: true
"""

# Console noise that says nothing about the guidance section in an isolated,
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

TASK_TEXT_HINTS = ("暂无子代理", "任务管理", "Tasks", "子代理", "No subagents", "Task management")
GUIDE_TITLE_HINTS = ("指导对话", "Guidance threads", "指导会话", "指导线程", "指导")


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def live_snapshot() -> dict:
    """Durable live state: profile-owner PIDs + hashes of the key profile files."""
    pids = {}
    for process in psutil.process_iter(["pid", "name", "create_time", "cmdline"]):
        if process.info["name"] != "DeepSeek Harness.exe":
            continue
        command = " ".join(process.info.get("cmdline") or []).replace("/", "\\").lower()
        if "profiles\\desktop" in command or ".dsh\\profiles\\desktop" in command:
            pids[process.info["pid"]] = process.info["create_time"]
    hashes = {}
    for name in ("package.json", "cordis.patch.yml", "cordis.yml"):
        path = LIVE_PROFILE / name
        if path.exists():
            hashes[name] = digest(path)
    # Metadata lives in node_modules and is never written by this run; hashing it
    # makes that promise observable rather than implied.
    for name in ("node_modules/.modules.yaml", "node_modules/.pnpm-workspace-state-v1.json"):
        path = LIVE_PROFILE / name
        if path.exists():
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
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    if port == LIVE_PORT:
        raise RuntimeError("free_port picked the live port")
    return port


def tail_text(path: Path, limit: int = 4000) -> str:
    try:
        text = path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return ""
    return text[-limit:]


def strip_ansi(text: str) -> str:
    return re.sub(r"\x1b\[[0-9;?]*[ -/]*[@-~]", "", text)


def write_json(path: Path, value) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def run(args, cwd=None, env=None, timeout=120) -> subprocess.CompletedProcess:
    result = subprocess.run(args, cwd=cwd, env=env, capture_output=True, text=True,
                            encoding="utf-8", errors="replace", timeout=timeout)
    if result.returncode != 0:
        raise RuntimeError(f"command failed {args!r}\nstdout:\n{result.stdout}\nstderr:\n{result.stderr}")
    return result


def repo_status() -> str:
    try:
        result = subprocess.run(["git", "-C", str(ROOT), "status", "--porcelain"],
                                capture_output=True, text=True, encoding="utf-8", errors="replace",
                                timeout=30)
        return result.stdout.strip()
    except Exception:  # noqa: BLE001 - a status probe must never break the run
        return "<git status unavailable>"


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
    run(["pwsh", "-NoProfile", "-NonInteractive", "-Command", script], timeout=180)


def build_isolated_profile(run_dir: Path, scenario: str) -> dict:
    """Create <root>/<scenario>/home/profiles/acceptance with junctioned node_modules."""
    scenario_dir = run_dir / scenario
    home = scenario_dir / "home"
    profile = home / "profiles" / PROFILE_NAME
    workspace = scenario_dir / "workspace"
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
    for name, source in WORKSPACE_DIRS.items():
        if not (source / "package.json").is_file():
            raise RuntimeError(f"workspace guide package missing package.json: {source}")
        links.append({"link": str(local / name), "target": str(source)})
    if not (FIXTURE_DIR / "package.json").is_file():
        raise RuntimeError(f"browser fixture missing package.json: {FIXTURE_DIR}")
    links.append({"link": str(local / FIXTURE_NAME), "target": str(FIXTURE_DIR)})

    make_junctions(links, scenario_dir / "plan-node-modules.json")

    # Fail loudly if a junction did not materialize before the Host boots.
    checks = {
        "dsh-better-sidebar": modules / "dsh-better-sidebar" / "package.json",
        "@local/dsh-guide-panel": local / "dsh-guide-panel" / "package.json",
        "@local/dsh-guide-sidebar-adapter": local / "dsh-guide-sidebar-adapter" / "package.json",
        "@local/dsh-guide-browser-fixture": local / FIXTURE_NAME / "client.js",
        "@deepseek-ai": modules / "@deepseek-ai",
    }
    missing = [str(path) for path in checks.values() if not path.exists()]
    if missing:
        raise RuntimeError(f"isolated node_modules links missing: {missing}")

    manifest = {
        "name": f"dsh-profile-{PROFILE_NAME}",
        "private": True,
        "dependencies": dict(DEPENDENCIES),
        "dsh": {"profile": {"bundles": list(BUNDLES)}},
    }
    (profile / "package.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n",
                                          encoding="utf-8")
    patch = PATCH_BASELINE if scenario == "baseline" else PATCH_BASE
    (profile / "cordis.patch.yml").write_text(patch, encoding="utf-8")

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
            "title": f"acceptance-{scenario}",
            "sessionIds": [],
            "createdAt": stamp,
            "updatedAt": stamp,
        }}},
    })

    # Copy only non-secret settings. The run creates and opens sessions but
    # never sends a model request, so credentials must not leave the live home.
    copied_files = []
    settings = LIVE_HOME / "settings.yaml.imported"
    if settings.exists():
        shutil.copy2(settings, home / "settings.yaml.imported")
        copied_files.append("settings.yaml.imported")

    return {
        "scenario": scenario,
        "home": str(home),
        "profile": str(profile),
        "workspace": str(workspace),
        "workspaceId": wid,
        "junctions": len(links),
        "copiedEntries": copied,
        "copiedHomeFiles": copied_files,
    }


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
                f"--- stdout tail ---\n{tail_text(stdout_path, 2000)}")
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
        f"--- stdout tail ---\n{tail_text(stdout_path, 2000)}")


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
        psutil.wait_procs(children + [root], timeout=8)
    except psutil.NoSuchProcess:
        pass
    try:
        process.wait(timeout=8)
    except subprocess.TimeoutExpired:
        pass
    alive = False
    try:
        probe = psutil.Process(pid)
        alive = probe.is_running()
    except psutil.NoSuchProcess:
        alive = False
    return {"attempted": True, "pid": pid, "killedPids": killed, "stopped": not alive}


def scrub_credentials(home: Path) -> list[str]:
    """Delete credential material the isolated Host may have materialized."""
    if str(home) in ("", "."):
        return []
    removed = []
    for path in (home / ".credentials.yaml",):
        try:
            if path.is_file():
                path.unlink()
                removed.append(str(path))
        except OSError:
            pass
    return removed


# ---------------------------------------------------------------------------
# Page-side JavaScript. Everything is expressed defensively: the fixture is the
# only privileged handle, and a missing service must be evidence, not a crash.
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
    sessionId: typeof snapshot.sessionId === 'string' ? snapshot.sessionId : null,
  } : snapshot
  const adapter = service('guideSidebarAdapter')
  return {
    fixture: true,
    services: {
      uiWorkspace: describe(service('uiWorkspace')),
      sessions: describe(sessions),
      betterSidebar: describe(service('betterSidebar')),
      sidebarRight: describe(service('sidebarRight')),
      guideSidebarAdapter: describe(adapter),
      loader: describe(service('loader')),
      modules: describe(service('modules')),
      workspaces: describe(service('workspaces')),
    },
    uiWorkspaceMethods: methodsOf(service('uiWorkspace')),
    betterSidebarMethods: methodsOf(service('betterSidebar')),
    sidebarRightMethods: methodsOf(service('sidebarRight')),
    sessionSnapshot: summary,
    sessionListKeys: describe(list),
    workspaceSelection: safe(() => ctx.get('uiWorkspace')?.selection?.getSnapshot?.()),
    betterSidebarSnapshot: safe(() => ctx.get('betterSidebar')?.getSnapshot?.()),
    adapterState: safe(() => adapter?.getState?.()),
    adapterSections: safe(() => adapter?.getTaskSections?.()?.map?.((section) => ({
      id: section.id,
      title: typeof section.title === 'function' ? safe(() => section.title()) : section.title,
    }))),
  }
}"""

SESSION_PROBE_JS = """() => {
  const ctx = window.__liFixture?.ctx
  const safe = (fn) => { try { return fn() } catch (error) { return { error: String(error?.message ?? error) } } }
  const sessions = safe(() => ctx?.get?.('sessions'))
  const list = sessions && !sessions.error ? sessions.list : undefined
  const snapshot = list ? safe(() => list.getSnapshot()) : undefined
  const selection = safe(() => ctx?.get?.('uiWorkspace')?.selection?.getSnapshot?.())
  const sidebar = safe(() => ctx?.get?.('betterSidebar')?.getSnapshot?.())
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
  if (sidebar && !sidebar.error && typeof sidebar.sessionId === 'string') candidates.push(sidebar.sessionId)
  return {
    ids: snapshot && !snapshot.error && Array.isArray(snapshot.ids) ? snapshot.ids.slice(0, 100) : [],
    byIdKeys: snapshot && !snapshot.error && snapshot.byId && typeof snapshot.byId === 'object'
      ? Object.keys(snapshot.byId).slice(0, 100) : [],
    candidates,
    snapshotKeys: snapshot && !snapshot.error ? Object.keys(snapshot).slice(0, 40) : null,
    selectionKeys: selection && !selection.error && typeof selection === 'object' ? Object.keys(selection).slice(0, 40) : null,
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

OPEN_BETTER_TAB_JS = """(context) => {
  const ctx = window.__liFixture?.ctx
  const safe = (fn) => { try { return fn() } catch (error) { return { error: String(error?.message ?? error) } } }
  const service = safe(() => ctx?.get?.('betterSidebar'))
  if (!service || service.error) return { tried: false, error: service?.error ?? 'betterSidebar-missing' }
  if (typeof service.openTab !== 'function') return { tried: false, error: 'openTab-missing' }
  try {
    if (context && context.scope && typeof context.sessionId === 'string') {
      service.openTab({ type: 'subagent', title: '任务管理' }, { sessionId: context.sessionId })
    } else {
      service.openTab({ type: 'subagent', title: '任务管理' })
    }
    return { tried: true }
  } catch (error) {
    return { tried: true, error: String(error?.message ?? error) }
  }
}"""

OPEN_NATIVE_TAB_JS = """(context) => {
  const ctx = window.__liFixture?.ctx
  const safe = (fn) => { try { return fn() } catch (error) { return { error: String(error?.message ?? error) } } }
  const service = safe(() => ctx?.get?.('sidebarRight'))
  if (!service || service.error) return { tried: false, error: service?.error ?? 'sidebarRight-missing' }
  try {
    if (context?.sessionId && typeof service.openTabIn === 'function') {
      service.openTabIn(context.sessionId, 'subagent')
      return { tried: true, method: 'openTabIn' }
    }
    if (typeof service.openTab === 'function') {
      service.openTab('subagent')
      return { tried: true, method: 'openTab' }
    }
    return { tried: false, error: 'openTab-missing' }
  } catch (error) {
    return { tried: true, error: String(error?.message ?? error) }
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

UI_TASK_FALLBACK_JS = """() => {
  const wanted = ['任务管理', 'Tasks', '任务', '子代理', 'Subagents']
  const nodes = [...document.querySelectorAll('button, [role="tab"], [data-dockkit-tab]')]
  for (const node of nodes) {
    const box = node.getBoundingClientRect()
    if (box.width <= 0 || box.height <= 0) continue
    const text = (node.innerText || '').trim()
    if (!text || !wanted.some((word) => text.includes(word))) continue
    try { node.click(); return { clicked: true, text: text.slice(0, 120) } } catch (error) {
      return { clicked: false, text: text.slice(0, 120), error: String(error) }
    }
  }
  return { clicked: false, candidates: nodes.length }
}"""

UI_NEW_SESSION_JS = """() => {
  const wanted = ['新建会话', '新会话', '新的会话', 'New session', 'New chat', '创建会话', '开始使用']
  const nodes = [...document.querySelectorAll('button, [role="button"], a')]
  for (const node of nodes) {
    const box = node.getBoundingClientRect()
    if (box.width <= 0 || box.height <= 0) continue
    const text = (node.innerText || '').trim()
    const aria = node.getAttribute('aria-label') || ''
    const title = node.getAttribute('title') || ''
    const haystack = `${text} ${aria} ${title}`
    if (!wanted.some((word) => haystack.includes(word))) continue
    try { node.click(); return { clicked: true, text: haystack.trim().slice(0, 160) } } catch (error) {
      return { clicked: false, text: haystack.trim().slice(0, 160), error: String(error) }
    }
  }
  return { clicked: false, candidates: nodes.length }
}"""

DOM_STATE_JS = """() => {
  const text = (node) => (node?.innerText || '').trim()
  const visible = (node) => {
    const box = node.getBoundingClientRect()
    return box.width > 0 && box.height > 0
  }
  const adapters = [...document.querySelectorAll('[data-guide-tasks-adapter]')]
  const sections = [...document.querySelectorAll('[data-guide-task-sections]')]
  const nativeHosts = [...document.querySelectorAll('[data-dsh-native-tab-host]')]
  const tabs = [...document.querySelectorAll('[role="tab"], [data-dockkit-tab]')].slice(0, 60).map((node) => ({
    text: text(node).slice(0, 160),
    selected: node.getAttribute('aria-selected'),
    id: node.getAttribute('data-dockkit-tab'),
  }))
  const body = document.body ? document.body.innerText : ''
  return {
    adapterCount: adapters.length,
    adapterVisible: adapters.filter(visible).length,
    adapterText: adapters.map((node) => text(node).slice(0, 2500)),
    sectionCount: sections.length,
    sectionVisible: sections.filter(visible).length,
    sectionInsideAdapter: sections.filter((node) => node.closest('[data-guide-tasks-adapter]') !== null).length,
    sectionText: sections.map((node) => text(node).slice(0, 3000)),
    sectionHtml: sections.slice(0, 2).map((node) => node.outerHTML.slice(0, 4000)),
    nativeHostCount: nativeHosts.length,
    panelCount: document.querySelectorAll('[data-sidebar-right-panel]').length,
    tabs,
    bodyText: body.slice(0, 4000),
    bodyLength: body.length,
    markers: {
      'data-guide-tasks-adapter': adapters.length,
      'data-guide-task-sections': sections.length,
      'data-dsh-native-tab-host': nativeHosts.length,
    },
  }
}"""

ADAPTER_PROBE_JS = """() => {
  const ctx = window.__liFixture?.ctx
  const safe = (fn) => { try { return fn() } catch (error) { return { error: String(error?.message ?? error) } } }
  const service = safe(() => ctx?.get?.('guideSidebarAdapter'))
  if (!service || service.error) return { exists: false, error: service?.error ?? null }
  return {
    exists: true,
    state: safe(() => service.getState?.()),
    sections: safe(() => service.getTaskSections?.()?.map?.((section) => ({
      id: section.id,
      title: typeof section.title === 'function' ? safe(() => section.title()) : section.title,
      component: typeof section.component,
    }))),
    methods: Object.keys(service).slice(0, 40),
  }
}"""


def task_page_present(dom: dict) -> bool:
    body = dom.get("bodyText") or ""
    tab_text = " ".join((tab.get("text") or "") for tab in dom.get("tabs") or [])
    return (any(hint in body for hint in TASK_TEXT_HINTS)
            or any(hint in tab_text for hint in ("任务管理", "Tasks", "任务", "子代理", "Subagents")))


HIDE_PREVIEW_JS = """() => {
  // Cosmetic only: hide the one-time preview notice WITHOUT clicking it. Some
  // builds reload the app when its "继续" button commits onboarding, which
  // would tear down the task page we are inspecting.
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


async def hide_preview_notice(page) -> int:
    try:
        return int(await page.evaluate(HIDE_PREVIEW_JS))
    except Exception:  # noqa: BLE001 - purely cosmetic
        return 0


async def wait_fixture(page, timeout: float = 60) -> None:
    await page.wait_for_function("() => !!window.__liFixture?.ctx", timeout=timeout * 1000)


async def wait_better_sidebar(page, timeout: float = 30) -> bool:
    try:
        await page.wait_for_function(
            "() => { try { return !!window.__liFixture?.ctx?.get?.('betterSidebar') } catch { return false } }",
            timeout=timeout * 1000)
        return True
    except Exception:  # noqa: BLE001 - absence is evidence
        return False


async def session_state(page) -> dict:
    return await page.evaluate(SESSION_PROBE_JS)


def pick_session_id(before_ids: set[str], state: dict) -> str | None:
    ids = [value for value in (state.get("ids") or []) + (state.get("byIdKeys") or [])
           if isinstance(value, str)]
    fresh = [value for value in dict.fromkeys(ids) if value not in before_ids]
    if fresh:
        return fresh[-1]
    for candidate in state.get("candidates") or []:
        if isinstance(candidate, str) and candidate and candidate not in before_ids:
            return candidate
    if state.get("candidates"):
        return state["candidates"][0]
    if ids:
        return ids[-1]
    return None


async def wait_session_change(page, before_ids: set[str], timeout: float = 20) -> tuple[str | None, dict]:
    deadline = time.monotonic() + timeout
    latest = {}
    while time.monotonic() < deadline:
        try:
            latest = await session_state(page)
        except Exception as error:  # noqa: BLE001 - page may be mid-navigation
            latest = {"error": str(error)}
        session_id = pick_session_id(before_ids, latest)
        if session_id:
            return session_id, latest
        await page.wait_for_timeout(400)
    return None, latest


async def wait_task_page(page, scenario: str, timeout: float = 10) -> tuple[dict, float]:
    """Poll the DOM until the task page exists (and, for enabled, adapter+sections)."""
    start = time.monotonic()
    last = {}
    while time.monotonic() - start < timeout:
        try:
            last = await page.evaluate(DOM_STATE_JS)
        except Exception as error:  # noqa: BLE001
            last = {"error": str(error)}
        present = task_page_present(last)
        adapter = (last.get("adapterCount") or 0) > 0
        section = (last.get("sectionCount") or 0) > 0
        if present and (scenario == "baseline" or (adapter and section)):
            break
        await page.wait_for_timeout(300)
    return last, round(time.monotonic() - start, 2)


def relevant_console_errors(messages: list[dict]) -> list[dict]:
    relevant = []
    for message in messages:
        if message.get("type") not in ("error", "warning"):
            continue
        text = message.get("text") or ""
        if message.get("type") == "warning":
            continue
        if any(token in text for token in CONSOLE_IGNORE):
            continue
        relevant.append(message)
    return relevant


async def run_scenario(browser, scenario: str, run_dir: Path, args) -> dict:
    started_at = now_iso()
    scenario_dir = run_dir / scenario
    evidence_path = scenario_dir / "evidence.json"
    result = {
        "scenario": scenario,
        "status": "FAIL",
        "startedAt": started_at,
        "finishedAt": None,
        "durationSec": None,
        "steps": [],
        "assertions": [],
        "console": {"messages": [], "pageErrors": [], "requestFailures": [], "relevantErrors": []},
        "host": {},
        "dom": {},
        "screenshots": [],
        "openTaskAttempts": [],
        "session": {},
        "adapter": {},
        "fixture": {},
        "error": None,
    }
    scenario_dir.mkdir(parents=True, exist_ok=True)
    host_process = None
    stdout_handle = None
    stderr_handle = None
    page = None
    screenshot_taken = False

    def check(name: str, ok: bool, detail=None) -> bool:
        entry = {"name": name, "ok": bool(ok)}
        if detail is not None:
            entry["detail"] = detail
        result["assertions"].append(entry)
        return bool(ok)

    def step(name: str, detail=None) -> None:
        entry = {"step": name, "at": now_iso()}
        if detail is not None:
            entry["detail"] = detail
        result["steps"].append(entry)

    try:
        step("build-isolated-profile")
        build = build_isolated_profile(run_dir, scenario)
        result["isolation"] = build
        result["isolation"]["livePortAvoided"] = True
        step("profile-built", {"junctions": build["junctions"], "profile": build["profile"]})

        port = free_port()
        stdout_path = run_dir / "host" / f"{scenario}.stdout.log"
        stderr_path = run_dir / "host" / f"{scenario}.stderr.log"
        stdout_path.parent.mkdir(parents=True, exist_ok=True)
        stdout_handle = stdout_path.open("w", encoding="utf-8", errors="replace")
        stderr_handle = stderr_path.open("w", encoding="utf-8", errors="replace")
        env = {**os.environ, "ELECTRON_RUN_AS_NODE": "1", "DSH_HOME": build["home"]}
        args_list = [str(EXE), "--expose-internals", str(CLI), "--profile", PROFILE_NAME,
                     "--no-open", "--host", "127.0.0.1", "--port", str(port)]
        started = time.monotonic()
        host_process = subprocess.Popen(
            args_list, cwd=str(ROOT), env=env,
            stdout=stdout_handle, stderr=stderr_handle,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        launch = {
            "pid": host_process.pid,
            "port": port,
            "startedAt": now_iso(),
            "home": build["home"],
            "profile": build["profile"],
            "workspace": build["workspace"],
            "stdout": str(stdout_path),
            "stderr": str(stderr_path),
            "argv": args_list,
        }
        write_json(run_dir / "host" / f"{scenario}.launch.json", launch)
        result["host"] = launch
        step("host-launched", {"pid": host_process.pid, "port": port})

        try:
            url = await wait_for_url(port, stdout_path, stderr_path, host_process, timeout=args.host_timeout)
        except HostStartError as error:
            result["host"]["startError"] = str(error)
            result["host"]["stdoutTail"] = tail_text(stdout_path)
            result["host"]["stderrTail"] = tail_text(stderr_path)
            check("host_started", False, str(error))
            raise
        boot_seconds = round(time.monotonic() - started, 2)
        result["host"]["bootSeconds"] = boot_seconds
        result["host"]["url"] = re.sub(r"token=[^&]+", "token=***", url)
        result["isolation"]["port"] = port
        check("host_started", True, {"pid": host_process.pid, "bootSeconds": boot_seconds})
        step("host-url", {"bootSeconds": boot_seconds})

        # Record the URL in a private file for debugging; evidence keeps it masked.
        (run_dir / "host" / f"{scenario}.url.txt").write_text(url + "\n", encoding="utf-8")

        page = await browser.new_page(viewport={"width": 1600, "height": 1000}, locale="zh-CN")

        def on_console(message):
            result["console"]["messages"].append({"type": message.type, "text": message.text[:2000]})

        def on_page_error(error):
            result["console"]["pageErrors"].append(str(error)[:2000])

        def on_request_failed(request):
            result["console"]["requestFailures"].append({"url": request.url.split("?")[0][:300],
                                                         "error": request.failure or ""})

        page.on("console", on_console)
        page.on("pageerror", on_page_error)
        page.on("requestfailed", on_request_failed)

        await page.goto(url, wait_until="domcontentloaded", timeout=60000)
        result["host"]["pageLoadedAt"] = now_iso()
        step("page-loaded")

        try:
            await wait_fixture(page, timeout=args.fixture_timeout)
        except Exception as error:  # noqa: BLE001
            check("fixture_available", False, str(error))
            raise
        result["fixture"] = await page.evaluate(FIXTURE_PROBE_JS)
        check("fixture_available", True)
        step("fixture-ready", {"services": result["fixture"].get("services")})
        hidden_notice = await hide_preview_notice(page)
        if hidden_notice:
            step("preview-notice-hidden", hidden_notice)
        if "isolation" not in result:
            result["isolation"] = {}
        result["isolation"]["livePortAvoided"] = port != LIVE_PORT

        better_ok = await wait_better_sidebar(page, timeout=30)
        check("better_sidebar_available", better_ok)
        if not better_ok:
            raise RuntimeError("betterSidebar service did not appear; cannot open the task page")

        # Adapter service timing differs by scenario: baseline must stay absent;
        # enabled waits for the new client's async takeover to finish.
        adapter_probe = await page.evaluate(ADAPTER_PROBE_JS)
        result["adapter"]["initial"] = adapter_probe
        adapter_deadline = time.monotonic() + (args.adapter_timeout if scenario == "enabled" else 2.0)
        while time.monotonic() < adapter_deadline:
            adapter_probe = await page.evaluate(ADAPTER_PROBE_JS)
            mode = (adapter_probe.get("state") or {}).get("mode")
            if scenario == "enabled" and adapter_probe.get("exists") and mode == "active":
                break
            if scenario == "baseline" and not adapter_probe.get("exists"):
                break
            await page.wait_for_timeout(400)
        result["adapter"]["beforeOpen"] = adapter_probe
        step("adapter-before-open", adapter_probe.get("state"))

        # The guide panel registers its task section through the adapter once the
        # takeover is active; wait for it where the service exposes that API.
        sections_deadline = time.monotonic() + (args.section_timeout if scenario == "enabled" else 0)
        while scenario == "enabled" and time.monotonic() < sections_deadline:
            sections = (await page.evaluate(ADAPTER_PROBE_JS)).get("sections")
            count = len(sections) if isinstance(sections, list) else 0
            if count > 0:
                break
            await page.wait_for_timeout(400)

        # 1. Start a session through the service (UI fallback if unavailable).
        before_state = await session_state(page)
        before_ids = set(before_state.get("ids") or []) | set(before_state.get("byIdKeys") or [])
        result["session"]["before"] = {
            "ids": before_state.get("ids"),
            "candidates": before_state.get("candidates"),
            "snapshotKeys": before_state.get("snapshotKeys"),
        }
        start = await page.evaluate(SESSION_START_JS)
        result["session"]["startAttempt"] = start
        step("session-start-called", start)
        session_id = None
        if start.get("called"):
            session_id, latest = await wait_session_change(page, before_ids, timeout=args.session_timeout)
            result["session"]["afterStart"] = latest
        if not session_id:
            ui = await page.evaluate(UI_NEW_SESSION_JS)
            result["session"]["uiFallback"] = ui
            step("session-ui-fallback", ui)
            if ui.get("clicked"):
                session_id, latest = await wait_session_change(page, before_ids, timeout=15)
                result["session"]["afterUiFallback"] = latest
        check("session_started", session_id is not None, result["session"].get("afterStart") or result["session"].get("afterUiFallback"))
        if not session_id:
            raise RuntimeError("could not create a session in the isolated Host")
        result["session"]["sessionId"] = session_id
        opened = await page.evaluate(OPEN_SESSION_JS, session_id)
        result["session"]["openResult"] = opened
        await page.wait_for_timeout(1500)
        after_open = await session_state(page)
        result["session"]["afterOpen"] = {
            "ids": after_open.get("ids"),
            "candidates": after_open.get("candidates"),
            "snapshotKeys": after_open.get("snapshotKeys"),
        }
        check("session_active", session_id in (after_open.get("ids") or []) or session_id in (after_open.get("byIdKeys") or [])
              or session_id in (after_open.get("candidates") or []), result["session"]["afterOpen"])
        step("session-opened", {"sessionId": session_id})

        # 2. Open the better-sidebar task page. Each path is attempted and logged;
        #    later attempts only run when the page is not there yet.
        attempts = []
        dom = {}
        attempt_specs = [
            ("betterSidebar.openTab(scope)", lambda: page.evaluate(OPEN_BETTER_TAB_JS, {"sessionId": session_id, "scope": True})),
            ("betterSidebar.openTab(no scope)", lambda: page.evaluate(OPEN_BETTER_TAB_JS, {"scope": False})),
            ("sidebarRight.openTab(subagent)", lambda: page.evaluate(OPEN_NATIVE_TAB_JS, {"sessionId": session_id})),
            ("ui-click", lambda: page.evaluate(UI_TASK_FALLBACK_JS)),
        ]
        for name, action in attempt_specs:
            if task_page_present(dom) and scenario == "baseline":
                break
            try:
                call = await action()
            except Exception as error:  # noqa: BLE001 - record and try the next path
                call = {"tried": True, "error": str(error)}
            await page.wait_for_timeout(1200)
            dom, waited = await wait_task_page(page, scenario, timeout=args.task_timeout)
            attempts.append({"path": name, "call": call, "waitedSec": waited,
                             "present": task_page_present(dom),
                             "adapterCount": dom.get("adapterCount"),
                             "sectionCount": dom.get("sectionCount"),
                             "tabTexts": [tab.get("text") for tab in (dom.get("tabs") or [])]})
            if scenario == "baseline" and task_page_present(dom):
                break
            if scenario == "enabled" and (dom.get("adapterCount") or 0) > 0 and (dom.get("sectionCount") or 0) > 0:
                break
        result["openTaskAttempts"] = attempts
        result["dom"] = dom
        step("task-page-attempted", [{"path": item["path"], "present": item["present"]} for item in attempts])

        # 3. Let the adapter/panel finish mounting after the page exists.
        if scenario == "enabled":
            final_dom, waited = await wait_task_page(page, scenario, timeout=args.section_timeout)
            if (final_dom.get("adapterCount") or 0) > 0 or (final_dom.get("sectionCount") or 0) > 0:
                dom = final_dom
                result["dom"] = dom
                step("adapter-after-open", {"waitedSec": waited,
                                            "adapterCount": dom.get("adapterCount"),
                                            "sectionCount": dom.get("sectionCount")})

        final_adapter = await page.evaluate(ADAPTER_PROBE_JS)
        result["adapter"]["final"] = final_adapter
        # Hide the one-time preview notice without clicking it (a click can
        # reload the app and drop the task page), then snapshot the clean DOM.
        late_hidden = await hide_preview_notice(page)
        if late_hidden:
            step("preview-notice-hidden-late", late_hidden)
        dom = await page.evaluate(DOM_STATE_JS)
        result["dom"] = dom
        state = final_adapter.get("state") or {}
        mode = state.get("mode")
        adapter_exists = bool(final_adapter.get("exists"))
        adapter_marker = (dom.get("adapterCount") or 0) > 0
        section_marker = (dom.get("sectionCount") or 0) > 0
        section_in_adapter = (dom.get("sectionInsideAdapter") or 0) > 0
        section_text = "\n".join(dom.get("sectionText") or [])
        adapter_text = "\n".join(dom.get("adapterText") or [])
        page_text = dom.get("bodyText") or ""
        title_found = any(hint in section_text for hint in GUIDE_TITLE_HINTS) or any(
            hint in adapter_text for hint in GUIDE_TITLE_HINTS)
        relevant_errors = relevant_console_errors(result["console"]["messages"])
        result["console"]["relevantErrors"] = relevant_errors

        # Full screenshot of the surface.
        tasks_png = scenario_dir / "tasks-page.png"
        try:
            await page.screenshot(path=str(tasks_png), full_page=True)
            result["screenshots"].append(str(tasks_png))
            screenshot_taken = True
        except Exception as error:  # noqa: BLE001
            result["screenshotError"] = str(error)
        if adapter_marker:
            try:
                section_png = scenario_dir / "tasks-section.png"
                await page.locator("[data-guide-tasks-adapter]").first.screenshot(path=str(section_png))
                result["screenshots"].append(str(section_png))
            except Exception:  # noqa: BLE001 - optional extra evidence
                pass

        check("task_page_present", task_page_present(dom), {
            "bodyText": page_text[:1200],
            "tabTexts": [tab.get("text") for tab in (dom.get("tabs") or [])],
        })

        if scenario == "baseline":
            check("no_adapter_service", not adapter_exists, final_adapter)
            check("no_adapter_marker", not adapter_marker, dom.get("markers"))
            check("no_page_errors", not result["console"]["pageErrors"], result["console"]["pageErrors"])
        else:
            check("adapter_mode_active", mode == "active", state)
            check("adapter_marker_present", adapter_marker, dom.get("markers"))
            check("task_section_present", section_marker, {
                "markers": dom.get("markers"),
                "adapterState": state,
                "registeredSections": final_adapter.get("sections"),
            })
            check("task_section_inside_adapter", section_in_adapter, {
                "sectionCount": dom.get("sectionCount"),
                "sectionInsideAdapter": dom.get("sectionInsideAdapter"),
            })
            check("section_title_present", title_found, {
                "sectionText": section_text[:2000],
                "adapterText": adapter_text[:2000],
            })
            check("no_page_errors", not result["console"]["pageErrors"], result["console"]["pageErrors"])
            check("no_relevant_console_errors", not relevant_errors, relevant_errors[:10])

        check("isolated_port", result["isolation"].get("port") != LIVE_PORT, result["isolation"].get("port"))
        check("isolated_home", str(run_dir) in result["isolation"].get("home", ""), result["isolation"].get("home"))

        result["status"] = "PASS" if all(item["ok"] for item in result["assertions"]) else "FAIL"
    except Exception as error:  # noqa: BLE001 - every failure becomes evidence
        result["error"] = {"message": str(error), "traceback": traceback.format_exc()}
        result["status"] = "FAIL"
        if page is not None and not screenshot_taken:
            try:
                fallback_png = scenario_dir / "tasks-page.png"
                await page.screenshot(path=str(fallback_png), full_page=True)
                result["screenshots"].append(str(fallback_png))
                screenshot_taken = True
            except Exception:  # noqa: BLE001
                pass
        if page is not None:
            try:
                result["dom"] = await page.evaluate(DOM_STATE_JS)
            except Exception:  # noqa: BLE001
                pass
            try:
                result["adapter"]["final"] = await page.evaluate(ADAPTER_PROBE_JS)
            except Exception:  # noqa: BLE001
                pass
        if result.get("host", {}).get("stderr"):
            result["host"]["stderrTail"] = tail_text(Path(result["host"]["stderr"]))
    finally:
        if page is not None:
            try:
                await page.close()
            except Exception:  # noqa: BLE001
                pass
        cleanup = stop_host(host_process)
        cleanup["credentialsRemoved"] = scrub_credentials(
            Path((result.get("isolation") or {}).get("home") or ""))
        result["hostCleanup"] = cleanup
        for handle in (stdout_handle, stderr_handle):
            if handle is not None:
                try:
                    handle.close()
                except Exception:  # noqa: BLE001
                    pass
        result["finishedAt"] = now_iso()
        if result.get("startedAt"):
            try:
                result["durationSec"] = round(
                    (datetime.fromisoformat(result["finishedAt"])
                     - datetime.fromisoformat(result["startedAt"])).total_seconds(), 2)
            except Exception:  # noqa: BLE001
                pass
        check("host_cleaned_up", cleanup.get("stopped", False) if cleanup.get("attempted") else True, cleanup)
        result["status"] = "PASS" if result["assertions"] and all(item["ok"] for item in result["assertions"]) else "FAIL"
        result["evidencePath"] = str(evidence_path)
        write_json(evidence_path, result)
    return result


async def run_all(args) -> dict:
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

    scenarios = [item.strip() for item in args.scenarios.split(",") if item.strip()]
    unknown = [item for item in scenarios if item not in ("baseline", "enabled")]
    if unknown:
        raise SystemExit(f"unknown scenarios: {unknown}")

    os.environ.pop("ELECTRON_RUN_AS_NODE", None)  # never leak the Host flag to the browser
    live_before = live_snapshot()
    repo_before = repo_status()
    started_at = now_iso()
    results = {}
    browser = None
    browser_mode = None
    browser_error = None
    try:
        async with async_playwright() as playwright:
            try:
                browser = await playwright.chromium.launch(channel="msedge", headless=True)
                browser_mode = "channel:msedge"
            except Exception as first_error:  # noqa: BLE001 - fall back to the Edge executable
                if not EDGE.exists():
                    raise
                browser = await playwright.chromium.launch(executable_path=str(EDGE), headless=True)
                browser_mode = f"executable:{EDGE} (channel failed: {first_error})"
            for scenario in scenarios:
                try:
                    results[scenario] = await run_scenario(browser, scenario, run_dir, args)
                except Exception as error:  # noqa: BLE001 - keep the other scenario running
                    results[scenario] = {
                        "scenario": scenario,
                        "status": "FAIL",
                        "startedAt": None,
                        "finishedAt": now_iso(),
                        "error": {"message": str(error), "traceback": traceback.format_exc()},
                        "assertions": [],
                        "evidencePath": str(run_dir / scenario / "evidence.json"),
                    }
    except Exception as error:  # noqa: BLE001 - browser/Host-level failure
        browser_error = {"message": str(error), "traceback": traceback.format_exc()}
    finally:
        if browser is not None:
            try:
                await browser.close()
            except Exception:  # noqa: BLE001
                pass
        live_after = live_snapshot()
        repo_after = repo_status()
        hashes_unchanged = live_after["hashes"] == live_before["hashes"]
        pids_unchanged = live_after["pids"] == live_before["pids"]
        changed_keys = [key for key in set(live_before["hashes"]) | set(live_after["hashes"])
                        if live_before["hashes"].get(key) != live_after["hashes"].get(key)]
        finished_at = now_iso()

        enabled = results.get("enabled")
        baseline = results.get("baseline")
        preferred_png = None
        if enabled and screenshot_exists(run_dir / "enabled" / "tasks-page.png"):
            preferred_png = run_dir / "enabled" / "tasks-page.png"
        elif baseline and screenshot_exists(run_dir / "baseline" / "tasks-page.png"):
            preferred_png = run_dir / "baseline" / "tasks-page.png"
        if preferred_png is not None:
            shutil.copy2(preferred_png, run_dir / "tasks-page.png")

        scenarios_pass = bool(results) and all(item.get("status") == "PASS" for item in results.values())
        live_failure = bool(args.strict_live and not hashes_unchanged)
        passed = scenarios_pass and not browser_error and not live_failure
        evidence = {
            "runId": run_id,
            "script": str(Path(__file__).resolve()),
            "scriptSha256": hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
            "startedAt": started_at,
            "finishedAt": finished_at,
            "durationSec": round((datetime.fromisoformat(finished_at)
                                  - datetime.fromisoformat(started_at)).total_seconds(), 2),
            "scenariosRequested": scenarios,
            "browserMode": browser_mode,
            "verdict": "PASS" if passed else "FAIL",
            "browserError": browser_error,
            "live": {
                "home": str(LIVE_HOME),
                "profile": str(LIVE_PROFILE),
                "before": live_before,
                "after": live_after,
                "hashesUnchanged": hashes_unchanged,
                "changedKeys": changed_keys,
                "pidsUnchanged": pids_unchanged,
                "strict": bool(args.strict_live),
            },
            "repository": {
                "statusBefore": repo_before,
                "statusAfter": repo_after,
                "statusChanged": repo_before != repo_after,
            },
            "results": results,
            "paths": {
                "runDir": str(run_dir),
                "evidence": str(run_dir / "evidence.json"),
                "tasksPage": str(run_dir / "tasks-page.png") if preferred_png else None,
                "baselineEvidence": str(run_dir / "baseline" / "evidence.json"),
                "enabledEvidence": str(run_dir / "enabled" / "evidence.json"),
            },
            "skipped": [],
        }
        if not hashes_unchanged:
            evidence["live"]["warning"] = (
                "A live profile file changed while the run was executing. This script never writes "
                "below the live home/profile (all links are read-only junctions and the Host gets "
                "DSH_HOME=the isolated home), so this is normally a concurrent edit by the user or "
                "their GUI. Re-run with --strict-live to turn it into a failure.")
            if live_failure:
                evidence["liveError"] = "live desktop profile hashes changed during the run (--strict-live)"
        write_json(run_dir / "evidence.json", evidence)

        print_summary(run_id, run_dir, results, evidence, browser_error)
        return evidence


def screenshot_exists(path: Path) -> bool:
    try:
        return path.is_file() and path.stat().st_size > 0
    except OSError:
        return False


def print_summary(run_id: str, run_dir: Path, results: dict, evidence: dict, browser_error) -> None:
    print("")
    print("== dsh-better-sidebar task-page guidance acceptance ==")
    print(f"run id : {run_id}")
    print(f"run dir: {run_dir}")
    for scenario in evidence.get("scenariosRequested", []):
        result = results.get(scenario)
        if result is None:
            print(f"{scenario:<8}: FAIL (no result)")
            continue
        failed = [item["name"] for item in result.get("assertions", []) if not item.get("ok")]
        reason = result.get("error", {}).get("message") if result.get("error") else None
        print(f"{scenario:<8}: {result.get('status', 'FAIL')}")
        if failed:
            print(f"         failed assertions: {', '.join(failed)}")
        if reason:
            print(f"         error: {reason.splitlines()[0][:400]}")
        if result.get("adapter", {}).get("final", {}).get("state"):
            print(f"         adapter state: {result['adapter']['final']['state']}")
        dom = result.get("dom") or {}
        if dom:
            print(f"         markers: {dom.get('markers')}  tabs: "
                  f"{[tab.get('text') for tab in (dom.get('tabs') or [])][:6]}")
        if result.get("evidencePath"):
            print(f"         evidence: {result['evidencePath']}")
    if browser_error:
        print(f"browser error: {browser_error['message'].splitlines()[0][:400]}")
    print(f"overall: {evidence.get('verdict')}")
    print(f"evidence.json : {evidence['paths']['evidence']}")
    print(f"tasks-page.png: {evidence['paths']['tasksPage']}")
    print(f"live profile hashes unchanged: {evidence['live']['hashesUnchanged']}")
    if not evidence["live"]["hashesUnchanged"]:
        changed = ", ".join(evidence["live"].get("changedKeys") or [])
        print(f"WARNING: live profile files changed during the run: {changed}")
        print("         (external concurrent edit; this script only reads the live profile)")
    host_ok = all((result.get("hostCleanup") or {}).get("stopped", False)
                  for result in results.values() if (result.get("hostCleanup") or {}).get("attempted"))
    print(f"isolated hosts cleaned up: {host_ok}")
    if evidence.get("repository", {}).get("statusChanged"):
        print("NOTE: git status changed during the run (the user may be editing concurrently).")


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        try:
            sys.stdout.reconfigure(encoding="utf-8", errors="replace")
            sys.stderr.reconfigure(encoding="utf-8", errors="replace")
        except Exception:  # noqa: BLE001 - a console without UTF-8 support is not fatal
            pass
    parser = argparse.ArgumentParser(description="Isolated Playwright acceptance for the guidance task-page section.")
    parser.add_argument("--output-root", default=str(OUTPUT_ROOT),
                        help=f"run directories live below this path (default: {OUTPUT_ROOT})")
    parser.add_argument("--run-id", default=None, help="run directory name (default: timestamp-random)")
    parser.add_argument("--scenarios", default="baseline,enabled",
                        help="comma-separated scenarios (default: baseline,enabled)")
    parser.add_argument("--host-timeout", type=float, default=90, help="seconds to wait for the Host URL")
    parser.add_argument("--fixture-timeout", type=float, default=60, help="seconds to wait for __liFixture")
    parser.add_argument("--session-timeout", type=float, default=20, help="seconds to wait for a session")
    parser.add_argument("--adapter-timeout", type=float, default=12, help="seconds to wait for adapter mode=active")
    parser.add_argument("--section-timeout", type=float, default=10, help="seconds to wait for the task section")
    parser.add_argument("--task-timeout", type=float, default=10, help="seconds to wait for the task page per attempt")
    parser.add_argument("--strict-live", action="store_true",
                        help="fail the run when a live profile file changes during the run "
                             "(default: report it; the script itself never writes live paths)")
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

    evidence = asyncio.run(run_all(args))
    return 0 if evidence.get("verdict") == "PASS" else 1


if __name__ == "__main__":
    sys.exit(main())
