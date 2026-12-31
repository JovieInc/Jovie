"""Which lane claim owns a PR head: pure reads of `🤖 lane claim ...` comment bodies.

Split out of pr_events.py (size-500). No I/O: pr_events reads the comments through gh and passes
the rows in, so every host decides from the same rows the same way. Mirrored by
scripts/formal/models/pr-admission.tla.ts MODE fix-claim.
"""
from __future__ import annotations

import json
from datetime import datetime

CLAIM_PREFIX = "🤖 lane claim "
CLAIM_KINDS = frozenset({"gate", "fix"})
CLAIM_TTL_S = 3600


def claim_fields(line: str) -> dict:
    """`key=value` fields of one claim line (after `🤖 lane claim`)."""
    return dict(part.split("=", 1) for part in line.split()[3:] if "=" in part)


def claim_age(fields: dict, now: float) -> float | None:
    """Seconds since the claim's `at=` stamp, or None when it has no readable stamp."""
    try:
        stamp = datetime.fromisoformat(fields.get("at", "").replace("Z", "+00:00"))
        return now - stamp.timestamp() if stamp.tzinfo else None
    except (ValueError, OSError, OverflowError):
        return None


def live_claim(lines, sha: str, kinds: set, exclude_host: str | None, now: float, ttl_s: float) -> bool:
    """Whether any claim line is an unexpired claim of `kinds` on `sha` from a host other than
    `exclude_host`."""
    for line in lines:
        fields = claim_fields(line)
        age = claim_age(fields, now)
        if fields.get("sha") == sha and fields.get("kind") in kinds \
                and (not exclude_host or fields.get("host") != exclude_host) and (age is None or age < ttl_s):
            return True
    return False


def standing(rows: list[dict], sha: str, nonce: str, kinds, *, host: str, cap: int | None,
             now: float, ttl_s: float) -> tuple[bool, str, int | None]:
    """After posting claim `nonce`: whether it holds, why, and its comment id, from `{id, body}` rows.

    Every host reads the same comments in the same id order, so the earliest live claim wins:
    a new post yields to any earlier unexpired gate or fix on this head, including this host's, and
    past `cap` fix claims on the head. Checking before posting let two hosts that both read no
    claim both post and both fix, and overrun the head's budget (pr-admission.tla.ts fix-claim)."""
    kinds = {kinds} if isinstance(kinds, str) else set(kinds)
    parsed = sorted(((row["id"], claim_fields(row["body"].splitlines()[0] if row["body"] else ""))
                     for row in rows), key=lambda item: item[0])
    mine = next((ident for ident, fields in parsed if fields.get("nonce") == nonce
                 and fields.get("sha") == sha and fields.get("host") == host and fields.get("kind") in kinds), None)
    if mine is None:
        return False, "claim-not-visible", None
    for ident, fields in parsed:
        if ident >= mine or fields.get("sha") != sha:
            continue
        age = claim_age(fields, now)
        if fields.get("kind") in CLAIM_KINDS and (age is None or age < ttl_s):
            return False, "claimed-elsewhere", mine
    if cap is not None and sum(1 for ident, fields in parsed if ident <= mine and fields.get("sha") == sha
                               and fields.get("kind") == "fix") > cap:
        return False, "repair-budget-race", mine
    return True, "claimed", mine


def comment_rows(stdout: str | None) -> list[dict] | None:
    """`gh api --jq '... | {id, body} | tojson'` output as `{id, body}` rows; None when malformed."""
    if not isinstance(stdout, str):
        return None
    try:
        rows = [json.loads(line) for line in stdout.splitlines() if line.strip()]
    except ValueError:
        return None
    if not all(isinstance(row, dict) and type(row.get("id")) is int and row["id"] >= 0
               and isinstance(row.get("body"), str) and row["body"].startswith(CLAIM_PREFIX) for row in rows):
        return None
    return rows
