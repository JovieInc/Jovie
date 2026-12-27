"""Read the leaf failure signal used by the queue breaker."""

import json
import re

AGGREGATORS = ("ci-fast", "PR Ready", "Product Lane Receipt")
STRUCTURAL_FAILURE_STEP = "Run structural ci-fast lane"
# A merge group runs its summaries as PR Ready steps (JOV-18258). The coverage floors run first and are a leaf signal.
# Python port of expandFoldedSummaries() in scripts/lib/merge-group-folded-summaries.mjs.
FOLDED_LANES_JOB = "ci-fast (structural lanes)"
FOLDED_FAST_STEP = "Require every ci-fast lane group to pass"
# Merge-group jobs that may fail without holding a merge. Same list as ADVISORY_QUEUE_JOBS in
# .github/scripts/merge-group-proof.mjs; test_queue_breaker.py fails if the two drift.
ADVISORY_JOBS = re.compile(r"^Storybook Surface Matrix \(combined\)(?: \(.+\))?$")
# Mirrors the test token of failureSignature() in scripts/lib/main-red-eject.mjs (`FAIL <project> <file>.test.<ext>`).
# A Python port of that one regex rather than a node subprocess: the breaker only needs the top failing test.
TEST_FAIL = re.compile(r"\bFAIL\s+\S+\s+([\w@./()\[\]-]+\.test\.\w+)")
ANSI = re.compile(r"\x1b\[[0-9;]*m")


def _gh(run, *args):
    done = run(list(args), capture_output=True, text=True, timeout=60)
    if done.returncode != 0:
        raise RuntimeError((done.stderr or done.stdout or f"exit {done.returncode}").strip()[-200:])
    return done.stdout


def unfold_lanes(job: dict) -> dict:
    """PR Ready whose folded structural-lanes steps failed, named as that summary. Anything else is unchanged."""
    steps = job.get("steps") or []
    fast = next((i for i, step in enumerate(steps) if step.get("name") == FOLDED_FAST_STEP), 0)
    lanes = [step for step in steps[:fast] if step.get("name") not in ("Set up job", "Set up runner")]
    if job.get("name") != "PR Ready" or not any(step.get("conclusion") == "failure" for step in lanes):
        return job
    return {**job, "name": FOLDED_LANES_JOB, "steps": lanes}


def failing_check(run, repo: str, run_id: int) -> dict:
    """The first leaf job and step that failed (aggregators skipped, a required job before an advisory
    one) and its first error line. `advisory`: nothing but advisory jobs failed."""
    jobs = json.loads(_gh(run, "api", f"repos/{repo}/actions/runs/{run_id}/jobs?per_page=100")).get("jobs") or []
    jobs = [unfold_lanes(job) for job in jobs]
    leaf = [job for job in jobs if job.get("conclusion") == "failure" and job.get("name") not in AGGREGATORS]
    required = [job for job in leaf if not ADVISORY_JOBS.match(job.get("name") or "")]
    job = (required or leaf or [job for job in jobs if job.get("conclusion") == "failure"] or [{}])[0]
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
    if leaf and not required:
        out["advisory"] = True
    if test:
        out["test"] = test
    return out


def required_failures(fails: list[dict], check, limit: int) -> list[dict]:
    """The newest `limit` failures in which a required job failed. An advisory job alone turns the run red
    without blocking the merge, so it is no evidence against the PR (2026-12-27: one Storybook lane made
    every merge-group run red for an hour while the queue kept merging)."""
    kept: list[dict] = []
    for failure in sorted(fails, key=lambda row: row["at"], reverse=True):
        if not check(failure["id"]).get("advisory"):
            kept.append(failure)
        if len(kept) == limit:
            break
    return kept


def same_signal(a: dict, b: dict) -> bool:
    """Two failing checks are the same signal: same top failing test, else same job and first error line."""
    if a.get("test") and b.get("test"):
        return a["test"] == b["test"]
    return bool(a.get("job") and a.get("line") and a.get("job") == b.get("job") and a.get("line") == b.get("line"))
