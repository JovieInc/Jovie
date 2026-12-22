"""A lane's cross-host claim on a PR head: its comment body, and settling the race after the post.

Split out of lane_runner.py (size-500). lane_runner.post_claim posts the comment through gh; this
module builds the body and, after the post, keeps the claim only when a re-read shows it is the
earliest live claim on the head within the head's fix budget (pr-admission.tla.ts MODE fix-claim).

api-budget: github-app-core 20/hr - settle re-reads the PR's issue comments once per claim (usually one page) on the read token; claims per head are capped by the fix budget
"""
from __future__ import annotations

import repair_budget


def dispatched_row(rows: list[dict], number: int, sha: str) -> dict | None:
    """The newest `dispatched` red-dispatch row for this PR head (JOV-8931), or None."""
    return next((row for row in reversed(rows) if row.get("status") == "dispatched"
                 and row.get("pr") == number and row.get("sha") == sha), None)


def claim_comment(kind: str, number: int, sha: str, host: str, claim_at: str, nonce: str, row: dict | None,
                  schema: str) -> tuple[str, dict | None]:
    """The claim comment body and, for a relayed red check, the `claimed` red-dispatch row.

    The nonce names this post in the re-read. JOV-8931: a claim for a relayed red check carries
    the dispatch stamps so red_at -> claim_at latency is readable straight off the PR."""
    body = f"🤖 lane claim kind={kind} sha={sha} host={host} at={claim_at} nonce={nonce}"
    if not row:
        return body, None
    body += f" red_at={row.get('redAt')} dispatched_at={row.get('dispatchedAt')} claim_at={claim_at}"
    return body, {"schema": schema, "status": "claimed",
                  "pr": number, "sha": sha, "runId": row.get("runId"),
                  "runAttempt": row.get("runAttempt"), "redAt": row.get("redAt"),
                  "redAtEpoch": row.get("redAtEpoch"), "dispatchedAt": row.get("dispatchedAt"),
                  "dispatchedEpoch": row.get("dispatchedEpoch"), "claimAt": claim_at,
                  "provider": row.get("provider"), "reason": None}


def settle(standing, number: int, sha: str, nonce: str, kind: str, *, host: str, repo: str,
           gate_kinds: tuple, sh) -> bool:
    """After a posted claim: True only when `standing` (pr_events.claim_standing) reads it back as
    the earliest live claim on this head (gates yield to `gate_kinds`) within the head's fix budget.
    A lost race or an unreadable re-read is False. A losing claim deletes its own comment (best
    effort; a leftover only over-counts, never doubles); an unverified one stays: it only blocks."""
    won, _reason, comment = standing(
        number, sha, nonce, gate_kinds if kind == "gate" else (kind,), host=host,
        cap=repair_budget.REPAIR_CLAIMS_PER_HEAD if kind == "fix" else None, sh=sh)
    if not won and comment is not None:
        from apiclient.gh import run_gh
        run_gh(["api", "-X", "DELETE", f"repos/{repo}/issues/comments/{comment}"],
               priority="repair", max_attempts=1, max_wait_ms=0)
    return won
