"""Gate heads whose claimed adopt run ended before any gate work (JOV-17906).

A lane on Gem claimed a draft, then the checkout cap refused it, so the next pass picked the
same head and posted another claim: 767 capacity-failed adopt runs in three days. The room
check before every claim stops the common case; this record spares a head that lost the race
for the last permit. Such a head is claimed again only after something material changes: a
new head, or a changed set of held checkouts that now has room. A host that cannot name its
held set re-admits the head once per window instead of once per pass.
"""

import json
import time
from pathlib import Path

FILE = "gate-no-work.json"
RETRY_S = 3600
KEEP_S = 7 * 24 * 3600


def reason(receipt: dict) -> str | None:
    """The no-work reason when an adopt run ended before any gate command ran, else None."""
    first = str((receipt.get("reasons") or [""])[0])
    if receipt.get("verdict") == "skipped" and first.startswith("worktree-unavailable"):
        return first
    if receipt.get("verdict") == "disk-held":
        return first or "disk-held"
    return None


def note(state: Path, update_json, pr: dict, receipt: dict, token, now: float | None = None) -> None:
    """Record this head when its run did no work, with the held-checkout token it saw.
    `token` is read only for a no-work run: the inventory scan is not free."""
    why = reason(receipt)
    if why is None:
        return
    now = time.time() if now is None else now
    row = {"reason": why[:200], "at": now, "runId": receipt.get("runId"), "token": token()}

    def change(data: dict) -> None:
        for stale in [key for key, value in data.items() if not isinstance(value, dict)
                      or now - float(value.get("at") or 0) > KEEP_S]:
            del data[stale]
        data[f"{pr['number']}:{pr['headRefOid']}"] = row
    try:
        update_json(state / FILE, change)
    except (OSError, ValueError, TypeError):
        pass  # the room check before every claim still holds; this only spares a racing head


def holds(state: Path, pr: dict, room: dict, now: float) -> bool:
    """True while nothing material changed since this exact head's last no-work gate run."""
    try:
        row = json.loads((state / FILE).read_text()).get(f"{pr['number']}:{pr['headRefOid']}")
    except (OSError, ValueError, AttributeError):
        return False
    if not isinstance(row, dict):
        return False
    try:
        if now - float(row.get("at") or 0) >= RETRY_S:
            return False
    except (TypeError, ValueError):
        return False
    token = row.get("token")
    return token is None or room.get("token") is None or token == room.get("token")
