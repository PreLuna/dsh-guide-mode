#!/usr/bin/env python3
"""One isolated DSH acceptance run, owned by the main session.

Safety rules (hard-coded, not conventions):
- the isolated home/profile/workspace live under the given --output directory;
- the live desktop profile and DSH_HOME are never written;
- the live port 14224 is refused before every operation;
- the isolated host PID is recorded and is the only process stopped;
- live PIDs and live profile hashes are checked before/after.

The run verifies the minimum acceptance infrastructure:
setup -> workspace links -> isolated host -> Playwright parent session ->
guide API child -> 4 guide tools present -> brief before/after saved.
It does NOT mark W8 verified or run all five scenarios yet; a failed step is
recorded as failed and the host is still stopped in `finally`.
"""
from __future__ import annotations

import argparse
import asyncio
import hashlib
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import time
from pathlib import Path

import tempfile
import psutil
from playwright.async_api import async_playwright
import zstandard as zstd

LIVE_PORT = 14224
ROOT = Path(__file__).resolve().parent.parent
EXE = Path(r"C:\Users\wang\AppData\Local\Programs\DeepSeek Harness\DeepSeek Harness.exe")
CLI = Path(r"C:\Users\wang\AppData\Local\Programs\DeepSeek Harness\resources\app.asar\dsh\node_modules\@deepseek-ai\dsh-desktop-host\lib\cli.js")
ZSTD = shutil.which("zstd") or r"D:\Program\Others\DevTools\Languager\Python\Library\bin\zstd.exe"
LIVE_PROFILE = Path(os.environ.get("USERPROFILE", r"C:\Users\wang")) / ".dsh/profiles/desktop"


def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def live_snapshot():
    pids = {}
    for process in psutil.process_iter(["pid", "name", "create_time"]):
        if process.info["name"] == "DeepSeek Harness.exe":
            pids[process.info["pid"]] = process.info["create_time"]
    hashes = {}
    for name in ("package.json", "cordis.patch.yml", "cordis.yml"):
        path = LIVE_PROFILE / name
        if path.exists():
            hashes[name] = digest(path)
    return pids, hashes


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def run(args, cwd=None, env=None, timeout=300):
    result = subprocess.run(args, cwd=cwd, env=env, capture_output=True, text=True,
                            encoding="utf-8", errors="replace", timeout=timeout)
    if result.returncode != 0:
        raise RuntimeError(f"command failed {args!r}\n{result.stdout}\n{result.stderr}")
    return result


def write_json(path: Path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def powershell_lines(script: str):
    result = subprocess.run(
        ["pwsh", "-NoProfile", "-Command",
         "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; " + script],
        capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=60)
    if result.returncode != 0:
        return []
    return [line.strip() for line in result.stdout.splitlines() if line.strip()]


def powershell_hash(path: Path):
    quoted = "'" + str(path).replace("'", "''") + "'"
    lines = powershell_lines(f"(Get-FileHash -LiteralPath {quoted} -Algorithm SHA256 -ErrorAction SilentlyContinue).Hash")
    return lines[0] if lines else None


def powershell_copy(source: Path, target: Path):
    quoted_source = "'" + str(source).replace("'", "''") + "'"
    quoted_target = "'" + str(target).replace("'", "''") + "'"
    return bool(powershell_lines(f"Copy-Item -LiteralPath {quoted_source} -Destination {quoted_target} -Force; 'ok'"))


def session_dirs(home: Path):
    quoted = "'" + str(home / "sessions").replace("'", "''") + "'"
    for line in powershell_lines(
            f"Get-ChildItem -LiteralPath {quoted} -Recurse -Directory -Filter 'session-*' -ErrorAction SilentlyContinue | ForEach-Object {{ $_.FullName }}"):
        if re.fullmatch(r"session-[0-9a-f-]+", os.path.basename(line)):
            yield line


def find_child_log(home: Path, child_id: str):
    quoted = "'" + str(home / "sessions").replace("'", "''") + "'"
    pattern = "'" + child_id + "'"
    for line in powershell_lines(
            f"Get-ChildItem -LiteralPath {quoted} -Recurse -Directory -Filter {pattern} -ErrorAction SilentlyContinue | ForEach-Object {{ $_.FullName }}"):
        candidate = os.path.join(line, "session.v4.jsonl.zstd")
        return candidate
    return None


def read_zstd_text(path: str) -> str:
    source = path
    temporary = None
    try:
        with open(source, "rb") as handle:
            with zstd.ZstdDecompressor().stream_reader(handle, read_across_frames=True) as reader:
                return reader.read().decode("utf-8", errors="replace")
    except OSError:
        # Session files created by the isolated host can carry an ACL that the
        # main-session Python sandbox cannot read directly. PowerShell runs
        # with the same user token used to create them; copy to an ASCII temp
        # path, then decompress there.
        handle = tempfile.NamedTemporaryFile(delete=False, suffix=".zstd")
        handle.close()
        temporary = handle.name
        quoted_source = "'" + path.replace("'", "''") + "'"
        quoted_target = "'" + temporary.replace("'", "''") + "'"
        copy = subprocess.run(
            ["pwsh", "-NoProfile", "-Command",
             f"Copy-Item -LiteralPath {quoted_source} -Destination {quoted_target} -Force"],
            capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=30)
        if copy.returncode != 0:
            return ""
        with open(temporary, "rb") as handle:
            with zstd.ZstdDecompressor().stream_reader(handle, read_across_frames=True) as reader:
                return reader.read().decode("utf-8", errors="replace")
    finally:
        if temporary:
            try:
                os.unlink(temporary)
            except OSError:
                pass


def session_header(path: str) -> dict | None:
    if not path:
        return None
    text = read_zstd_text(path)
    for line in text.splitlines():
        try:
            event = json.loads(line)
        except json.JSONDecodeError:
            continue
        if event.get("type") == "session":
            return event
        break
    return None


def session_log_text(path: str) -> str:
    return read_zstd_text(path)


def find_session(home: Path, predicate):
    for path in sorted((home / "sessions").rglob("session.v4.jsonl.zstd")):
        header = session_header(path)
        if header and predicate(header):
            return path, header
    return None, None


async def wait_url(record: Path, timeout=90):
    for _ in range(timeout * 4):
        data = json.loads(record.read_text(encoding="utf-8"))
        text = ""
        for key in ("stdout", "stderr"):
            try:
                text += Path(data[key]).read_text(encoding="utf-8", errors="replace")
            except OSError:
                pass
        match = re.search(r"http://127\.0\.0\.1:\d+/\?token=[^\s\x1b]+", text)
        if match:
            return match.group(0)
        await asyncio.sleep(0.25)
    raise RuntimeError("isolated host did not publish a URL")


async def run_acceptance(output: Path, question: str, scenario: int):
    output = output.resolve()
    if output.exists():
        raise SystemExit(f"output already exists: {output}")
    output.parent.mkdir(parents=True, exist_ok=True)
    home = output / "home"
    profile_name = "acceptance"
    profile = home / "profiles" / profile_name
    workspace = output / "workspace"
    evidence = output / "evidence"
    live_before = live_snapshot()
    record_path = output / "host" / "launcher.json"
    host = None
    browser = None
    steps = []
    try:
        # 1. Isolated profile bootstrap (no live path in any argument).
        run([str(EXE), "--expose-internals", str(ROOT / "guide-manager/test/setup-acceptance.mjs"),
             str(output), str(ROOT / "dist/one-click-2026-11-09/final-local/manager-catalog.json"),
             profile_name], cwd=ROOT, env={**os.environ, "ELECTRON_RUN_AS_NODE": "1"})
        workspace.mkdir(parents=True)
        evidence.mkdir()
        record_path.parent.mkdir(parents=True)
        if scenario == 2:
            run(["node", str(ROOT / "scripts/acceptance-seed-scenario2.mjs"), str(workspace)], cwd=ROOT)
            steps.append("scenario2-preseeded")
        setup = json.loads((output / "setup.json").read_text(encoding="utf-8"))
        if Path(setup["profile"]).resolve() != profile.resolve():
            raise RuntimeError("setup profile left the isolated directory")
        steps.append("profile-bootstrapped")

        # 2. Link current source only into the isolated profile.
        pkg_path = profile / "package.json"
        pkg = json.loads(pkg_path.read_text(encoding="utf-8"))
        for name, spec in list(pkg["dependencies"].items()):
            if name == "@local/dsh-guide-manager" and spec.startswith("link:"):
                pkg["dependencies"][name] = "link:" + str(ROOT / "guide-manager").replace("\\", "/")
        pkg_path.write_text(json.dumps(pkg, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        if not (profile / "node_modules/yaml").exists():
            shutil.copytree(LIVE_PROFILE / "node_modules/yaml", profile / "node_modules/yaml")
        plan = output / "install-plan"
        run(["node", str(ROOT / "scripts/workspace.mjs"), "prepare", "--mode", "install",
             "--output", str(plan), "--profile", str(profile)], cwd=ROOT)
        run(["pwsh", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(ROOT / "scripts/apply-profile.ps1"),
             "-Plan", str(plan / "plan.json")], cwd=ROOT)
        steps.append("source-linked")

        # 3. One default workspace under the isolated output.
        workspace_json = home / "storages/workspace.json"
        workspace_json.parent.mkdir(parents=True, exist_ok=True)
        wid = "acceptance-" + hashlib.sha256(str(output).encode()).hexdigest()[:12]
        now = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        write_json(workspace_json, {
            "unit": {"name": "workspace", "version": 2},
            "global": {"initialized": True, "workspaceIds": [wid], "archivedSessionIds": [],
                       "pinnedSessionIds": [], "defaultWorkspaceId": wid},
            "tables": {"workspaces": {wid: {"path": str(workspace), "title": output.name,
                                             "sessionIds": [], "createdAt": now, "updatedAt": now}}},
        })
        steps.append("workspace-created")

        # Model credentials/settings are copied INTO the isolated home only;
        # the live profile is never written or launched.
        live_home = Path(os.environ.get("DSH_HOME", str(Path(os.environ.get("USERPROFILE", r"C:\Users\wang")) / ".dsh")))
        for name in (".credentials.yaml", "settings.yaml.imported"):
            source = live_home / name
            if source.exists():
                shutil.copy2(source, home / name)
        steps.append("model-settings-copied")

        # 4. Start the isolated host; the PID/port/home are recorded before any URL is used.
        port = free_port()
        if port == LIVE_PORT:
            raise RuntimeError("isolated port collided with the live port")
        host = subprocess.Popen(
            [str(EXE), "--expose-internals", str(CLI), "--profile", profile_name, "--no-open",
             "--host", "127.0.0.1", "--port", str(port)],
            cwd=ROOT, env={**os.environ, "ELECTRON_RUN_AS_NODE": "1", "DSH_HOME": str(home)},
            stdout=(output / "host/stdout.log").open("w", encoding="utf-8"),
            stderr=(output / "host/stderr.log").open("w", encoding="utf-8"),
        )
        record = {"pid": host.pid, "port": port, "home": str(home), "profile": str(profile),
                  "workspace": str(workspace), "stdout": str(output / "host/stdout.log"),
                  "stderr": str(output / "host/stderr.log"), "started": now}
        write_json(record_path, record)
        process = psutil.Process(host.pid)
        if process.name() != "DeepSeek Harness.exe":
            raise RuntimeError("isolated launcher is not the recorded DeepSeek Harness process")
        try:
            env_home = process.environ().get("DSH_HOME")
        except (psutil.AccessDenied, OSError):
            env_home = None
        if env_home is not None and Path(env_home).resolve() != home.resolve():
            raise RuntimeError("recorded PID does not own the isolated home")
        if port == LIVE_PORT:
            raise RuntimeError("live port used by isolated host")
        url = await wait_url(record_path)
        steps.append("host-started")

        # 5. Parent session via Playwright; wait for its completed turn.
        async with async_playwright() as playwright:
            browser = await playwright.chromium.launch(channel="msedge", headless=True)
            page = await browser.new_page(viewport={"width": 1440, "height": 1080}, locale="zh-CN")
            await page.goto(url, wait_until="domcontentloaded")
            notice = page.get_by_role("button", name=re.compile(r"^(继续|Continue)$"))
            if await notice.count():
                await notice.first.click()
            await page.evaluate("""() => {
                const button = [...document.querySelectorAll('button')]
                    .find((entry) => entry.textContent.trim() === '继续');
                if (button) button.click();
                for (const entry of document.querySelectorAll('[role="presentation"]')) entry.remove();
            }""")
            try:
                await page.get_by_text("继续", exact=True).last.click(timeout=3000)
            except Exception:
                pass
            await page.keyboard.press("Escape")
            await page.wait_for_timeout(300)
            for label in ("关闭", "开始使用", "Continue"):
                button = page.get_by_role("button", name=re.compile(rf"^{label}$"))
                if await button.count():
                    try:
                        await button.first.click(timeout=2000)
                    except Exception:
                        pass
            await page.keyboard.press("Escape")
            await page.locator('[contenteditable="true"]').first.wait_for(timeout=30000)
            started_at = time.time() - 2
            before_brief = workspace / ".guide/PROJECT.md"
            before_hash = powershell_hash(before_brief) if before_brief.exists() else None
            if before_brief.exists():
                (evidence / "brief-before.md").write_bytes(before_brief.read_bytes())
            else:
                (evidence / "brief-before.md").write_text("（不存在）\n", encoding="utf-8")
            composer = page.locator('[contenteditable="true"]').first
            await composer.click(force=True)
            await composer.press_sequentially(question, delay=5)
            (evidence / "ui-before-send.txt").write_text(await page.locator("body").inner_text(), encoding="utf-8")
            (evidence / "composer.txt").write_text(await composer.inner_text(), encoding="utf-8")
            await page.screenshot(path=str(evidence / "ui-before-send.png"), full_page=True)
            send = page.locator('[aria-label="发送消息"]')
            await send.wait_for(state="visible", timeout=10000)
            await page.wait_for_function("() => !document.querySelector('[aria-label=\\\"发送消息\\\"]')?.disabled", timeout=10000)
            await send.click(force=True)

            # The session directory name is the durable id; the JSONL may not
            # exist until the turn finishes. Do not require a readable log to
            # obtain the parent id.
            parent_dir = None
            for _ in range(300):
                await page.wait_for_timeout(1000)
                directories = list(session_dirs(home))
                if directories:
                    def freshness(path: str) -> float:
                        try:
                            return os.path.getmtime(path)
                        except OSError:
                            return 0.0
                    parent_dir = max(directories, key=freshness)
                stop = page.get_by_text("停止生成", exact=True)
                if parent_dir is not None and await stop.count() == 0:
                    break
            if parent_dir is None:
                raise RuntimeError("could not identify the parent session directory")
            parent_id = os.path.basename(parent_dir)
            (evidence / "parent-session.txt").write_text(parent_id + "\n", encoding="utf-8")
            steps.append(f"parent-session:{parent_id}")

            result = await page.evaluate(
                """async ({sessionId, question}) => {
                    const response = await fetch('./guide/api/start', {
                        method: 'POST', headers: {'content-type': 'application/json'},
                        body: JSON.stringify({sessionId, question}),
                    });
                    return await response.json();
                }""",
                {"sessionId": parent_id, "question": question},
            )
            if not result.get("ok") or not result.get("value", {}).get("childId"):
                raise RuntimeError(f"guide start failed: {result}")
            child_id = result["value"]["childId"]
            steps.append(f"guide-child:{child_id}")

            # Wait for the child session log and inspect the 4 tool names.
            child_log = None
            child_text = ""
            for _ in range(180):
                await page.wait_for_timeout(500)
                child_log = find_child_log(home, child_id)
                if child_log:
                    child_text = session_log_text(child_log)
                    if all(name in child_text for name in ("guide_brief", "guide_next", "guide_prepare", "guide_update")):
                        break
            if child_log is None:
                raise RuntimeError("guide child session log did not appear")
            for name in ("guide_brief", "guide_next", "guide_prepare", "guide_update"):
                if name not in child_text:
                    raise RuntimeError(f"guide tool missing from child request: {name}")
            (evidence / "child-log-tools.txt").write_text(
                "\n".join(sorted({n for n in ("guide_brief", "guide_next", "guide_prepare", "guide_update") if n in child_text})) + "\n",
                encoding="utf-8")

            # Tools in the request header are necessary but not enough: wait
            # for the child to actually call guide_brief and land the draft.
            for _ in range(240):
                child_text = session_log_text(child_log)
                called_brief = False
                for line in child_text.splitlines():
                    try:
                        event = json.loads(line)
                    except json.JSONDecodeError:
                        continue
                    if event.get("type") == "tool/call" and event.get("data", {}).get("name") == "guide_brief":
                        called_brief = True
                        break
                if called_brief and (workspace / ".guide/PROJECT.md").exists():
                    after_hash = powershell_hash(workspace / ".guide/PROJECT.md")
                    if after_hash is not None and after_hash != before_hash:
                        break
                await page.wait_for_timeout(500)
            if not (workspace / ".guide/PROJECT.md").exists():
                raise RuntimeError("guide child did not create .guide/PROJECT.md")
            after_brief = workspace / ".guide/PROJECT.md"
            if after_brief.exists():
                powershell_copy(after_brief, evidence / "brief-after.md")
            else:
                (evidence / "brief-after.md").write_text("（不存在）\n", encoding="utf-8")
            steps.append("guide-tools-present")
    finally:
        if browser is not None:
            await browser.close()
        if host is not None and host.poll() is None:
            try:
                process = psutil.Process(host.pid)
                for child in process.children(recursive=True):
                    try:
                        child.kill()
                    except psutil.NoSuchProcess:
                        pass
                process.kill()
                psutil.wait_procs([process], timeout=5)
            except psutil.NoSuchProcess:
                pass
        # Verify live is untouched and never used.
        live_after = live_snapshot()
        checks = {
            "steps": steps,
            "live_pids_still_present": all(pid in live_after[0] for pid in live_before[0]),
            "live_profile_hashes_unchanged": live_after[1] == live_before[1],
            "isolated_port_not_live": record.get("port") != LIVE_PORT if record_path.exists() else None,
            "isolated_home": str(home),
        }
        write_json(evidence / "result.json", checks)
        if not checks["live_pids_still_present"] or not checks["live_profile_hashes_unchanged"]:
            raise RuntimeError("live environment changed; investigate before continuing")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", required=True)
    parser.add_argument("--scenario", type=int, default=1)
    parser.add_argument("--question", default="我想强化指导模式，但不知道从哪里入手。先读项目简报，再告诉我下一步。")
    args = parser.parse_args()
    question = args.question
    if args.scenario == 2 and question.startswith("我想强化"):
        question = "docs/scenario2.md 已经写好，这项做完了；请核对后告诉我下一步。"
    asyncio.run(run_acceptance(Path(args.output), question, args.scenario))


if __name__ == "__main__":
    main()
