#!/usr/bin/env python3
"""
Harness Step Executor — phase 내 step을 순차 실행하고 자가 교정한다.

Usage:
    python3 scripts/execute.py <phase-dir> [--push]
"""

import argparse
import contextlib
import fcntl
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time
import types
from datetime import datetime, timezone, timedelta
from pathlib import Path
from typing import Optional

from codex_cli import codex_command

HARNESS_VERSION = "0.3.0"
ROOT = Path(__file__).resolve().parent.parent

PLACEHOLDER_RE = re.compile(r"\{[가-힣A-Za-z0-9 _./,()·\-+:'\"]+?\}")


@contextlib.contextmanager
def progress_indicator(label: str):
    """터미널 진행 표시기. with 문으로 사용하며 .elapsed 로 경과 시간을 읽는다."""
    frames = "◐◓◑◒"
    stop = threading.Event()
    t0 = time.monotonic()

    def _animate():
        idx = 0
        while not stop.wait(0.12):
            sec = int(time.monotonic() - t0)
            sys.stderr.write(f"\r{frames[idx % len(frames)]} {label} [{sec}s]")
            sys.stderr.flush()
            idx += 1
        sys.stderr.write("\r" + " " * (len(label) + 20) + "\r")
        sys.stderr.flush()

    th = threading.Thread(target=_animate, daemon=True)
    th.start()
    info = types.SimpleNamespace(elapsed=0.0)
    try:
        yield info
    finally:
        stop.set()
        th.join()
        info.elapsed = time.monotonic() - t0


class StepExecutor:
    """Phase 디렉토리 안의 step들을 순차 실행하는 하네스."""

    MAX_RETRIES = 3
    FEAT_MSG = "feat({phase}): step {num} — {name}"
    CHORE_MSG = "chore({phase}): step {num} output"
    TZ = timezone(timedelta(hours=9))

    def __init__(self, phase_dir_name: str, *, auto_push: bool = False):
        self._root = str(ROOT)
        self._phases_dir = ROOT / "phases"
        self._phase_dir = self._phases_dir / phase_dir_name
        self._phase_dir_name = phase_dir_name
        self._top_index_file = self._phases_dir / "index.json"
        self._auto_push = auto_push

        if not self._phase_dir.is_dir():
            print(f"ERROR: {self._phase_dir} not found")
            sys.exit(1)

        self._index_file = self._phase_dir / "index.json"
        if not self._index_file.exists():
            print(f"ERROR: {self._index_file} not found")
            sys.exit(1)

        idx = self._read_json(self._index_file)
        self._project = idx.get("project", "project")
        self._phase_name = idx.get("phase", phase_dir_name)
        self._total = len(idx["steps"])

    def run(self, *, preflight_only: bool = False, recover_environment: bool = False):
        with self._execution_lock():
            self._print_header()
            self._check_codex_cli()
            self._check_execution_environment()
            if preflight_only:
                return
            if recover_environment:
                self._recover_environment_failure()
            self._check_placeholders()
            self._check_blockers()
            self._checkout_branch()
            guardrails = self._load_guardrails()
            self._ensure_created_at()
            self._execute_all_steps(guardrails)
            self._finalize()

    # --- preflight ---

    @contextlib.contextmanager
    def _execution_lock(self):
        # Keep the file after unlock: unlinking it could let a third process
        # lock a different inode while another process still owns the old one.
        with open(Path(self._root) / ".harness-execute.lock", "a") as lock:
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                self._environment_error("다른 하네스가 실행 중입니다. 중복 실행하지 않습니다.")
            try:
                yield
            finally:
                fcntl.flock(lock, fcntl.LOCK_UN)

    @staticmethod
    def _environment_error(message: str):
        print(f"\n  실행 환경 점검 실패: {message}")
        print("  phase 상태·제품 파일·커밋은 변경하지 않습니다.")
        raise SystemExit(2)

    def _check_execution_environment(self):
        """Fail before a phase starts; model text alone is never success."""
        self._environment_verified = False
        self._browser_verified = False
        steps = self._read_json(self._index_file)["steps"]
        unfinished = next((step for step in steps if step["status"] != "completed"), None)
        needs_browser = (self._phase_dir_name == "0-offline-mvp" and unfinished is not None
                         and unfinished["step"] >= 6)

        def invoke(command, *, timeout=30, prompt=None):
            try:
                result = subprocess.run(command, cwd=self._root, input=prompt,
                                        capture_output=True, text=True, timeout=timeout)
            except (OSError, subprocess.TimeoutExpired):
                self._environment_error(f"{command[0]} 실행 불가 또는 시간 초과")
            if result.returncode != 0:
                if "sandbox_apply" in (result.stderr or "") + (result.stdout or ""):
                    self._environment_error(
                        "sandbox-exec: sandbox_apply: Operation not permitted "
                        f"(exit {result.returncode}). 일반 Terminal에서 같은 명령으로 확인하세요. "
                        "샌드박스·훅을 끄거나 trust를 우회하지 마세요."
                    )
                self._environment_error(f"{' '.join(command[:2])}: exit {result.returncode}")
            return result.stdout

        node_version = invoke(["node", "--version"]).strip()
        codex_version = invoke(["codex", "--version"]).strip()
        print(f"  Runtime: {node_version}, {codex_version}")
        print(f"  Node: {shutil.which('node')}")
        print(f"  Codex: {shutil.which('codex')}")
        for actual, pattern, minimum in (
            (node_version, r"v(\d+)\.(\d+)\.(\d+)", (26, 13, 0)),
            (codex_version, r"codex-cli (\d+)\.(\d+)\.(\d+)", (0, 167, 0)),
        ):
            match = re.fullmatch(pattern, actual)
            if not match or tuple(map(int, match.groups())) < minimum:
                self._environment_error(
                    "Node 26.13.0 이상·Codex 0.167.0 이상이 필요합니다. "
                    "기존 Terminal은 nvm use 26.13.0 실행 후 다시 시도하세요."
                )

        # Codex 0.167 uses `sandbox -- COMMAND`; there is no macos subcommand.
        native_pwd = invoke(["codex", "sandbox", "--", "/bin/pwd"]).strip()
        if not native_pwd or Path(native_pwd).resolve() != Path(self._root).resolve():
            self._environment_error("네이티브 샌드박스의 작업 경로가 일치하지 않습니다.")
        try:
            doctor = json.loads(invoke(["codex", "doctor", "--network-only", "--json"], timeout=60))
        except json.JSONDecodeError:
            self._environment_error("Codex 연결 진단이 유효한 JSON을 반환하지 않았습니다.")
        if not isinstance(doctor, dict) or doctor.get("overallStatus") != "ok":
            self._environment_error("Codex 모델 연결 진단이 통과하지 못했습니다.")

        shell_command = (
            "pwd && git status --short && node --version && codex --version && "
            "npm ping --registry=https://registry.npmjs.org --fetch-retries=0 --fetch-timeout=15000"
        )
        if needs_browser:
            shell_command += " && node scripts/check-browser.mjs"
        prompt = (
            "하네스 실행 전 환경 점검이다. 파일 수정·phase 실행·commit·push는 금지한다. "
            "보호된 .env·.env.*·*.env를 읽거나 자동 로드하지 마라. "
            "샌드박스·훅을 우회하지 마라. 기본 로그인 셸의 exec_command 한 번으로 "
            f"다음 명령을 그대로 실행하고 결과를 보고하라: {shell_command}\n"
            "도구 실행이 실패하면 정확한 오류를 보고하고 즉시 중단하라."
        )
        command = codex_command(Path(self._root)) + [
            "--ask-for-approval", "never", "exec", "--sandbox", "workspace-write",
            "--json", "--color", "never", "-",
        ]
        print("  Checking workspace-write child command execution...", flush=True)
        output = invoke(command, timeout=180, prompt=prompt)
        try:
            events = [json.loads(line) for line in output.splitlines() if line.strip()]
            terminal = next((e for e in reversed(events)
                             if e.get("type") in ("turn.completed", "turn.failed")), {})
            commands = [e["item"] for e in events if e.get("type") == "item.completed"
                        and e.get("item", {}).get("type") == "command_execution"]
            verified = any(
                shell_command in item.get("command", "") and item.get("exit_code") == 0
                and all(value in item.get("aggregated_output", "")
                        for value in (self._root, node_version, codex_version))
                and (not needs_browser or re.search(
                    r"^HARNESS_BROWSER_OK [^\r\n]+$", item.get("aggregated_output", ""), re.MULTILINE))
                for item in commands
            )
            failed = any(item.get("exit_code") != 0 for item in commands)
        except (json.JSONDecodeError, AttributeError, TypeError, KeyError):
            self._environment_error("자식 Codex 실행 증거를 해석하지 못했습니다.")
        if terminal.get("type") != "turn.completed" or not verified or failed:
            if needs_browser and any(
                "MachPortRendezvousServer" in item.get("aggregated_output", "")
                and "Permission denied" in item.get("aggregated_output", "") for item in commands
            ):
                self._environment_error(
                    "Chromium의 macOS Mach IPC 등록이 거부됐습니다 (Permission denied 1100). "
                    "일반 Terminal에서도 같은 workspace-write 브라우저 점검을 확인하세요. "
                    "샌드박스·훅은 유지하며 step 6 차단을 해제하지 않습니다."
                )
            detail = "·Chromium" if needs_browser else ""
            self._environment_error(f"자식의 실제 명령{detail} 성공 증거가 없습니다. 텍스트 응답만으로 재개하지 않습니다.")
        self._environment_verified = True
        self._browser_verified = needs_browser
        print("  ✓ 모델 연결·네이티브 샌드박스·자식 workspace-write 실제 명령·npm 네트워크 통과")
        if needs_browser:
            print("  ✓ 같은 자식 workspace-write 샌드박스에서 실제 Chromium 실행·로컬 HTML 확인·종료 통과")

    def _recover_environment_failure(self):
        """Recover only known offline environment failures after verified preflight."""
        if not getattr(self, "_environment_verified", False):
            self._environment_error("실제 실행 환경 검증 전에 복구할 수 없습니다.")
        index = self._read_json(self._index_file)
        first = next((step for step in index.get("steps", []) if step.get("status") != "completed"), {})
        reason = first.get("blocked_reason", "") + first.get("error_message", "")
        initial_failure = first.get("step") == 0 and any(marker in reason for marker in (
            "sandbox_apply", "workspace routing discovery failed", "ENOTFOUND registry.npmjs.org",
        ))
        browser_failure = (first.get("step") == 6 and first.get("name") == "ward-map"
                           and "MachPortRendezvousServer" in reason and "Permission denied" in reason)
        if (self._phase_dir_name != "0-offline-mvp" or first.get("status") not in ("blocked", "error")
                or not (initial_failure or browser_failure)):
            self._environment_error("이 옵션은 offline step 0의 알려진 환경 오류와 step 6의 Chromium 권한 오류만 복구합니다.")
        if browser_failure and not getattr(self, "_browser_verified", False):
            self._environment_error("같은 자식 workspace-write에서 실제 Chromium 성공을 확인한 뒤에만 복구할 수 있습니다.")
        if any(s is not first and s.get("status") in ("blocked", "error") for s in index["steps"]):
            self._environment_error("다른 step의 차단·오류를 먼저 해결해야 합니다.")
        paths = [self._index_file, self._top_index_file]
        originals = {p: p.read_bytes() for p in paths}
        top = self._read_json(self._top_index_file)
        first["status"] = "pending"
        for key in ("blocked_reason", "error_message", "blocked_at", "failed_at", "started_at"):
            first.pop(key, None)
        for phase in top.get("phases", []):
            if phase.get("dir") == self._phase_dir_name:
                phase["status"] = "pending"
                for key in ("blocked_at", "failed_at"):
                    phase.pop(key, None)
        try:
            self._write_json(self._index_file, index)
            self._write_json(self._top_index_file, top)
            result = subprocess.run(
                [sys.executable, str(Path(self._root) / "scripts/validate_phase.py"), self._phase_dir_name],
                cwd=self._root, capture_output=True, text=True, timeout=30,
            )
            if result.returncode != 0:
                raise ValueError("phase validation failed")
        except BaseException:
            for path, original in originals.items():
                path.write_bytes(original)
            self._environment_error("복구 후 phase 검증이 실패해 기존 인덱스를 복원했습니다.")
        print(f"  ✓ step {first['step']} pending 복구·phase 검증 통과. 기존 하네스를 실행합니다.")

    def _check_codex_cli(self):
        if shutil.which("codex") is None:
            print("\n  ERROR: 'codex' CLI를 찾을 수 없습니다.")
            print("  Codex CLI를 설치한 후 `codex login`을 실행하세요.")
            print("  https://learn.chatgpt.com/docs/non-interactive-mode")
            sys.exit(1)

    def _check_placeholders(self):
        """AGENT.md / docs/*.md 에 템플릿 플레이스홀더가 남아있으면 중단."""
        offenders: list[tuple[Path, list[str]]] = []

        def scan(path: Path):
            if not path.exists():
                return
            text = path.read_text(encoding="utf-8")
            hits = PLACEHOLDER_RE.findall(text)
            hits = [h for h in hits if not self._is_code_token(h)]
            if hits:
                offenders.append((path, hits[:5]))

        scan(ROOT / "AGENT.md")
        docs_dir = ROOT / "docs"
        if docs_dir.is_dir():
            for doc in sorted(docs_dir.glob("*.md")):
                scan(doc)

        if offenders:
            print("\n  ERROR: 하네스 템플릿 플레이스홀더가 남아있습니다.")
            print("  execute.py는 AGENT.md와 docs/*.md를 매 step 프롬프트에 주입합니다.")
            print("  플레이스홀더가 남아있으면 가드레일이 무의미하고 Codex를 혼란스럽게 만듭니다.")
            print("  먼저 `python3 scripts/init.py` 로 초기화하거나 직접 채워주세요.\n")
            for path, hits in offenders:
                rel = path.relative_to(ROOT)
                print(f"  - {rel}: {', '.join(hits)}{' ...' if len(hits) >= 5 else ''}")
            sys.exit(1)

    @staticmethod
    def _is_code_token(token: str) -> bool:
        """코드 블록에서 흔히 나오는 중괄호 표현은 플레이스홀더로 취급하지 않는다."""
        inner = token[1:-1].strip()
        if not inner:
            return True
        # JSON/코드에 흔한 패턴 (예: {name}, {0}, {key: value})
        if ":" in inner or "=" in inner:
            return True
        return False

    # --- timestamps ---

    def _stamp(self) -> str:
        return datetime.now(self.TZ).strftime("%Y-%m-%dT%H:%M:%S%z")

    # --- JSON I/O ---

    @staticmethod
    def _read_json(p: Path) -> dict:
        return json.loads(p.read_text(encoding="utf-8"))

    @staticmethod
    def _write_json(p: Path, data: dict):
        p.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")

    # --- git ---

    def _run_git(self, *args) -> subprocess.CompletedProcess:
        cmd = ["git"] + list(args)
        return subprocess.run(cmd, cwd=self._root, capture_output=True, text=True)

    def _checkout_branch(self):
        branch = f"feat-{self._phase_name}"

        r = self._run_git("rev-parse", "--abbrev-ref", "HEAD")
        if r.returncode != 0:
            print(f"  ERROR: git을 사용할 수 없거나 git repo가 아닙니다.")
            print(f"  {r.stderr.strip()}")
            sys.exit(1)

        if r.stdout.strip() == branch:
            return

        r = self._run_git("rev-parse", "--verify", branch)
        r = self._run_git("checkout", branch) if r.returncode == 0 else self._run_git("checkout", "-b", branch)

        if r.returncode != 0:
            print(f"  ERROR: 브랜치 '{branch}' checkout 실패.")
            print(f"  {r.stderr.strip()}")
            print(f"  Hint: 변경사항을 stash하거나 commit한 후 다시 시도하세요.")
            sys.exit(1)

        print(f"  Branch: {branch}")

    def _commit_step(self, step_num: int, step_name: str):
        output_rel = f"phases/{self._phase_dir_name}/step{step_num}-output.json"
        index_rel = f"phases/{self._phase_dir_name}/index.json"

        self._run_git("add", "-A")
        self._run_git("reset", "HEAD", "--", output_rel)
        self._run_git("reset", "HEAD", "--", index_rel)

        if self._run_git("diff", "--cached", "--quiet").returncode != 0:
            msg = self.FEAT_MSG.format(phase=self._phase_name, num=step_num, name=step_name)
            r = self._run_git("commit", "-m", msg)
            if r.returncode == 0:
                print(f"  Commit: {msg}")
            else:
                print(f"  WARN: 코드 커밋 실패: {r.stderr.strip()}")

        self._run_git("add", "-A")
        if self._run_git("diff", "--cached", "--quiet").returncode != 0:
            msg = self.CHORE_MSG.format(phase=self._phase_name, num=step_num)
            r = self._run_git("commit", "-m", msg)
            if r.returncode != 0:
                print(f"  WARN: housekeeping 커밋 실패: {r.stderr.strip()}")

    # --- top-level index ---

    def _update_top_index(self, status: str):
        if not self._top_index_file.exists():
            return
        top = self._read_json(self._top_index_file)
        ts = self._stamp()
        for phase in top.get("phases", []):
            if phase.get("dir") == self._phase_dir_name:
                phase["status"] = status
                ts_key = {"completed": "completed_at", "error": "failed_at", "blocked": "blocked_at"}.get(status)
                if ts_key:
                    phase[ts_key] = ts
                break
        self._write_json(self._top_index_file, top)

    # --- guardrails & context ---

    def _load_guardrails(self) -> str:
        sections = []
        agent_md = ROOT / "AGENT.md"
        if agent_md.exists():
            sections.append(f"## 프로젝트 규칙 (AGENT.md)\n\n{agent_md.read_text()}")
        docs_dir = ROOT / "docs"
        if docs_dir.is_dir():
            for doc in sorted(docs_dir.glob("*.md")):
                sections.append(f"## {doc.stem}\n\n{doc.read_text()}")
        return "\n\n---\n\n".join(sections) if sections else ""

    @staticmethod
    def _build_step_context(index: dict) -> str:
        lines = [
            f"- Step {s['step']} ({s['name']}): {s['summary']}"
            for s in index["steps"]
            if s["status"] == "completed" and s.get("summary")
        ]
        if not lines:
            return ""
        return "## 이전 Step 산출물\n\n" + "\n".join(lines) + "\n\n"

    def _build_preamble(self, guardrails: str, step_context: str,
                        prev_error: Optional[str] = None) -> str:
        retry_section = ""
        if prev_error:
            retry_section = (
                f"\n## ⚠ 이전 시도 실패 — 아래 에러를 반드시 참고하여 수정하라\n\n"
                f"{prev_error}\n\n---\n\n"
            )
        return (
            f"당신은 {self._project} 프로젝트의 개발자입니다. 아래 step을 수행하세요.\n\n"
            f"{guardrails}\n\n---\n\n"
            f"{step_context}{retry_section}"
            f"## 작업 규칙\n\n"
            f"1. 이전 step에서 작성된 코드를 확인하고 일관성을 유지하라.\n"
            f"2. 이 step에 명시된 작업만 수행하라. 추가 기능이나 파일을 만들지 마라.\n"
            f"3. 기존 테스트를 깨뜨리지 마라.\n"
            f"4. AC(Acceptance Criteria) 검증을 직접 실행하라.\n"
            f"5. phases/{self._phase_dir_name}/index.json의 해당 step status를 업데이트하라:\n"
            f"   - AC 통과 → \"completed\" + \"summary\" 필드에 이 step의 산출물을 한 줄로 요약\n"
            f"   - {self.MAX_RETRIES}회 수정 시도 후에도 실패 → \"error\" + \"error_message\" 기록\n"
            f"   - 사용자 개입이 필요한 경우 (API 키, 인증, 수동 설정 등) → \"blocked\" + \"blocked_reason\" 기록 후 즉시 중단\n"
            f"6. git commit과 git push는 실행하지 마라. 하네스가 커밋을 담당한다.\n"
            f"7. 샌드박스에서 허용되지 않는 작업은 권한을 우회하지 말고 blocked로 기록하라.\n\n---\n\n"
        )

    # --- Codex 호출 ---

    def _invoke_codex(self, step: dict, preamble: str) -> dict:
        step_num, step_name = step["step"], step["name"]
        step_file = self._phase_dir / f"step{step_num}.md"

        if not step_file.exists():
            print(f"  ERROR: {step_file} not found")
            sys.exit(1)

        prompt = preamble + step_file.read_text()
        command = codex_command(Path(self._root)) + [
            "--ask-for-approval", "never", "exec",
            "--sandbox", "workspace-write", "--json", "--color", "never", "-",
        ]
        timed_out = False
        try:
            result = subprocess.run(
                command, input=prompt, cwd=self._root,
                capture_output=True, text=True, timeout=1800,
            )
            returncode, stdout, stderr = result.returncode, result.stdout, result.stderr
        except subprocess.TimeoutExpired as error:
            timed_out = True
            returncode = 124
            stdout = error.stdout or ""
            stderr = error.stderr or ""
            if isinstance(stdout, bytes):
                stdout = stdout.decode("utf-8", errors="replace")
            if isinstance(stderr, bytes):
                stderr = stderr.decode("utf-8", errors="replace")
            stderr += "\nCodex timed out after 1800 seconds."

        if returncode != 0:
            print(f"\n  WARN: Codex가 비정상 종료됨 (code {returncode})")
            if stderr:
                print(f"  stderr: {stderr[:500]}")

        events = []
        protocol_error = ""
        for line in stdout.splitlines():
            if not line.strip():
                continue
            try:
                event = json.loads(line)
                if not isinstance(event, dict) or not isinstance(event.get("type"), str):
                    raise ValueError("event must be an object with a type")
                events.append(event)
            except (json.JSONDecodeError, ValueError) as error:
                protocol_error = f"Invalid Codex JSONL: {error}"

        terminal = next((e for e in reversed(events)
                         if e["type"] in ("turn.completed", "turn.failed")), {})
        completed = terminal.get("type") == "turn.completed" and not protocol_error and not timed_out
        message = next((e.get("item", {}).get("text", "") for e in reversed(events)
                        if e["type"] == "item.completed"
                        and isinstance(e.get("item"), dict)
                        and e["item"].get("type") == "agent_message"), "")
        failure = next((e.get("error", e.get("message", "")) for e in reversed(events)
                        if e["type"] in ("turn.failed", "error")), "")
        if isinstance(failure, dict):
            failure = failure.get("message", str(failure))

        output = {
            "step": step_num, "name": step_name,
            "exitCode": returncode, "timedOut": timed_out,
            "stdout": stdout, "stderr": stderr,
            "events": events, "turnCompleted": completed,
            "message": message, "usage": terminal.get("usage", {}),
            "error": "" if completed and returncode == 0 else (
                stderr if timed_out else protocol_error or failure or stderr or "Codex turn did not complete."
            ),
        }
        out_path = self._phase_dir / f"step{step_num}-output.json"
        with open(out_path, "w") as f:
            json.dump(output, f, indent=2, ensure_ascii=False)

        return output

    # --- 헤더 & 검증 ---

    def _print_header(self):
        print(f"\n{'='*60}")
        print(f"  Harness Step Executor")
        print(f"  Phase: {self._phase_name} | Steps: {self._total}")
        if self._auto_push:
            print(f"  Auto-push: enabled")
        print(f"{'='*60}")

    def _check_blockers(self):
        index = self._read_json(self._index_file)
        for s in reversed(index["steps"]):
            if s["status"] == "error":
                print(f"\n  ✗ Step {s['step']} ({s['name']}) failed.")
                print(f"  Error: {s.get('error_message', 'unknown')}")
                print(f"  Fix and reset status to 'pending' to retry.")
                sys.exit(1)
            if s["status"] == "blocked":
                print(f"\n  ⏸ Step {s['step']} ({s['name']}) blocked.")
                print(f"  Reason: {s.get('blocked_reason', 'unknown')}")
                print(f"  Resolve and reset status to 'pending' to retry.")
                sys.exit(2)
            if s["status"] != "pending":
                break

    def _ensure_created_at(self):
        index = self._read_json(self._index_file)
        if "created_at" not in index:
            index["created_at"] = self._stamp()
            self._write_json(self._index_file, index)

    # --- 실행 루프 ---

    def _execute_single_step(self, step: dict, guardrails: str) -> bool:
        """단일 step 실행 (재시도 포함). 완료되면 True, 실패/차단이면 False."""
        step_num, step_name = step["step"], step["name"]
        done = sum(1 for s in self._read_json(self._index_file)["steps"] if s["status"] == "completed")
        prev_error = None

        for attempt in range(1, self.MAX_RETRIES + 1):
            index = self._read_json(self._index_file)
            step_context = self._build_step_context(index)
            preamble = self._build_preamble(guardrails, step_context, prev_error)

            tag = f"Step {step_num}/{self._total - 1} ({done} done): {step_name}"
            if attempt > 1:
                tag += f" [retry {attempt}/{self.MAX_RETRIES}]"

            with progress_indicator(tag) as pi:
                invoke_result = self._invoke_codex(step, preamble)
                elapsed = int(pi.elapsed)

            index = self._read_json(self._index_file)
            status = next((s.get("status", "pending") for s in index["steps"] if s["step"] == step_num), "pending")
            ts = self._stamp()

            invocation_ok = invoke_result["exitCode"] == 0 and invoke_result.get("turnCompleted", False)

            if status == "completed" and invocation_ok:
                for s in index["steps"]:
                    if s["step"] == step_num:
                        s["completed_at"] = ts
                self._write_json(self._index_file, index)
                self._commit_step(step_num, step_name)
                print(f"  ✓ Step {step_num}: {step_name} [{elapsed}s]")
                return True

            if status == "blocked":
                for s in index["steps"]:
                    if s["step"] == step_num:
                        s["blocked_at"] = ts
                self._write_json(self._index_file, index)
                reason = next((s.get("blocked_reason", "") for s in index["steps"] if s["step"] == step_num), "")
                print(f"  ⏸ Step {step_num}: {step_name} blocked [{elapsed}s]")
                print(f"    Reason: {reason}")
                self._update_top_index("blocked")
                sys.exit(2)

            err_msg = next(
                (s.get("error_message", "Step did not update status") for s in index["steps"] if s["step"] == step_num),
                "Step did not update status",
            )
            if not invocation_ok:
                detail = invoke_result.get("error") or invoke_result.get("stderr") or "incomplete turn"
                err_msg = f"Codex CLI exit code {invoke_result['exitCode']}: {detail}"

            if attempt < self.MAX_RETRIES:
                for s in index["steps"]:
                    if s["step"] == step_num:
                        s["status"] = "pending"
                        s.pop("error_message", None)
                self._write_json(self._index_file, index)
                prev_error = err_msg
                print(f"  ↻ Step {step_num}: retry {attempt}/{self.MAX_RETRIES} — {err_msg}")
            else:
                for s in index["steps"]:
                    if s["step"] == step_num:
                        s["status"] = "error"
                        s["error_message"] = f"[{self.MAX_RETRIES}회 시도 후 실패] {err_msg}"
                        s["failed_at"] = ts
                self._write_json(self._index_file, index)
                self._commit_step(step_num, step_name)
                print(f"  ✗ Step {step_num}: {step_name} failed after {self.MAX_RETRIES} attempts [{elapsed}s]")
                print(f"    Error: {err_msg}")
                self._update_top_index("error")
                sys.exit(1)

        return False  # unreachable

    def _execute_all_steps(self, guardrails: str):
        while True:
            index = self._read_json(self._index_file)
            pending = next((s for s in index["steps"] if s["status"] == "pending"), None)
            if pending is None:
                print("\n  All steps completed!")
                return

            step_num = pending["step"]
            for s in index["steps"]:
                if s["step"] == step_num and "started_at" not in s:
                    s["started_at"] = self._stamp()
                    self._write_json(self._index_file, index)
                    break

            self._execute_single_step(pending, guardrails)

    def _finalize(self):
        index = self._read_json(self._index_file)
        index["completed_at"] = self._stamp()
        self._write_json(self._index_file, index)
        self._update_top_index("completed")

        self._run_git("add", "-A")
        if self._run_git("diff", "--cached", "--quiet").returncode != 0:
            msg = f"chore({self._phase_name}): mark phase completed"
            r = self._run_git("commit", "-m", msg)
            if r.returncode == 0:
                print(f"  ✓ {msg}")

        if self._auto_push:
            branch = f"feat-{self._phase_name}"
            r = self._run_git("push", "-u", "origin", branch)
            if r.returncode != 0:
                print(f"\n  ERROR: git push 실패: {r.stderr.strip()}")
                sys.exit(1)
            print(f"  ✓ Pushed to origin/{branch}")

        print(f"\n{'='*60}")
        print(f"  Phase '{self._phase_name}' completed!")
        print(f"{'='*60}")


def main():
    parser = argparse.ArgumentParser(description="Harness Step Executor")
    parser.add_argument("phase_dir", help="Phase directory name (e.g. 0-mvp)")
    parser.add_argument("--push", action="store_true", help="Push branch after completion")
    checks = parser.add_mutually_exclusive_group()
    checks.add_argument("--preflight-only", action="store_true", help="실제 샌드박스·모델·자식 명령만 확인 (phase 실행 없음)")
    checks.add_argument("--recover-environment", action="store_true", help="환경 검증 후 offline step 0/6의 알려진 환경 차단 복구·검증·실행")
    args = parser.parse_args()

    StepExecutor(args.phase_dir, auto_push=args.push).run(
        preflight_only=args.preflight_only, recover_environment=args.recover_environment,
    )


if __name__ == "__main__":
    main()
