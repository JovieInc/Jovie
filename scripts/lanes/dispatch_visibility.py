"""Why eligible work is not moving, per account, per issue and per tick (JOV-17787).

Six codex Todo issues sat unclaimed for 2h+ with nothing in doctor.json naming why:

* one codex account row without a readable hold turned the whole lane's attribution into
  `account-status-unknown`, so the idle-while-qualified-work timer could not run;
* `observed.rejectedIssues` showed the first 20 identifiers in lexicographic order, so new
  (high-numbered) issues never appeared, and gave no next action;
* no alert fired when the oldest eligible issue waited for hours with no claim at all.

This module is pure (no I/O): the doctor feeds it observations and files what `judge` returns
through its existing condition receipts and Linear filer. It changes no admission predicate,
gate or claim; it only names what is already decided.
"""
from __future__ import annotations

from collections import Counter
from datetime import datetime

REJECTED_SHOWN = 20
# A worker pass claims within one dispatch tick (minutes) when a qualified seat is free. Two hours
# is past the 30-minute Urgent SLA and the doctor's 2h install-lag SLO, and was the observed gap on
# JOV-17788..17793: past it the condition is a defect with an owner, not a wait.
ELIGIBLE_UNCLAIMED_S = 2 * 3600

# Rejection reason (prefix before ':') -> what clears it. Unknown reasons still get a generic action.
NEXT_ACTIONS = {
    "sensitive-text": "add a sensitive-text-reviewed receipt (human/reviewer) or route to the sensitive lane",
    "sensitive-provider": "runs only on the sensitive provider; wait for its seat",
    "excluded-label": "remove the excluding label (hold) when the hold no longer applies",
    "fleet-reserved": "reserved for another agent; release the reservation to make it claimable",
    "reason-lane-job": "the reasoning lane owns it; nothing for this lane",
    "codex-blocked": "remove codex-blocked or let another lane take it",
    "epic-local-lanes-only": "decompose the epic or run it on a local lane",
    "retry-exhausted": "fix the harness cause in a new release (reopens it) or reset its failure count",
    "in-flight-pr": "land or close the open PR",
    "route-held": "no qualified route available; restore a qualified route or provider",
    "routed": "routed to another lane; that lane claims it",
    "duplicate-candidate": "close or merge the duplicate issue",
    "hotspot-held": "land the PR holding the hotspot file",
    "preserved-or-recovery-held": "resume or discard the preserved run (handoff cooldown)",
    "file-overlap-held": "land the overlapping PR or task first",
}
GENERIC_ACTION = "inspect the admission gate named by the reason"

# Provider idle reason -> next action, for the unclaimed-work alert.
IDLE_ACTIONS = {
    "provider-disabled": "enable a qualified provider lane (slots > 0)",
    "pr-inventory-unavailable": "restore the PR inventory read (GitHub)",
    "open-pr-budget": "land or close open lane PRs to free the open-PR budget",
    "terminal-pr-backlog": "clear the terminal PR backlog",
    "fully-utilized": "wait for a running worker to finish or add a qualified seat",
    "intake-closed": "clear the autoscale intake blocker",
    "account-status-unknown": "refresh codex_lane status and re-verify the unknown accounts",
    "account-leases-occupied": "wait for a lease to end or add a qualified account",
    "account-quota-banked": "wait for the earliest account reset or add a healthy account",
    "account-cooldown": "wait for the earliest cooldown or re-verify the account",
    "quota-blocked": "wait for the provider quota reset or route to a healthy provider",
    "provider-unhealthy": "repair the provider health check",
    "capacity-idle-with-qualified-work": "seat is free but nothing claimed: check tick.json spawned and worker-idle.json",
    "checkout-cap-held": ("drain pre-rollout Gem checkouts through the operator-owned drain (JOV-16980); "
                          "lanes never delete them, and cloud-lane work still claims"),
}


def _epoch(stamp) -> float | None:
    if isinstance(stamp, (int, float)) and not isinstance(stamp, bool):
        return float(stamp)
    if not isinstance(stamp, str) or not stamp:
        return None
    try:
        return datetime.fromisoformat(stamp.replace("Z", "+00:00")).timestamp()
    except ValueError:
        return None


def unknown_account_reason(until: float | None, kind) -> str | None:
    """Why an unavailable codex account row cannot be attributed, or None when it can.

    `until` is doctor.age_s of its reset (negative while the hold is in the future). codex_lane
    reports no reset for an unavailable row whose hold already ended or that fails the
    subscription identity/capacity check; it never leases such a row, so the row is unknown on
    its own and the other rows still attribute the lane."""
    if until is None:
        return "unavailable-without-reset"
    if until >= 0:
        return "reset-passed-since-report"
    if kind is not None and not isinstance(kind, str):
        return "malformed-last-kind"
    return None


def next_action(reason: str) -> str:
    return NEXT_ACTIONS.get(str(reason).split(":", 1)[0], GENERIC_ACTION)


def rejected_view(rejected: dict, created: dict | None, now: float, cap: int = REJECTED_SHOWN) -> dict:
    """Longest-waiting rejected issues first (unknown age last, then identifier), capped, plus
    per-reason counts over every rejected issue. `rejectedIssues` keeps its id -> reason shape."""
    created = created or {}

    def waiting(identifier):
        at = _epoch(created.get(identifier))
        return None if at is None else max(0, round(now - at))

    ordered = sorted(rejected, key=lambda ident: (waiting(ident) is None, -(waiting(ident) or 0), ident))[:cap]
    counts = Counter(str(reason).split(":", 1)[0] for reason in rejected.values())
    return {"rejectedIssues": {ident: rejected[ident] for ident in ordered},
            "rejectedIssueDetails": [{"issue": ident, "reason": rejected[ident], "waitingS": waiting(ident),
                                      "nextAction": next_action(rejected[ident])} for ident in ordered],
            "rejectedReasonCounts": dict(sorted(counts.items())),
            "rejectedTotal": len(rejected)}


def eligible_ids(qualified_by_provider: dict) -> dict:
    """Admitted (not rejected) issue -> providers that qualify it, before the PR budget."""
    out: dict[str, list[str]] = {}
    for provider, issues in sorted((qualified_by_provider or {}).items()):
        for issue in issues or ():
            out.setdefault(issue.identifier, []).append(provider)
    return out


def last_claim_at(claims: dict) -> float | None:
    stamps = [row.get("claimedAt") for row in (claims or {}).values() if isinstance(row, dict)]
    stamps = [float(at) for at in stamps if isinstance(at, (int, float)) and not isinstance(at, bool)]
    return max(stamps) if stamps else None


def eligible_since(obs: dict, previous: dict | None) -> dict:
    """First tick each currently eligible issue was seen eligible. Unknown eligibility (Linear
    or PR inventory unreadable) keeps the previous record, so a read error never resets a wait."""
    before = dict((previous or {}).get("eligibleSince") or {})
    current = obs.get("_eligibleIds")
    if current is None:
        return before
    now = float(obs["now"])
    return {ident: float(before[ident]) if isinstance(before.get(ident), (int, float)) else now
            for ident in sorted(current)}


def provider_idle_reason(obs: dict, provider: str) -> str:
    """The doctor's per-provider idle reason, summarized from the observation (the status feed
    computes the full chain after judge; this names the first blocking cause for the alert)."""
    budget = ((obs.get("newIssueBudgetByProvider") or {}).get(provider) or {}).get("reason")
    capacity = (obs.get("capacityByProvider") or {}).get(provider) or {}
    lane = (((obs.get("autoscale") or {}).get("lanes") or {}).get(provider) or {})
    tick = obs.get("tick") or {}
    account = (obs.get("codexAttribution") or {}).get("state") if provider == "codex" else None
    slots, running = capacity.get("slots") or 0, capacity.get("running") or 0
    checkouts = obs.get("checkoutCapacity") or {}
    if not slots:
        return "provider-disabled"
    if checkouts.get("held") is True:  # host-wide: every local checkout is refused before any seat matters
        return f"checkout-cap-held:{checkouts.get('physical')}/{checkouts.get('limit')}"
    if budget == "pr-inventory-unavailable":
        return budget
    if running >= slots:
        return "fully-utilized"
    if budget == "over-budget":
        return "open-pr-budget"
    if budget == "terminal-pr-backlog":
        return budget
    if lane.get("intakeEffective") == 0 and lane.get("intakeBlockers"):
        return "intake-closed:" + ",".join(str(b) for b in lane["intakeBlockers"])[:80]
    if account in {"unknown", "leases-occupied", "quota-banked", "cooldown"}:
        return "account-" + ("status-unknown" if account == "unknown" else account)
    if provider in (tick.get("quotaBlocked") or {}):
        return f"quota-blocked:{tick['quotaBlocked'][provider]}"
    if provider in (tick.get("unhealthy") or []):
        return "provider-unhealthy"
    return "capacity-idle-with-qualified-work"


def unclaimed(obs: dict, previous: dict | None, threshold_s: int = ELIGIBLE_UNCLAIMED_S) -> dict | None:
    """The oldest eligible issue when it has waited past the threshold with no claim on this host
    in that window; None otherwise (including when eligibility is unknown)."""
    current = obs.get("_eligibleIds")
    since = (previous or {}).get("eligibleSince") or {}
    if not current or obs.get("linearError"):
        return None
    now = float(obs["now"])
    waits = {ident: now - float(since[ident]) for ident in current if isinstance(since.get(ident), (int, float))}
    if not waits:
        return None
    oldest = min(waits, key=lambda ident: (-waits[ident], ident))
    last = obs.get("lastClaimAt")
    if waits[oldest] <= threshold_s or (isinstance(last, (int, float)) and now - last <= threshold_s):
        return None
    reasons = {provider: provider_idle_reason(obs, provider) for provider in current[oldest]}
    first = reasons[min(reasons)]
    return {"issue": oldest, "waitingS": round(waits[oldest]), "eligible": len(current),
            "lastClaimAgeS": round(now - last) if isinstance(last, (int, float)) else None,
            "idleReasons": reasons, "nextAction": IDLE_ACTIONS.get(first.split(":", 1)[0], GENERIC_ACTION)}


def judge(obs: dict, previous: dict | None) -> dict[str, str]:
    found = unclaimed(obs, previous)
    if not found:
        return {}
    claimed = (f"last claim {found['lastClaimAgeS'] // 60}m ago" if found["lastClaimAgeS"] is not None
               else "no claim on record")
    idle = ", ".join(f"{provider}: {reason}" for provider, reason in sorted(found["idleReasons"].items()))
    refused = (obs.get("installLag") or {}).get("error")
    delivery = f"; fixes cannot reach this host while the updater refuses: {str(refused)[:120]}" if refused else ""
    return {"eligible-work-unclaimed": (
        f"{found['eligible']} eligible issue(s) unclaimed; oldest {found['issue']} eligible for "
        f"{found['waitingS'] // 60}m, {claimed}; {idle}; next: {found['nextAction']}{delivery}")}
