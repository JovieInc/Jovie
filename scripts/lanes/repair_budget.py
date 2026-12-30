"""Per-head repair budget for the lanes (JOV-17473, JOV-INV-052).

One PR took 95 fix claims on a single head SHA (2026-12-17 doctrine audit). Local attempt budgets
are per host and refunds hand attempts back, so nothing bounded the claims a head collected across
hosts. The PR's durable `🤖 lane claim kind=fix` comments are the one count every host reads: at
REPAIR_CLAIMS_PER_HEAD a head is not claimed again. It escalates once to its owner with its failure
class (a surface comment, the exhausted label and an escalated attempt record). Only a new head
opens a new budget.

api-budget: github-user-core 50/hr - one paginated read per candidate claim, plus one comment per escalated head
"""
from __future__ import annotations

import json
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import claim_order

HERE = Path(__file__).resolve().parent
REPAIR_CLAIMS_PER_HEAD = 3
REPAIR_BUDGET_SPENT = "repair-budget-spent"
REPO = "JovieInc/Jovie"
CLAIM_PREFIX = claim_order.CLAIM_PREFIX


def _code(result) -> int:
    return result.get("code", 1) if isinstance(result, dict) else getattr(result, "returncode", 1)


def _stdout(result) -> str:
    return (result.get("stdout") if isinstance(result, dict) else getattr(result, "stdout", "")) or ""


def budgeted(sh):
    """`gh` arguments through the shared budgeted client, executed by a lanes `sh` runner."""
    if str(HERE.parent) not in sys.path:
        sys.path.insert(0, str(HERE.parent))
    from apiclient.gh import default_run, run_gh  # noqa: PLC0415  (the one client layer)

    def execute(argv, env):
        return default_run(argv, env, timeout=60, execute=lambda full, **kw: sh(full, timeout=kw.get("timeout", 60)))

    return lambda args: run_gh(list(args), priority="repair", run=execute, max_attempts=1, max_wait_ms=0)


def _request(gh, args):
    try:
        return gh(args)
    except (OSError, subprocess.SubprocessError):
        return None


def _head_claims(number: int, sha: str | None, gh, *, since=None, repo=REPO) -> list[str] | None:
    if not isinstance(sha, str) or not sha.strip():
        return None
    path = f"repos/{repo}/issues/{number}/comments?per_page=100"
    if since is not None:
        path += datetime.fromtimestamp(since, timezone.utc).strftime("&since=%Y-%m-%dT%H:%M:%SZ")
    listed = _request(gh, ["api", "--paginate", path,
                           "--jq", f'.[] | select(.body | startswith("{CLAIM_PREFIX}")) | .body | split("\\n")[0]'])
    stdout = listed.get("stdout") if isinstance(listed, dict) else getattr(listed, "stdout", None)
    if _code(listed) != 0 or not isinstance(stdout, str):
        return None
    lines = stdout.splitlines()
    if any(not line.startswith(CLAIM_PREFIX) for line in lines):
        return None
    return [line for line in lines if claim_order.claim_fields(line).get("sha") == sha]


def _fix_count(lines: list[str]) -> int:
    return sum(claim_order.claim_fields(line).get("kind") == "fix" for line in lines)


def _recent(lines: list[str], sha: str, now: float) -> bool:
    return claim_order.live_claim(lines, sha, claim_order.CLAIM_KINDS, None, now, claim_order.CLAIM_TTL_S)


def claim_blocked(number: int, sha: str, gh, now: float, *, repo=REPO) -> bool:
    """A new reservation (unlike continuation) must also yield to this host's claim."""
    lines = _head_claims(number, sha, gh, since=now - claim_order.CLAIM_TTL_S, repo=repo)
    return lines is None or _recent(lines, sha, now)


def head_repair_claims(number: int, sha: str | None, gh) -> int | None:
    """Fix claims any host posted on this exact head; None when the comments are unreadable."""
    lines = _head_claims(number, sha, gh)
    return None if lines is None else _fix_count(lines)


def spent_budget(record: dict, sha: str | None) -> bool:
    """This host's evidence that the head's budget is gone: it escalated this head, or charged
    as many claims here as the whole head may take. Refunds never give a claim back."""
    if not isinstance(record, dict) or not isinstance(sha, str) or not sha:
        return False
    if record.get("budgetSpentHead") == sha:
        return True
    claims = record.get("headClaims") if record.get("sha") == sha else 0
    return type(claims) is int and claims >= REPAIR_CLAIMS_PER_HEAD


def repair_budget_reason(number: int, sha: str | None, gh, record: dict | None = None) -> str | None:
    """Why this head may not take another fix claim, else None. Unreadable evidence refuses
    (like claim_active), but only a proven spent budget escalates."""
    if spent_budget(record or {}, sha):
        return REPAIR_BUDGET_SPENT
    claims = head_repair_claims(number, sha, gh)
    if claims is None:
        return "repair-budget-unreadable"
    return REPAIR_BUDGET_SPENT if claims >= REPAIR_CLAIMS_PER_HEAD else None


def _read(path: Path) -> dict:
    try:
        data = json.loads(path.read_text())
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def escalate(state: Path | None, number: int, head: str, gh, label) -> None:
    """One surface per head: the failure class on the PR, the exhausted label and an escalated
    record, so escalate_exhausted and every claim path leave the head alone."""
    import remediation  # noqa: PLC0415  (heavy; only on a spent budget)
    path = Path(state) / "fix-attempts.json" if state else None
    attempts = _read(path) if path else {}
    record = attempts.get(str(number)) or {}
    if record.get("budgetSpentHead") == head:
        return
    held = (_read(Path(state) / "held.json") if state else {}).get(str(number))
    pr = {"number": number, "headRefOid": head}
    classified = remediation.classify_blocker(pr, held, record)
    reason = (f"{REPAIR_CLAIMS_PER_HEAD} repair claims on head `{head[:7]}` did not make it green; "
              "the lanes stop claiming it and hand it to the owning captain")
    gh(["pr", "comment", str(number), "--repo", REPO, "--body", remediation.surface_body(pr, classified, reason)])
    label(number)
    if path is None:
        return
    from hyperagent_repair import update_json  # noqa: PLC0415  (lane_runner's lock file and atomic replace)
    update_json(path, lambda rows: rows.update({str(number): {
        **(rows.get(str(number)) or {}), "escalated": True, "budgetSpentHead": head,
        "budgetClass": classified.get("cls")}}))


def refuse_claim(number: int, sha: str, sh, state: Path | None, label, *, kind="fix") -> bool:
    """For post_claim: True when this head may not take another fix claim. A spent budget
    escalates; an unreadable count refuses without escalating (an earlier successful
    claim_active read proves nothing about this one: counting it as 0 admitted past the cap)."""
    gh = budgeted(sh)
    now = time.time()
    if kind == "gate":
        return claim_blocked(number, sha, gh, now)
    record = (_read(Path(state) / "fix-attempts.json") if state else {}).get(str(number)) or {}
    if not spent_budget(record, sha):
        lines = _head_claims(number, sha, gh)
        if lines is None:
            return True
        if _fix_count(lines) < REPAIR_CLAIMS_PER_HEAD:
            return _recent(lines, sha, now)
    escalate(state, number, sha, gh, label)
    return True


def lease_refusal(number: int, sha: str, deps, attempts: dict) -> str | None:
    """Hyperagent lease: no second claim on a live head, even from this host."""
    lines = _head_claims(number, sha, deps.gh)
    if lines is None or _recent(lines, sha, deps.clock()):
        return "claimed-elsewhere"
    if spent_budget(attempts.get(str(number), {}), sha) or _fix_count(lines) >= REPAIR_CLAIMS_PER_HEAD:
        return "repair-budget"
    return None


def post_lease(number, sha, gh, host, run_id, stamp, clock, *, provider="hyperagent", repo=REPO):
    """Settle in GitHub's oldest-first order before a remote provider can start."""
    body = f"{CLAIM_PREFIX}kind=fix sha={sha} host={host} at={stamp} provider={provider} run={run_id} nonce={run_id}"
    posted = _request(gh, ["api", f"repos/{repo}/issues/{number}/comments", "-f", f"body={body}", "--jq", "{id: .id}"])
    if _code(posted) != 0:
        return None
    try:
        comment = json.loads(_stdout(posted))["id"]
    except (ValueError, KeyError, TypeError):
        return None
    if type(comment) is not int or comment < 1:
        return None
    listed = _request(gh, ["api", "--paginate", f"repos/{repo}/issues/{number}/comments?per_page=100",
                           "--jq", f'.[] | select(.body | startswith("{CLAIM_PREFIX}")) | {{id, body}} | tojson'])
    rows = claim_order.comment_rows(_stdout(listed)) if _code(listed) == 0 else None
    if not rows:
        return None
    won, _, mine = claim_order.standing(rows, sha, run_id, ("fix",), host=host,
                                       cap=REPAIR_CLAIMS_PER_HEAD, now=clock(), ttl_s=claim_order.CLAIM_TTL_S)
    if mine != comment:
        return None
    if won:
        return comment
    _request(gh, ["api", "-X", "DELETE", f"repos/{repo}/issues/comments/{comment}"])
    return None
