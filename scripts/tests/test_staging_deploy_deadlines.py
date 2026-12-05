import os
import re
import subprocess
import textwrap
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]


def staging_step(name: str) -> str:
    workflow = (ROOT / ".github/workflows/production-release.yml").read_text()
    return workflow.split(f"      - name: {name}\n", 1)[1].split("\n      - ", 1)[0]


def test_staging_provider_steps_fit_the_separate_retry_budgets() -> None:
    pull = staging_step("Pull env (staging preview)")
    build = staging_step("Build (preview target for staging verification)")
    deploy = staging_step("Deploy (staging preview, prebuilt)")

    assert "timeout-minutes: 3\n" in pull
    assert "timeout-minutes: 10\n" in build
    assert "timeout-minutes: 8\n" in deploy
    assert "VERCEL_DEPLOY_ARCHIVE_TIMEOUT_SECONDS: '180'" in deploy
    assert "VERCEL_ENABLE_PLAIN_PREBUILT_FALLBACK: 'false'" in deploy
    assert "VERCEL_ENABLE_SOURCE_FALLBACK: 'false'" in deploy
    assert "VERCEL_DEPLOY_SETTLE_SECONDS: '0'" in deploy


@pytest.mark.parametrize(
    ("results", "exit_code", "calls", "sleeps"),
    [
        ("124\n0\n", 0, 2, 1),
        ("75\n0\n", 75, 1, 0),
        ("1\n1\n0\n", 1, 2, 1),
    ],
    ids=["timeout-then-success", "terminal-provider-block", "retry-exhausted"],
)
def test_staging_deploy_function_retries_only_once(
    tmp_path: Path, results: str, exit_code: int, calls: int, sleeps: int
) -> None:
    step = staging_step("Deploy (staging preview, prebuilt)")
    script = textwrap.dedent(
        step.split("run: |\n", 1)[1].split("\n          export -f staging_deploy", 1)[0]
    )
    required = script.split("required_runtime_env=(\n", 1)[1].split(")", 1)[0]
    env = {
        "PATH": os.environ["PATH"],
        "VERCEL_GIT_COMMIT_SHA": "a" * 40,
        **{key: "fixture" for key in re.findall(r"\b[A-Z][A-Z0-9_]+\b", required)},
    }
    helper = tmp_path / ".github/scripts/vercel-prebuilt-deploy.sh"
    helper.parent.mkdir(parents=True)
    helper.write_text(
        'printf "%s\\n" "$VERCEL_GIT_COMMIT_SHA" >> attempts\n'
        'exit "$(sed -n "$(wc -l < attempts | tr -d " ")p" results)"\n'
    )
    (tmp_path / "results").write_text(results)
    result = subprocess.run(
        [
            "bash",
            "-c",
            script
            + '\npnpm() { :; }\nsleep() { printf "%s\\n" "$1" >> sleeps; }\n'
            + "staging_deploy\n",
        ],
        cwd=tmp_path,
        env=env,
        capture_output=True,
        text=True,
        timeout=5,
        check=False,
    )

    assert result.returncode == exit_code, result.stdout + result.stderr
    assert (tmp_path / "attempts").read_text().splitlines() == ["a" * 40] * calls
    pauses = tmp_path / "sleeps"
    assert (pauses.read_text().splitlines() if pauses.exists() else []) == ["10"] * sleeps
