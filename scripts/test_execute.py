"""
하네스의 실행·상태·컨텍스트와 Codex CLI 계약을 검증한다.
"""

import json
import os
import subprocess
import sys
import textwrap
from datetime import datetime, timezone, timedelta
from pathlib import Path
from unittest.mock import patch, MagicMock

import pytest

sys.path.insert(0, str(Path(__file__).parent))
import execute as ex


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------

@pytest.fixture
def tmp_project(tmp_path):
    """phases/, AGENT.md, docs/ 를 갖춘 임시 프로젝트 구조."""
    phases_dir = tmp_path / "phases"
    phases_dir.mkdir()

    agent_md = tmp_path / "AGENT.md"
    agent_md.write_text("# Rules\n- rule one\n- rule two")

    docs_dir = tmp_path / "docs"
    docs_dir.mkdir()
    (docs_dir / "arch.md").write_text("# Architecture\nSome content")
    (docs_dir / "guide.md").write_text("# Guide\nAnother doc")

    return tmp_path


@pytest.fixture
def phase_dir(tmp_project):
    """step 3개를 가진 phase 디렉토리."""
    d = tmp_project / "phases" / "0-mvp"
    d.mkdir()

    index = {
        "project": "TestProject",
        "phase": "mvp",
        "steps": [
            {"step": 0, "name": "setup", "status": "completed", "summary": "프로젝트 초기화 완료"},
            {"step": 1, "name": "core", "status": "completed", "summary": "핵심 로직 구현"},
            {"step": 2, "name": "ui", "status": "pending"},
        ],
    }
    (d / "index.json").write_text(json.dumps(index, indent=2, ensure_ascii=False))
    (d / "step2.md").write_text("# Step 2: UI\n\nUI를 구현하세요.")

    return d


@pytest.fixture
def top_index(tmp_project):
    """phases/index.json (top-level)."""
    top = {
        "phases": [
            {"dir": "0-mvp", "status": "pending"},
            {"dir": "1-polish", "status": "pending"},
        ]
    }
    p = tmp_project / "phases" / "index.json"
    p.write_text(json.dumps(top, indent=2))
    return p


@pytest.fixture
def executor(tmp_project, phase_dir):
    """테스트용 StepExecutor 인스턴스. git 호출은 별도 mock 필요."""
    with patch.object(ex, "ROOT", tmp_project):
        inst = ex.StepExecutor("0-mvp")
    # 내부 경로를 tmp_project 기준으로 재설정
    inst._root = str(tmp_project)
    inst._phases_dir = tmp_project / "phases"
    inst._phase_dir = phase_dir
    inst._phase_dir_name = "0-mvp"
    inst._index_file = phase_dir / "index.json"
    inst._top_index_file = tmp_project / "phases" / "index.json"
    return inst


# ---------------------------------------------------------------------------
# _stamp (= 이전 now_iso)
# ---------------------------------------------------------------------------

class TestStamp:
    def test_returns_kst_timestamp(self, executor):
        result = executor._stamp()
        assert "+0900" in result

    def test_format_is_iso(self, executor):
        result = executor._stamp()
        dt = datetime.strptime(result, "%Y-%m-%dT%H:%M:%S%z")
        assert dt.tzinfo is not None

    def test_is_current_time(self, executor):
        before = datetime.now(ex.StepExecutor.TZ).replace(microsecond=0)
        result = executor._stamp()
        after = datetime.now(ex.StepExecutor.TZ).replace(microsecond=0) + timedelta(seconds=1)
        parsed = datetime.strptime(result, "%Y-%m-%dT%H:%M:%S%z")
        assert before <= parsed <= after


# ---------------------------------------------------------------------------
# _read_json / _write_json
# ---------------------------------------------------------------------------

class TestJsonHelpers:
    def test_roundtrip(self, tmp_path):
        data = {"key": "값", "nested": [1, 2, 3]}
        p = tmp_path / "test.json"
        ex.StepExecutor._write_json(p, data)
        loaded = ex.StepExecutor._read_json(p)
        assert loaded == data

    def test_save_ensures_ascii_false(self, tmp_path):
        p = tmp_path / "test.json"
        ex.StepExecutor._write_json(p, {"한글": "테스트"})
        raw = p.read_text()
        assert "한글" in raw
        assert "\\u" not in raw

    def test_save_indented(self, tmp_path):
        p = tmp_path / "test.json"
        ex.StepExecutor._write_json(p, {"a": 1})
        raw = p.read_text()
        assert "\n" in raw

    def test_load_nonexistent_raises(self, tmp_path):
        with pytest.raises(FileNotFoundError):
            ex.StepExecutor._read_json(tmp_path / "nope.json")


# ---------------------------------------------------------------------------
# _load_guardrails
# ---------------------------------------------------------------------------

class TestLoadGuardrails:
    def test_loads_agent_md_and_docs(self, executor, tmp_project):
        with patch.object(ex, "ROOT", tmp_project):
            result = executor._load_guardrails()
        assert "# Rules" in result
        assert "rule one" in result
        assert "# Architecture" in result
        assert "# Guide" in result

    def test_sections_separated_by_divider(self, executor, tmp_project):
        with patch.object(ex, "ROOT", tmp_project):
            result = executor._load_guardrails()
        assert "---" in result

    def test_docs_sorted_alphabetically(self, executor, tmp_project):
        with patch.object(ex, "ROOT", tmp_project):
            result = executor._load_guardrails()
        arch_pos = result.index("arch")
        guide_pos = result.index("guide")
        assert arch_pos < guide_pos

    def test_no_agent_md(self, executor, tmp_project):
        (tmp_project / "AGENT.md").unlink()
        with patch.object(ex, "ROOT", tmp_project):
            result = executor._load_guardrails()
        assert "AGENT.md" not in result
        assert "Architecture" in result

    def test_no_docs_dir(self, executor, tmp_project):
        import shutil
        shutil.rmtree(tmp_project / "docs")
        with patch.object(ex, "ROOT", tmp_project):
            result = executor._load_guardrails()
        assert "Rules" in result
        assert "Architecture" not in result

    def test_empty_project(self, tmp_path):
        with patch.object(ex, "ROOT", tmp_path):
            # executor가 필요 없는 static-like 동작이므로 임시 인스턴스
            phases_dir = tmp_path / "phases" / "dummy"
            phases_dir.mkdir(parents=True)
            idx = {"project": "T", "phase": "t", "steps": []}
            (phases_dir / "index.json").write_text(json.dumps(idx))
            inst = ex.StepExecutor.__new__(ex.StepExecutor)
            result = inst._load_guardrails()
        assert result == ""


# ---------------------------------------------------------------------------
# _build_step_context
# ---------------------------------------------------------------------------

class TestBuildStepContext:
    def test_includes_completed_with_summary(self, phase_dir):
        index = json.loads((phase_dir / "index.json").read_text())
        result = ex.StepExecutor._build_step_context(index)
        assert "Step 0 (setup): 프로젝트 초기화 완료" in result
        assert "Step 1 (core): 핵심 로직 구현" in result

    def test_excludes_pending(self, phase_dir):
        index = json.loads((phase_dir / "index.json").read_text())
        result = ex.StepExecutor._build_step_context(index)
        assert "ui" not in result

    def test_excludes_completed_without_summary(self, phase_dir):
        index = json.loads((phase_dir / "index.json").read_text())
        del index["steps"][0]["summary"]
        result = ex.StepExecutor._build_step_context(index)
        assert "setup" not in result
        assert "core" in result

    def test_empty_when_no_completed(self):
        index = {"steps": [{"step": 0, "name": "a", "status": "pending"}]}
        result = ex.StepExecutor._build_step_context(index)
        assert result == ""

    def test_has_header(self, phase_dir):
        index = json.loads((phase_dir / "index.json").read_text())
        result = ex.StepExecutor._build_step_context(index)
        assert result.startswith("## 이전 Step 산출물")


# ---------------------------------------------------------------------------
# _build_preamble
# ---------------------------------------------------------------------------

class TestBuildPreamble:
    def test_includes_project_name(self, executor):
        result = executor._build_preamble("", "")
        assert "TestProject" in result

    def test_includes_guardrails(self, executor):
        result = executor._build_preamble("GUARD_CONTENT", "")
        assert "GUARD_CONTENT" in result

    def test_includes_step_context(self, executor):
        ctx = "## 이전 Step 산출물\n\n- Step 0: done"
        result = executor._build_preamble("", ctx)
        assert "이전 Step 산출물" in result

    def test_assigns_commits_to_harness(self, executor):
        result = executor._build_preamble("", "")
        assert "git commit" in result
        assert "하네스가" in result

    def test_includes_rules(self, executor):
        result = executor._build_preamble("", "")
        assert "작업 규칙" in result
        assert "AC" in result

    def test_no_retry_section_by_default(self, executor):
        result = executor._build_preamble("", "")
        assert "이전 시도 실패" not in result

    def test_retry_section_with_prev_error(self, executor):
        result = executor._build_preamble("", "", prev_error="타입 에러 발생")
        assert "이전 시도 실패" in result
        assert "타입 에러 발생" in result

    def test_includes_max_retries(self, executor):
        result = executor._build_preamble("", "")
        assert str(ex.StepExecutor.MAX_RETRIES) in result

    def test_includes_index_path(self, executor):
        result = executor._build_preamble("", "")
        assert "phases/0-mvp/index.json" in result


# ---------------------------------------------------------------------------
# _update_top_index
# ---------------------------------------------------------------------------

class TestUpdateTopIndex:
    def test_completed(self, executor, top_index):
        executor._top_index_file = top_index
        executor._update_top_index("completed")
        data = json.loads(top_index.read_text())
        mvp = next(p for p in data["phases"] if p["dir"] == "0-mvp")
        assert mvp["status"] == "completed"
        assert "completed_at" in mvp

    def test_error(self, executor, top_index):
        executor._top_index_file = top_index
        executor._update_top_index("error")
        data = json.loads(top_index.read_text())
        mvp = next(p for p in data["phases"] if p["dir"] == "0-mvp")
        assert mvp["status"] == "error"
        assert "failed_at" in mvp

    def test_blocked(self, executor, top_index):
        executor._top_index_file = top_index
        executor._update_top_index("blocked")
        data = json.loads(top_index.read_text())
        mvp = next(p for p in data["phases"] if p["dir"] == "0-mvp")
        assert mvp["status"] == "blocked"
        assert "blocked_at" in mvp

    def test_other_phases_unchanged(self, executor, top_index):
        executor._top_index_file = top_index
        executor._update_top_index("completed")
        data = json.loads(top_index.read_text())
        polish = next(p for p in data["phases"] if p["dir"] == "1-polish")
        assert polish["status"] == "pending"

    def test_nonexistent_dir_is_noop(self, executor, top_index):
        executor._top_index_file = top_index
        executor._phase_dir_name = "no-such-dir"
        original = json.loads(top_index.read_text())
        executor._update_top_index("completed")
        after = json.loads(top_index.read_text())
        for p_before, p_after in zip(original["phases"], after["phases"]):
            assert p_before["status"] == p_after["status"]

    def test_no_top_index_file(self, executor, tmp_path):
        executor._top_index_file = tmp_path / "nonexistent.json"
        executor._update_top_index("completed")  # should not raise


# ---------------------------------------------------------------------------
# _checkout_branch (mocked)
# ---------------------------------------------------------------------------

class TestCheckoutBranch:
    def _mock_git(self, executor, responses):
        call_idx = {"i": 0}
        def fake_git(*args):
            idx = call_idx["i"]
            call_idx["i"] += 1
            if idx < len(responses):
                return responses[idx]
            return MagicMock(returncode=0, stdout="", stderr="")
        executor._run_git = fake_git

    def test_already_on_branch(self, executor):
        self._mock_git(executor, [
            MagicMock(returncode=0, stdout="feat-mvp\n", stderr=""),
        ])
        executor._checkout_branch()  # should return without checkout

    def test_branch_exists_checkout(self, executor):
        self._mock_git(executor, [
            MagicMock(returncode=0, stdout="main\n", stderr=""),
            MagicMock(returncode=0, stdout="", stderr=""),
            MagicMock(returncode=0, stdout="", stderr=""),
        ])
        executor._checkout_branch()

    def test_branch_not_exists_create(self, executor):
        self._mock_git(executor, [
            MagicMock(returncode=0, stdout="main\n", stderr=""),
            MagicMock(returncode=1, stdout="", stderr="not found"),
            MagicMock(returncode=0, stdout="", stderr=""),
        ])
        executor._checkout_branch()

    def test_checkout_fails_exits(self, executor):
        self._mock_git(executor, [
            MagicMock(returncode=0, stdout="main\n", stderr=""),
            MagicMock(returncode=1, stdout="", stderr=""),
            MagicMock(returncode=1, stdout="", stderr="dirty tree"),
        ])
        with pytest.raises(SystemExit) as exc_info:
            executor._checkout_branch()
        assert exc_info.value.code == 1

    def test_no_git_exits(self, executor):
        self._mock_git(executor, [
            MagicMock(returncode=1, stdout="", stderr="not a git repo"),
        ])
        with pytest.raises(SystemExit) as exc_info:
            executor._checkout_branch()
        assert exc_info.value.code == 1


# ---------------------------------------------------------------------------
# _commit_step (mocked)
# ---------------------------------------------------------------------------

class TestCommitStep:
    def test_two_phase_commit(self, executor):
        calls = []
        def fake_git(*args):
            calls.append(args)
            if args[:2] == ("diff", "--cached"):
                return MagicMock(returncode=1)
            return MagicMock(returncode=0, stdout="", stderr="")
        executor._run_git = fake_git

        executor._commit_step(2, "ui")

        commit_calls = [c for c in calls if c[0] == "commit"]
        assert len(commit_calls) == 2
        assert "feat(mvp):" in commit_calls[0][2]
        assert "chore(mvp):" in commit_calls[1][2]

    def test_no_code_changes_skips_feat_commit(self, executor):
        call_count = {"diff": 0}
        calls = []
        def fake_git(*args):
            calls.append(args)
            if args[:2] == ("diff", "--cached"):
                call_count["diff"] += 1
                if call_count["diff"] == 1:
                    return MagicMock(returncode=0)
                return MagicMock(returncode=1)
            return MagicMock(returncode=0, stdout="", stderr="")
        executor._run_git = fake_git

        executor._commit_step(2, "ui")

        commit_msgs = [c[2] for c in calls if c[0] == "commit"]
        assert len(commit_msgs) == 1
        assert "chore" in commit_msgs[0]


# ---------------------------------------------------------------------------
# _invoke_codex (mocked)
# ---------------------------------------------------------------------------

class TestInvokeCodex:
    @staticmethod
    def successful_stream():
        return "\n".join(json.dumps(event) for event in [
            {"type": "thread.started", "thread_id": "thread-test"},
            {"type": "item.completed", "item": {"type": "agent_message", "text": "작업 완료"}},
            {"type": "turn.completed", "usage": {"input_tokens": 120, "output_tokens": 30}},
        ])

    def test_runs_codex_with_stdin_and_workspace_sandbox(self, executor):
        result = MagicMock(returncode=0, stdout=self.successful_stream(), stderr="")
        with patch("subprocess.run", return_value=result) as run:
            executor._invoke_codex({"step": 2, "name": "ui"}, "PREAMBLE\n")
        command = run.call_args.args[0]
        assert command[0] == "codex"
        assert "exec" in command and "--json" in command
        assert command[command.index("--sandbox") + 1] == "workspace-write"
        assert command[command.index("--ask-for-approval") + 1] == "never"
        assert not any(arg.startswith("--dangerously-") for arg in command)
        assert command[-1] == "-"
        assert "PREAMBLE" in run.call_args.kwargs["input"]
        assert "UI를 구현하세요" in run.call_args.kwargs["input"]
        assert run.call_args.kwargs["cwd"] == executor._root
        assert run.call_args.kwargs["timeout"] == 1800

    def test_saves_events_message_and_token_usage(self, executor):
        result = MagicMock(returncode=0, stdout=self.successful_stream(), stderr="")
        with patch("subprocess.run", return_value=result):
            executor._invoke_codex({"step": 2, "name": "ui"}, "preamble")
        data = json.loads((executor._phase_dir / "step2-output.json").read_text())
        assert data["step"] == 2 and data["exitCode"] == 0
        assert data["turnCompleted"] is True
        assert data["message"] == "작업 완료"
        assert data["usage"]["input_tokens"] == 120
        assert len(data["events"]) == 3

    def test_failed_turn_is_reported_even_with_zero_exit(self, executor):
        stream = json.dumps({"type": "turn.failed", "error": {"message": "rate limit"}})
        with patch("subprocess.run", return_value=MagicMock(returncode=0, stdout=stream, stderr="")):
            data = executor._invoke_codex({"step": 2, "name": "ui"}, "")
        assert data["turnCompleted"] is False
        assert "rate limit" in data["error"]

    @pytest.mark.parametrize("stream", ["not json", "[]", '{"type":"thread.started"}'])
    def test_incomplete_output_is_not_success(self, executor, stream):
        with patch("subprocess.run", return_value=MagicMock(returncode=0, stdout=stream, stderr="")):
            data = executor._invoke_codex({"step": 2, "name": "ui"}, "")
        assert data["turnCompleted"] is False
        assert data["error"]

    def test_timeout_is_saved_for_retry(self, executor):
        failure = subprocess.TimeoutExpired("codex", 1800, output=b'{"type":"turn.started"}', stderr=b"slow")
        with patch("subprocess.run", side_effect=failure):
            data = executor._invoke_codex({"step": 2, "name": "ui"}, "")
        assert data["exitCode"] == 124
        assert data["timedOut"] is True
        assert "1800" in data["error"]
        assert (executor._phase_dir / "step2-output.json").exists()

    def test_nonexistent_step_file_exits(self, executor):
        with pytest.raises(SystemExit) as error:
            executor._invoke_codex({"step": 99, "name": "missing"}, "")
        assert error.value.code == 1

    @pytest.mark.parametrize("exit_code", [0, 1])
    def test_failed_run_cannot_accept_agent_completed_status(self, executor, exit_code):
        def invoke(step, preamble):
            index = executor._read_json(executor._index_file)
            index["steps"][2].update(status="completed", summary="claimed complete")
            executor._write_json(executor._index_file, index)
            return {"exitCode": exit_code, "turnCompleted": False, "error": "incomplete turn", "stderr": ""}
        with patch.object(executor, "_invoke_codex", side_effect=invoke), \
             patch.object(executor, "MAX_RETRIES", 1), \
             patch.object(executor, "_commit_step"), \
             pytest.raises(SystemExit) as error:
            executor._execute_single_step({"step": 2, "name": "ui"}, "")
        assert error.value.code == 1
        assert executor._read_json(executor._index_file)["steps"][2]["status"] == "error"

    def test_missing_codex_cli_exits_with_install_guidance(self, executor, capsys):
        with patch("shutil.which", return_value=None) as which, pytest.raises(SystemExit):
            executor._check_codex_cli()
        which.assert_called_once_with("codex")
        assert "Codex" in capsys.readouterr().out

    def test_real_subprocess_reads_prompt_and_records_step(self, executor, tmp_project, monkeypatch):
        binary_dir = tmp_project / "bin"
        binary_dir.mkdir()
        binary = binary_dir / "codex"
        binary.write_text(f"#!{sys.executable}\n" + textwrap.dedent('''
            import json
            import sys
            from pathlib import Path
            prompt = sys.stdin.read()
            assert "PROJECT RULES" in prompt
            assert "UI를 구현하세요" in prompt
            assert "--json" in sys.argv
            path = Path("phases/0-mvp/index.json")
            index = json.loads(path.read_text())
            index["steps"][2].update(status="completed", summary="UI implemented")
            path.write_text(json.dumps(index))
            print(json.dumps({"type":"item.completed","item":{"type":"agent_message","text":"done"}}))
            print(json.dumps({"type":"turn.completed","usage":{"output_tokens":12}}))
        '''))
        binary.chmod(0o755)
        monkeypatch.setenv("PATH", str(binary_dir) + os.pathsep + os.environ["PATH"])
        with patch.object(executor, "_commit_step") as commit:
            assert executor._execute_single_step({"step": 2, "name": "ui"}, "PROJECT RULES")
        commit.assert_called_once_with(2, "ui")
        output = json.loads((executor._phase_dir / "step2-output.json").read_text())
        assert output["turnCompleted"] is True
        assert output["usage"]["output_tokens"] == 12


# ---------------------------------------------------------------------------
# progress_indicator (= 이전 Spinner)
# ---------------------------------------------------------------------------

class TestProgressIndicator:
    def test_context_manager(self):
        import time
        with ex.progress_indicator("test") as pi:
            time.sleep(0.15)
        assert pi.elapsed >= 0.1

    def test_elapsed_increases(self):
        import time
        with ex.progress_indicator("test") as pi:
            time.sleep(0.2)
        assert pi.elapsed > 0


# ---------------------------------------------------------------------------
# main() CLI 파싱 (mocked)
# ---------------------------------------------------------------------------

class TestMainCli:
    def test_no_args_exits(self):
        with patch("sys.argv", ["execute.py"]):
            with pytest.raises(SystemExit) as exc_info:
                ex.main()
            assert exc_info.value.code == 2  # argparse exits with 2

    def test_invalid_phase_dir_exits(self):
        with patch("sys.argv", ["execute.py", "nonexistent"]):
            with patch.object(ex, "ROOT", Path("/tmp/fake_nonexistent")):
                with pytest.raises(SystemExit) as exc_info:
                    ex.main()
                assert exc_info.value.code == 1

    def test_missing_index_exits(self, tmp_project):
        (tmp_project / "phases" / "empty").mkdir()
        with patch("sys.argv", ["execute.py", "empty"]):
            with patch.object(ex, "ROOT", tmp_project):
                with pytest.raises(SystemExit) as exc_info:
                    ex.main()
                assert exc_info.value.code == 1


# ---------------------------------------------------------------------------
# _check_blockers (= 이전 main() error/blocked 체크)
# ---------------------------------------------------------------------------

class TestCheckBlockers:
    def _make_executor_with_steps(self, tmp_project, steps):
        d = tmp_project / "phases" / "test-phase"
        d.mkdir(exist_ok=True)
        index = {"project": "T", "phase": "test", "steps": steps}
        (d / "index.json").write_text(json.dumps(index))

        with patch.object(ex, "ROOT", tmp_project):
            inst = ex.StepExecutor.__new__(ex.StepExecutor)
        inst._root = str(tmp_project)
        inst._phases_dir = tmp_project / "phases"
        inst._phase_dir = d
        inst._phase_dir_name = "test-phase"
        inst._index_file = d / "index.json"
        inst._top_index_file = tmp_project / "phases" / "index.json"
        inst._phase_name = "test"
        inst._total = len(steps)
        return inst

    def test_error_step_exits_1(self, tmp_project):
        steps = [
            {"step": 0, "name": "ok", "status": "completed"},
            {"step": 1, "name": "bad", "status": "error", "error_message": "fail"},
        ]
        inst = self._make_executor_with_steps(tmp_project, steps)
        with pytest.raises(SystemExit) as exc_info:
            inst._check_blockers()
        assert exc_info.value.code == 1

    def test_blocked_step_exits_2(self, tmp_project):
        steps = [
            {"step": 0, "name": "ok", "status": "completed"},
            {"step": 1, "name": "stuck", "status": "blocked", "blocked_reason": "API key"},
        ]
        inst = self._make_executor_with_steps(tmp_project, steps)
        with pytest.raises(SystemExit) as exc_info:
            inst._check_blockers()
        assert exc_info.value.code == 2


class TestEnvironmentPreflight:
    def results(self, executor, *, child_items=None):
        command = ("pwd && git status --short && node --version && codex --version && "
                   "npm ping --registry=https://registry.npmjs.org --fetch-retries=0 --fetch-timeout=15000")
        if child_items is None:
            child_items = [{"type": "item.completed", "item": {
                "type": "command_execution", "command": f"/bin/zsh -lc '{command}'",
                "exit_code": 0, "status": "completed",
                "aggregated_output": executor._root + "\nv26.13.0\ncodex-cli 0.167.0\n",
            }}]
        events = child_items + [{"type": "turn.completed"}]
        return [
            subprocess.CompletedProcess([], 0, "v26.13.0\n", ""),
            subprocess.CompletedProcess([], 0, "codex-cli 0.167.0\n", ""),
            subprocess.CompletedProcess([], 0, executor._root + "\n", ""),
            subprocess.CompletedProcess([], 0, '{"overallStatus":"ok"}', ""),
            subprocess.CompletedProcess([], 0, "\n".join(map(json.dumps, events)), ""),
        ]

    def test_success_requires_native_sandbox_and_actual_child_command(self, executor):
        with patch.object(ex.subprocess, "run", side_effect=self.results(executor)) as run:
            executor._check_execution_environment()
        commands = [call.args[0] for call in run.call_args_list]
        assert commands[2] == ["codex", "sandbox", "--", "/bin/pwd"]
        assert commands[3] == ["codex", "doctor", "--network-only", "--json"]
        child = commands[4]
        assert "features.hooks=true" in child
        assert "sandbox_workspace_write.network_access=true" in child
        assert child[child.index("--sandbox") + 1] == "workspace-write"
        assert child[child.index("--ask-for-approval") + 1] == "never"
        assert not any("danger" in part or "bypass" in part for part in child)
        assert executor._environment_verified

    def test_sandbox_failure_stops_before_model_without_state_changes(self, executor, capsys):
        results = self.results(executor)[:3]
        results[2] = subprocess.CompletedProcess([], 71, "", "sandbox-exec: sandbox_apply: Operation not permitted")
        before = executor._index_file.read_bytes()
        with patch.object(ex.subprocess, "run", side_effect=results) as run:
            with pytest.raises(SystemExit) as error:
                executor._check_execution_environment()
        assert error.value.code == 2
        assert run.call_count == 3
        assert executor._index_file.read_bytes() == before
        assert "sandbox_apply" in capsys.readouterr().out
        assert not getattr(executor, "_environment_verified", False)

    def test_text_success_without_command_evidence_is_rejected(self, executor):
        items = [{"type": "item.completed", "item": {
            "type": "agent_message", "text": "COMMAND_EXECUTION_OK"}}]
        with patch.object(ex.subprocess, "run", side_effect=self.results(executor, child_items=items)):
            with pytest.raises(SystemExit):
                executor._check_execution_environment()

    def test_child_version_success_without_npm_network_probe_is_rejected(self, executor):
        items = [{"type": "item.completed", "item": {
            "type": "command_execution", "command": "pwd && git status --short && node --version && codex --version",
            "exit_code": 0, "aggregated_output": executor._root + "\nv26.13.0\ncodex-cli 0.167.0\n"}}]
        with patch.object(ex.subprocess, "run", side_effect=self.results(executor, child_items=items)):
            with pytest.raises(SystemExit):
                executor._check_execution_environment()

    def test_child_sandbox_failure_is_rejected_even_with_completed_turn(self, executor):
        items = [{"type": "item.completed", "item": {
            "type": "command_execution", "command": "pwd && git status --short && node --version && codex --version",
            "exit_code": 71, "aggregated_output": "sandbox_apply: Operation not permitted"}}]
        with patch.object(ex.subprocess, "run", side_effect=self.results(executor, child_items=items)):
            with pytest.raises(SystemExit):
                executor._check_execution_environment()

    def test_network_error_stops_before_child(self, executor):
        results = self.results(executor)[:4]
        results[3] = subprocess.CompletedProcess([], 0, '{"overallStatus":"error"}', "")
        with patch.object(ex.subprocess, "run", side_effect=results) as run:
            with pytest.raises(SystemExit):
                executor._check_execution_environment()
        assert run.call_count == 4

    def test_old_terminal_versions_show_actual_versions_and_paths_before_stopping(self, executor, capsys):
        results = [
            subprocess.CompletedProcess([], 0, "v24.14.1\n", ""),
            subprocess.CompletedProcess([], 0, "codex-cli 0.159.0\n", ""),
        ]
        with patch.object(ex.subprocess, "run", side_effect=results) as run, \
             patch.object(ex.shutil, "which", side_effect=["/old/bin/node", "/old/bin/codex"]):
            with pytest.raises(SystemExit):
                executor._check_execution_environment()
        assert run.call_count == 2
        output = capsys.readouterr().out
        for actual in ("v24.14.1", "codex-cli 0.159.0", "/old/bin/node", "/old/bin/codex", "nvm use 26.13.0"):
            assert actual in output

    def test_timeout_does_not_reset_state(self, executor):
        before = executor._index_file.read_bytes()
        with patch.object(ex.subprocess, "run", side_effect=subprocess.TimeoutExpired("codex", 30)):
            with pytest.raises(SystemExit):
                executor._check_execution_environment()
        assert executor._index_file.read_bytes() == before

    def test_empty_native_pwd_is_not_success(self, executor, monkeypatch):
        monkeypatch.chdir(executor._root)
        results = self.results(executor)[:3]
        results[2] = subprocess.CompletedProcess([], 0, "", "")
        with patch.object(ex.subprocess, "run", side_effect=results):
            with pytest.raises(SystemExit):
                executor._check_execution_environment()

    def test_failed_preflight_prevents_recovery_git_and_step_invocation(self, executor):
        before = executor._index_file.read_bytes()
        with patch.object(executor, "_check_codex_cli"), \
             patch.object(executor, "_check_execution_environment", side_effect=SystemExit(2)), \
             patch.object(executor, "_recover_environment_failure") as recover, \
             patch.object(executor, "_run_git") as git, \
             patch.object(executor, "_invoke_codex") as invoke:
            with pytest.raises(SystemExit):
                executor.run(recover_environment=True)
        recover.assert_not_called()
        git.assert_not_called()
        invoke.assert_not_called()
        assert executor._index_file.read_bytes() == before


class TestEnvironmentRecovery:
    def setup_blocked(self, executor, top_index):
        executor._phase_dir_name = "0-offline-mvp"
        executor._top_index_file = top_index
        data = json.loads(executor._index_file.read_text())
        data["steps"][0].update(status="blocked", blocked_reason="sandbox_apply: Operation not permitted")
        executor._write_json(executor._index_file, data)
        top = json.loads(top_index.read_text())
        top["phases"][0].update(dir="0-offline-mvp", status="blocked")
        executor._write_json(top_index, top)
        return data

    def test_recovery_requires_verified_environment(self, executor, top_index):
        self.setup_blocked(executor, top_index)
        before = executor._index_file.read_bytes()
        with pytest.raises(SystemExit):
            executor._recover_environment_failure()
        assert executor._index_file.read_bytes() == before

    @pytest.mark.parametrize("reason", ["sandbox_apply: Operation not permitted", "getaddrinfo ENOTFOUND registry.npmjs.org"])
    def test_recovery_resets_only_known_environment_failure_then_validates(self, executor, top_index, reason):
        data = self.setup_blocked(executor, top_index)
        data["steps"][0]["blocked_reason"] = reason
        executor._write_json(executor._index_file, data)
        executor._environment_verified = True
        def validate(command, **kwargs):
            current = json.loads(executor._index_file.read_text())
            assert current["steps"][0]["status"] == "pending"
            assert "blocked_reason" not in current["steps"][0]
            assert current["steps"][1:] == data["steps"][1:]
            assert command[-2:] == [str(Path(executor._root) / "scripts/validate_phase.py"), "0-offline-mvp"]
            return subprocess.CompletedProcess(command, 0, "ok", "")
        with patch.object(ex.subprocess, "run", side_effect=validate):
            executor._recover_environment_failure()
        top = json.loads(top_index.read_text())
        assert top["phases"][0]["status"] == "pending"
        assert top["phases"][1] == {"dir": "1-polish", "status": "pending"}

    def test_validation_failure_restores_exact_original_indexes(self, executor, top_index):
        self.setup_blocked(executor, top_index)
        executor._environment_verified = True
        before = [p.read_bytes() for p in (executor._index_file, top_index)]
        with patch.object(ex.subprocess, "run", return_value=subprocess.CompletedProcess([], 1, "invalid", "")):
            with pytest.raises(SystemExit):
                executor._recover_environment_failure()
        assert [p.read_bytes() for p in (executor._index_file, top_index)] == before

    def test_unrelated_blocker_cannot_be_automatically_reset(self, executor, top_index):
        data = self.setup_blocked(executor, top_index)
        data["steps"][0]["blocked_reason"] = "API key required"
        executor._write_json(executor._index_file, data)
        executor._environment_verified = True
        before = executor._index_file.read_bytes()
        with pytest.raises(SystemExit):
            executor._recover_environment_failure()
        assert executor._index_file.read_bytes() == before

    def test_second_executor_cannot_start_while_lock_is_held(self, executor):
        with executor._execution_lock():
            with pytest.raises(SystemExit):
                with executor._execution_lock():
                    pytest.fail("duplicate execution entered")


@pytest.fixture
def map_blocked_executor(executor, top_index):
    executor._phase_dir_name = "0-offline-mvp"
    data = json.loads(executor._index_file.read_text())
    data["steps"] = [
        {"step": number, "name": f"step-{number}", "status": "completed", "summary": "preserved"}
        for number in range(6)
    ] + [
        {"step": 6, "name": "ward-map", "status": "blocked",
         "blocked_reason": "Chromium bootstrap_check_in MachPortRendezvousServer Permission denied (1100), SIGTRAP",
         "blocked_at": "2026-11-08T21:32:33+0900"},
        {"step": 7, "name": "price-chart", "status": "pending"},
    ]
    executor._write_json(executor._index_file, data)
    top = json.loads(top_index.read_text())
    top["phases"][0].update(dir="0-offline-mvp", status="blocked")
    executor._write_json(top_index, top)
    return executor


class TestMapBrowserPreflight:
    def child_results(self, executor, *, browser_command=True, browser_output=True, exit_code=0):
        command = ("pwd && git status --short && node --version && codex --version && "
                   "npm ping --registry=https://registry.npmjs.org --fetch-retries=0 --fetch-timeout=15000")
        if browser_command:
            command += " && node scripts/check-browser.mjs"
        output = executor._root + "\nv26.13.0\ncodex-cli 0.167.0\n"
        if browser_output:
            output += "HARNESS_BROWSER_OK test-chromium\n"
        items = [{"type": "item.completed", "item": {
            "type": "command_execution", "command": command,
            "exit_code": exit_code, "aggregated_output": output,
        }}]
        return TestEnvironmentPreflight().results(executor, child_items=items)

    def test_browser_is_verified_inside_the_same_child_sandbox(self, map_blocked_executor):
        executor = map_blocked_executor
        with patch.object(ex.subprocess, "run", side_effect=self.child_results(executor)) as run:
            executor._check_execution_environment()
        assert "node scripts/check-browser.mjs" in run.call_args.kwargs["input"]
        assert executor._environment_verified
        assert executor._browser_verified

    @pytest.mark.parametrize("browser_command,browser_output", [(False, True), (True, False)])
    def test_success_text_alone_cannot_verify_browser(self, map_blocked_executor, browser_command, browser_output):
        executor = map_blocked_executor
        before = executor._index_file.read_bytes()
        results = self.child_results(executor, browser_command=browser_command, browser_output=browser_output)
        with patch.object(ex.subprocess, "run", side_effect=results):
            with pytest.raises(SystemExit):
                executor._check_execution_environment()
        assert executor._index_file.read_bytes() == before
        assert not getattr(executor, "_browser_verified", False)

    def test_failed_browser_command_cannot_verify_environment(self, map_blocked_executor):
        executor = map_blocked_executor
        with patch.object(ex.subprocess, "run", side_effect=self.child_results(executor, exit_code=1)):
            with pytest.raises(SystemExit):
                executor._check_execution_environment()
        assert not executor._environment_verified
        assert not getattr(executor, "_browser_verified", False)

    def test_reports_mach_permission_denial_without_resetting_state(self, map_blocked_executor, capsys):
        executor = map_blocked_executor
        results = self.child_results(executor, browser_output=False, exit_code=1)
        events = [json.loads(line) for line in results[-1].stdout.splitlines()]
        events[0]["item"]["aggregated_output"] += "bootstrap_check_in MachPortRendezvousServer Permission denied (1100)"
        results[-1].stdout = "\n".join(map(json.dumps, events))
        before = executor._index_file.read_bytes()
        with patch.object(ex.subprocess, "run", side_effect=results):
            with pytest.raises(SystemExit):
                executor._check_execution_environment()
        assert "Mach IPC" in capsys.readouterr().out
        assert executor._index_file.read_bytes() == before


class TestMapBrowserRecovery:
    def test_resets_only_map_blocker_after_child_browser_success(self, map_blocked_executor):
        executor = map_blocked_executor
        executor._environment_verified = True
        executor._browser_verified = True
        before = json.loads(executor._index_file.read_text())
        with patch.object(ex.subprocess, "run", return_value=subprocess.CompletedProcess([], 0, "ok", "")):
            executor._recover_environment_failure()
        after = json.loads(executor._index_file.read_text())
        assert after["steps"][:6] == before["steps"][:6]
        assert after["steps"][7:] == before["steps"][7:]
        assert after["steps"][6]["status"] == "pending"
        assert "blocked_reason" not in after["steps"][6]
        assert "blocked_at" not in after["steps"][6]
        assert json.loads(executor._top_index_file.read_text())["phases"][0]["status"] == "pending"

    def test_normal_terminal_browser_success_is_insufficient(self, map_blocked_executor):
        executor = map_blocked_executor
        executor._environment_verified = True
        before = executor._index_file.read_bytes()
        with pytest.raises(SystemExit):
            executor._recover_environment_failure()
        assert executor._index_file.read_bytes() == before

    @pytest.mark.parametrize("reason", ["MLIT API key required", "Chromium page rendering assertion failed"])
    def test_does_not_clear_other_map_failures(self, map_blocked_executor, reason):
        executor = map_blocked_executor
        executor._environment_verified = executor._browser_verified = True
        data = json.loads(executor._index_file.read_text())
        data["steps"][6]["blocked_reason"] = reason
        executor._write_json(executor._index_file, data)
        before = executor._index_file.read_bytes()
        with pytest.raises(SystemExit):
            executor._recover_environment_failure()
        assert executor._index_file.read_bytes() == before

    def test_validation_failure_restores_both_indexes(self, map_blocked_executor):
        executor = map_blocked_executor
        executor._environment_verified = executor._browser_verified = True
        paths = (executor._index_file, executor._top_index_file)
        before = [path.read_bytes() for path in paths]
        with patch.object(ex.subprocess, "run", return_value=subprocess.CompletedProcess([], 1, "invalid", "")):
            with pytest.raises(SystemExit):
                executor._recover_environment_failure()
        assert [path.read_bytes() for path in paths] == before
