"""A claimed run that ended before any checkout is not a terminal gate and must not
spend a repair attempt.

verified.json is terminal proof; a refusal there would either be ignored or block
the gate until the head moved. fix-attempts.json is the repair budget.
handoff-cooldown.json is a timer, so it would keep the head blocked after room
returned, or expire and loop while the cap was still held. checkout-claim.json is
the same per-head JSON as quota-ejections.json: it records the capacity fingerprint
at the no-work end. The head is skipped only while that fingerprint is unchanged.
A new head is a different key. When the directory or outstanding-permit count
changes and admission succeeds, the fingerprint no longer matches, so the head is
claimed once. Room returning is that change.

Split out of lane_runner.py and bindings.py (size-500). Callers leave a thin call.
A host that cannot get a checkout posts nothing: the comment is the loop, not the work.
"""
from __future__ import annotations

import json
import time

import checkout_capacity

CHECKOUT_CLAIM_NAME = "checkout-claim.json"
CHECKOUT_CLAIM_KEEP = 200


def _write(path, change) -> None:
    import lane_runner  # the locked writer; imported at the call so this module can load first
    lane_runner.update_json(path, change)


def host_block() -> str | None:
    """Why this host must not claim work that needs a checkout, or None to proceed.

    None from claim_room means the cap is not enforced here (not Gem). Unreadable
    inventory is a block: observe_if_enabled() cannot tell that from "not Gem"."""
    room = checkout_capacity.claim_room()
    if not isinstance(room, dict) or room.get("admitted"):
        return None
    return str(room.get("reason") or "unreadable")


def _claim_key(number: int, sha: str) -> str:
    return f"{number}:{sha}"


def _issue_key(identifier: str) -> str:
    return f"issue:{identifier}"


def _mark_block(host, key: str, head: str) -> str | None:
    """A host-wide capacity block, or this exact subject's unchanged no-work mark."""
    if reason := host_block():
        return reason
    room = checkout_capacity.claim_room()
    if room is None:
        return None
    if not isinstance(head, str) or not head:
        return "head-unavailable"
    try:
        rows = json.loads((host.state / CHECKOUT_CLAIM_NAME).read_text())
    except (OSError, ValueError):
        return None
    row = rows.get(key) if isinstance(rows, dict) else None
    if isinstance(row, dict) and row.get("head") == head and row.get("fingerprint") == room.get("fingerprint"):
        return "checkout-unworked"
    return None


def claim_block(host, number: int, sha: str) -> str | None:
    """A host-wide capacity block, or this exact head's unchanged no-work mark."""
    return _mark_block(host, _claim_key(number, sha), sha)


def issue_block(host, identifier: str) -> str | None:
    """The same record for a binding issue, whose identity is not a PR head."""
    return _mark_block(host, _issue_key(identifier), identifier)


def stops_pass(host, number: int, sha: str) -> bool:
    """True when this head must stop the pass, not merely skip to the next one."""
    block = claim_block(host, number, sha)
    return bool(block) and block != "checkout-unworked"


def head_unworked(host, number: int, sha: str) -> bool:
    """True when this exact head's no-work mark still matches the capacity picture."""
    return claim_block(host, number, sha) == "checkout-unworked"


def _note(host, key: str, head: str, kind: str) -> None:
    if not isinstance(head, str) or not head:
        return
    room = checkout_capacity.claim_room()
    fingerprint = room.get("fingerprint") if isinstance(room, dict) else None

    def change(data: dict) -> None:
        if not isinstance(data, dict):
            return
        data[key] = {"head": head, "kind": kind, "fingerprint": fingerprint,
                     "at": time.time(), "reason": "checkout-capacity"}
        if len(data) > CHECKOUT_CLAIM_KEEP:
            ranked = sorted(data, key=lambda item: float((data[item] or {}).get("at") or 0)
                            if isinstance(data[item], dict) else 0)
            for stale in ranked[:len(data) - CHECKOUT_CLAIM_KEEP]:
                if stale != key:
                    data.pop(stale, None)

    try:
        _write(host.state / CHECKOUT_CLAIM_NAME, change)
    except (OSError, ValueError, TypeError):
        pass


def note_unworked_checkout(host, number: int, sha: str, kind: str) -> None:
    """Remember a claimed head whose run ended before any checkout, with the capacity picture now."""
    _note(host, _claim_key(number, sha), sha, kind)


def note_unworked_issue(host, identifier: str) -> None:
    """Remember a binding issue whose claimed run ended before any checkout."""
    _note(host, _issue_key(identifier), identifier, "binding-issue")


def _forget(host, key: str) -> None:
    def change(data: dict) -> None:
        if isinstance(data, dict):
            data.pop(key, None)

    try:
        if (host.state / CHECKOUT_CLAIM_NAME).exists():
            _write(host.state / CHECKOUT_CLAIM_NAME, change)
    except (OSError, ValueError, TypeError):
        pass


def forget_unworked_checkout(host, number: int, sha: str) -> None:
    """A new claim supersedes the no-work mark. A later checkout refusal writes a fresh one."""
    _forget(host, _claim_key(number, sha))


def forget_unworked_issue(host, identifier: str) -> None:
    """A new issue claim supersedes the no-work mark."""
    _forget(host, _issue_key(identifier))


def posted(host, number: int, sha: str, kind: str, post) -> bool:
    """post_claim, then forget the no-work mark when this host holds the claim."""
    if post(number, sha, kind) is False:
        return False
    forget_unworked_checkout(host, number, sha)
    return True


def unworked_capacity(receipt: dict) -> str | None:
    """A checkout the cap refused is not work the fix budget paid for.

    The reason is not an infra-precondition: that set writes a timer, which would
    keep the head blocked after room returned or expire and claim again while the
    cap was held."""
    if receipt.get("verdict") != "disk-held":
        return None
    reason = str((receipt.get("reasons") or [""])[0])
    return "checkout-capacity" if reason.startswith("checkout-capacity") else None


def hold_disk(receipt: dict, error, host, pr: dict, kind: str) -> None:
    """A disk-held receipt. A cap refusal records the mark; other disk stops do not."""
    if isinstance(error, checkout_capacity.CheckoutCapacityError):
        receipt.update(verdict="disk-held", reasons=[f"checkout-capacity:{error}"[:300]])
        note_unworked_checkout(host, pr["number"], pr.get("headRefOid") or "", kind)
    else:
        receipt.update(verdict="disk-held", reasons=[str(error)])


def hold_binding(receipt: dict, error, host, pr, issue) -> None:
    """The binding run's disk stop: a cap refusal marks the repair head or the issue."""
    if isinstance(error, checkout_capacity.CheckoutCapacityError):
        receipt.update(verdict="disk-held", reasons=[f"checkout-capacity:{error}"[:300]])
        if pr is not None:
            note_unworked_checkout(host, pr["number"], pr.get("headRefOid") or "", "binding-repair")
        elif issue is not None:
            note_unworked_issue(host, issue.identifier)
    else:
        receipt.update(verdict="disk-held", reasons=[str(error)])


def adopt_failed(receipt: dict, error, host, pr: dict) -> None:
    """A cap refusal is disk-held. Any other adopt exception stays a harness error."""
    if isinstance(error, checkout_capacity.CheckoutCapacityError):
        hold_disk(receipt, error, host, pr, "gate")
        return
    receipt.update(verdict="failed", reasons=[f"harness-error:{type(error).__name__}:{error}"[:300]])


def capacity_held(receipt: dict) -> bool:
    return (receipt.get("verdict") == "disk-held"
            and str((receipt.get("reasons") or [""])[0]).startswith("checkout-capacity"))


def should_refund(receipt: dict, setup_failed) -> bool:
    return capacity_held(receipt) or setup_failed(receipt)


def refund_unworked(attempts: dict, key: str, now: float, attempt_count) -> None:
    """Return an attempt the checkout cap refused. No timer: the checkout-claim mark is the block."""
    record = attempts.get(key)
    attempts[key] = {"count": max(0, attempt_count(record, now) - 1),
                     "at": record.get("at", now) if isinstance(record, dict) else now}


def refund_charged(attempts: dict, key: str, now: float, receipt: dict, attempt_count, refund_setup) -> None:
    if capacity_held(receipt):
        refund_unworked(attempts, key, now, attempt_count)
    else:
        refund_setup(attempts, key, now)


def take_repair(host, pr, leases: dict, maintenance_only: bool, reselect, busy, record):
    """The repair this pass may charge, after the cap check and marked-head skip.

    Returns (pr, lease, skipped_marked, stopped). A stop already recorded status.
    """
    lease = leases.pop(pr["number"], None) if pr is not None else None
    for other in leases.values():
        other.release()
    block = host_block()
    if block and pr is not None:
        if lease is not None:
            lease.release()
        record(outcome="checkout-capacity", reason=block, pr=pr["number"])
        return None, None, False, True
    if block and not maintenance_only:
        record(outcome="checkout-capacity", reason=block)
        return None, None, False, True
    skipped_marked = False
    if pr is not None and claim_block(host, pr["number"], pr["headRefOid"]) == "checkout-unworked":
        skipped_marked = True
        if lease is not None:
            lease.release()
        skipped = {(pr["number"], pr["headRefOid"])}

        def skip_marked(candidate, _busy=busy, _skipped=skipped):
            if (candidate["number"], candidate.get("headRefOid")) in _skipped:
                return True
            if _busy(candidate):
                return True
            if claim_block(host, candidate["number"], candidate["headRefOid"]) == "checkout-unworked":
                held = leases.pop(candidate["number"], None)
                if held is not None:
                    held.release()
                _skipped.add((candidate["number"], candidate["headRefOid"]))
                return True
            return False

        pr = reselect(skip_marked)
        lease = leases.pop(pr["number"], None) if pr is not None else None
        for other in list(leases.values()):
            other.release()
        if pr is None and maintenance_only:
            record(outcome="checkout-capacity", reason="checkout-unworked")
            return None, None, True, True
    return pr, lease, skipped_marked, False


def adoptable_head(host, pr, prs: list, advance):
    """The next head this pass may take, or None when the pass must stop.

    A marked head is skipped. A host-wide block stops the pass before a GitHub read.
    """
    while pr and head_unworked(host, pr["number"], pr.get("headRefOid")):
        prs = [other for other in prs if other["number"] != pr["number"]]
        pr = advance(prs)
    if pr is None or stops_pass(host, pr["number"], pr["headRefOid"]):
        return None
    return pr


def prepare_issues(host, eligible: list, skipped_marked: bool, pool: int):
    """Drop issues already marked, and the status to record when none remain."""
    marked = [item for item in eligible if issue_block(host, item.identifier) == "checkout-unworked"]
    open_items = [item for item in eligible if item not in marked]
    if skipped_marked and not open_items:
        return open_items, {"outcome": "checkout-capacity", "reason": "checkout-unworked", "pool": pool}
    if marked and not open_items:
        return open_items, {"outcome": "checkout-capacity", "reason": "checkout-unworked",
                            "pool": pool, "eligible": len(marked)}
    return open_items, None
