"""Per-head repair budget for the lanes (JOV-17473, JOV-INV-052).

One PR took 95 fix claims on a single head SHA (2026-12-17 doctrine audit). Local attempt budgets
are per host and refunds hand attempts back, so nothing bounded the claims a head collected across
hosts. The PR's durable `🤖 lane claim kind=fix` comments are the one count every host reads: at
REPAIR_CLAIMS_PER_HEAD a head is not claimed again. It escalates once to its owner with its failure
class (a surface comment, the exhausted label and an escalated attempt record). Only a new head
opens a new budget.

api-budget: github-user-core 30/hr - one paginated claim-comment read per fix claim, plus one comment per escalated head
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPAIR_CLAIMS_PER_HEAD = 3
REPAIR_BUDGET_SPENT = "repair-budget-spent"
REPO = "JovieInc/Jovie"
CLAIM_PREFIX = "🤖 lane claim "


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


def head_repair_claims(number: int, sha: str | None, gh) -> int | None:
    """Fix claims any host posted on this exact head; None when the comments are unreadable."""
    if not isinstance(sha, str) or not sha.strip():
        return None
    listed = gh(["api", "--paginate", f"repos/{REPO}/issues/{number}/comments?per_page=100",
                 "--jq", f'.[] | select(.body | startswith("{CLAIM_PREFIX}")) | .body'])
    if _code(listed) != 0:
        return None
    count = 0
    for line in _stdout(listed).split("\n"):
        if not line.startswith(CLAIM_PREFIX):
            continue
        fields = dict(part.split("=", 1) for part in line.split()[3:] if "=" in part)
        if fields.get("kind") == "fix" and fields.get("sha") == sha:
            count += 1
    return count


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


def refuse_claim(number: int, sha: str, sh, state: Path | None, label) -> bool:
    """For post_claim: True when this head may not take another fix claim. A spent budget
    escalates; an unreadable count refuses without escalating (an earlier successful
    claim_active read proves nothing about this one: counting it as 0 admitted past the cap)."""
    gh = budgeted(sh)
    record = (_read(Path(state) / "fix-attempts.json") if state else {}).get(str(number)) or {}
    if not spent_budget(record, sha):
        claims = head_repair_claims(number, sha, gh)
        if claims is None:
            return True
        if claims < REPAIR_CLAIMS_PER_HEAD:
            return False
    escalate(state, number, sha, gh, label)
    return True


def lease_refusal(number: int, sha: str, deps, attempts: dict) -> str | None:
    """Hyperagent lease: another host's live claim, or this head's spent budget."""
    import pr_events  # noqa: PLC0415
    def gh(args, **_):
        return deps.gh(args[1:] if args[:1] == ["gh"] else args)
    if pr_events.claim_active(number, sha, gh, deps.clock(), kind="fix", exclude_host=deps.host):
        return "claimed-elsewhere"
    return "repair-budget" if repair_budget_reason(number, sha, gh, attempts.get(str(number), {})) else None
