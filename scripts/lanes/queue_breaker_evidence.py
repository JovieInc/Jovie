"""Read the leaf failure signal used by the queue breaker."""

import json
import re

AGGREGATORS = ("ci-fast", "PR Ready", "Product Lane Receipt")
STRUCTURAL_FAILURE_STEP = "Run structural ci-fast lane"
# Mirrors the test token of failureSignature() in scripts/lib/main-red-eject.mjs (`FAIL <project> <file>.test.<ext>`).
# A Python port of that one regex rather than a node subprocess: the breaker only needs the top failing test.
TEST_FAIL = re.compile(r"\bFAIL\s+\S+\s+([\w@./()\[\]-]+\.test\.\w+)")
ANSI = re.compile(r"\x1b\[[0-9;]*m")


def _gh(run, *args):
    done = run(list(args), capture_output=True, text=True, timeout=60)
    if done.returncode != 0:
        raise RuntimeError((done.stderr or done.stdout or f"exit {done.returncode}").strip()[-200:])
    return done.stdout


def failing_check(run, repo: str, run_id: int) -> dict:
    """The first leaf job and step that failed (aggregators skipped) and its first error line."""
    jobs = json.loads(_gh(run, "api", f"repos/{repo}/actions/runs/{run_id}/jobs?per_page=100")).get("jobs") or []
    leaf = [job for job in jobs if job.get("conclusion") == "failure" and job.get("name") not in AGGREGATORS]
    job = (leaf or [job for job in jobs if job.get("conclusion") == "failure"] or [{}])[0]
    step = next((s.get("name") for s in job.get("steps") or [] if s.get("conclusion") == "failure"), None)
    line = test = None
    if job.get("id"):
        try:
            for text in _gh(run, "api", f"repos/{repo}/actions/jobs/{job['id']}/logs").splitlines():
                if line is None and "##[error]" in text:
                    line = text.split("##[error]", 1)[1].strip()[:240]
                if test is None and (hit := TEST_FAIL.search(ANSI.sub("", text))):
                    test = hit[1]
                if line and test:
                    break
        except RuntimeError:
            pass
    out = {"job": job.get("name"), "step": step, "line": line}
    if any(s.get("name") == STRUCTURAL_FAILURE_STEP and s.get("conclusion") == "failure"
           for failed in leaf for s in failed.get("steps") or []):
        out["structural"] = True
    if test:
        out["test"] = test
    return out


def same_signal(a: dict, b: dict) -> bool:
    """Two failing checks are the same signal: same top failing test, else same job and first error line."""
    if a.get("test") and b.get("test"):
        return a["test"] == b["test"]
    return bool(a.get("job") and a.get("line") and a.get("job") == b.get("job") and a.get("line") == b.get("line"))
