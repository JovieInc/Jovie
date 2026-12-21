"""Claim-key holder reads for pr-open: the claim-key conflict scan, the fail-closed inventory read
and the post-create recheck (`pr_wip.py recheck`).

Split out of pr_wip.py (size-500); pr_wip re-exports `safe_inventory` and `recheck` and owns the
CLI. Admission reads holders, then `gh pr create` runs, so two publications can both pass: after
create, the later PR on a key is the duplicate and closes itself (pr-admission.tla.ts MODE pr-open).
"""
from __future__ import annotations

import json

import lane_claim_key as lck
import linear_claim


def claim_key_conflict(prs: list[dict], claim_key: str) -> list[int]:
    found = []
    for pr in prs:
        body = str(pr.get("body") or "")
        for match in lck.CLAIM_MARKER.finditer(body):
            if match.group(1).strip() == claim_key:
                found.append(int(pr["number"]))
    return found


def safe_inventory(read) -> list[dict] | None:
    """`read()` open PRs, or None when unreadable. An empty list is a known empty repo, not an
    unreadable one: turning it into None made every claim look unverifiable."""
    try:
        return read()
    except Exception:  # noqa: BLE001
        return None


def claim_key_holders(claim_key: str | None, marketing_surface: bool, capacity: dict) -> list[dict] | None:
    """Admission's claim-key holders, from their own light read: exempt producers skip the WIP
    census (prs is None) and the body-heavy census times out, and neither may admit. None when
    there is no marketing claim key to check, capacity already refused, or the read failed."""
    if not (marketing_surface and claim_key and capacity.get("allowed") is not False):
        return None
    return safe_inventory(lambda: linear_claim.holder_inventory(claim_key))


def recheck(number: int, branch: str, base: str | None = None, linear_key: str | None = None,
            claim_key: str | None = None, read=None) -> dict:
    """After `gh pr create`: is PR `number` a duplicate of an older open PR on its Linear key or
    marketing claim key? `duplicateOf` names the survivor (the lowest number). Unreadable holders
    give `known: false`, never a verdict (pr-admission.tla.ts MODE pr-open, post-create recheck)."""
    read = read or linear_claim.holder_inventory
    survivors = []
    for key, kind in ((linear_key, "linear-key"), (claim_key, "claim-key")):
        if not key:
            continue
        prs = safe_inventory(lambda key=key: read(key))
        if prs is None:
            return {"pr": number, "known": False, "duplicate": None, "reason": f"{kind}-unverified"}
        found = (linear_claim.duplicate_of(prs, key, number, branch, base) if kind == "linear-key" else
                 min([held for held in claim_key_conflict(prs, key) if held < number], default=None))
        if found is not None:
            survivors.append((found, kind, key))
    if not survivors:
        return {"pr": number, "known": True, "duplicate": False, "reason": "earliest"}
    found, kind, key = min(survivors)
    return {"pr": number, "known": True, "duplicate": True, "duplicateOf": found, "reason": f"{kind}-duplicate",
            "key": key}


def add_parser(sub) -> None:
    """The `recheck` subcommand: after gh pr create, close this PR if an older one holds its key."""
    again = sub.add_parser("recheck")
    again.add_argument("--pr", type=int, required=True)
    again.add_argument("--branch", required=True)
    again.add_argument("--base", default=None)
    again.add_argument("--linear-key", default=None)
    again.add_argument("--claim-key", default="")
    again.add_argument("--marketing-surface", action="store_true")


def main(args) -> int:
    """Print the verdict; exit 0 earliest, 3 duplicate (close it), 75 unverified (retry)."""
    claim_key = (str(args.claim_key or "").strip() or None) if args.marketing_surface else None
    verdict = recheck(args.pr, args.branch, args.base, (args.linear_key or "").strip().upper() or None, claim_key)
    print(json.dumps(verdict))
    return 75 if not verdict["known"] else 3 if verdict["duplicate"] else 0
