"""Linear-key claims for pr-open admission (JOV-17473, JOV-INV-052).

44 PRs closed as superseded or duplicate in a month and 123 Linear keys had more than one PR
(2026-12-17 doctrine audit). A new PR names the Linear issue it delivers, and that key is a claim
in JOV-17144 admission: one open PR per key. A stack shares its root's key. Producers listed in
`linearKeyExemptProducers` open machine work with no issue and only skip naming one.
"""
from __future__ import annotations

import re

LINEAR_KEY = re.compile(r"(?<![A-Za-z0-9])((?:JOV|LYB|SYM)-[1-9]\d*)(?![A-Za-z0-9])", re.IGNORECASE)
LINEAR_CLAIM_MARKER = re.compile(r"<!-- linear-claim-key: ((?:JOV|LYB|SYM)-[1-9]\d*) -->", re.IGNORECASE)
REFUSED = ("linear-key-required", "linear-key-conflict")


def linear_key_of(pr: dict) -> str | None:
    """The Linear key an open PR holds: its claim marker, else its branch, else its title. A key
    only mentioned in prose is a reference, not a claim."""
    for pattern, text in ((LINEAR_CLAIM_MARKER, pr.get("body")), (LINEAR_KEY, pr.get("headRefName")),
                          (LINEAR_KEY, pr.get("title"))):
        found = pattern.search(str(text or ""))
        if found:
            return found.group(1).upper()
    return None


def stack_ancestors(prs: list[dict], base: str | None) -> set[str]:
    """Branches a PR on `base` stacks on: its base, that PR's base, and so on."""
    heads = {pr.get("headRefName"): pr.get("baseRefName") for pr in prs}
    chain: set[str] = set()
    while base and base in heads and base not in chain:
        chain.add(base)
        base = heads[base]
    return chain


def holders(prs: list[dict], key: str, branch: str | None = None, base: str | None = None) -> list[int]:
    """Open PRs already holding `key`, oldest first: never this branch nor the stack it belongs to."""
    own = {branch, *stack_ancestors(prs, base)}
    rows = [pr for pr in prs if linear_key_of(pr) == key and pr.get("headRefName") not in own
            and not (branch and branch in stack_ancestors(prs, pr.get("baseRefName")))]
    return [int(pr["number"]) for pr in sorted(rows, key=lambda pr: str(pr.get("createdAt") or ""))]


def refusal(prs: list[dict] | None, producer: str, policy: dict, key: str | None,
            branch: str | None = None, base: str | None = None) -> dict | None:
    """The admission refusal for this key, else None."""
    if not key:
        if producer in set((policy or {}).get("linearKeyExemptProducers") or []):
            return None
        return {"allowed": False, "reason": "linear-key-required",
                "nextAction": "name the Linear issue in the branch or title (e.g. JOV-123), or pass --linear-key"}
    if prs is None:
        return {"allowed": False, "reason": "linear-key-unverified",
                "nextAction": "the open-PR inventory was unreadable; retry once GitHub answers"}
    found = holders(prs, key, branch, base)
    if found:
        return {"allowed": False, "reason": "linear-key-conflict", "landFirst": found[:10],
                "nextAction": "land, repair or hand off the open PR on this Linear key instead of opening another"}
    return None


def inventory(read, key: str | None, fallback):
    """A keyed admission keeps an empty inventory as a real list; others use `fallback(read)`."""
    if not key:
        return fallback(read)
    try:
        return read()
    except Exception:  # noqa: BLE001
        return None
