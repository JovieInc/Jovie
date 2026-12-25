"""Which open PRs count toward a producer whose one branch prefix many sessions share.

`perSession` producers (`claude/`) are counted through a marker search in pr_wip.py.
`threadCaps` producers (`capy/`, JOV-17878) are counted from the open-PR bodies already read:
one thread's PRs against `perThread`, PRs with no valid thread marker together against
`unmarked`, and every unheld PR against `overall`. A thread id is self-reported, so a missing,
malformed or ambiguous one joins the shared unmarked count instead of getting its own room.
A draft parked on purpose takes no lane, so it counts toward `overall` only.
"""
from __future__ import annotations

import re

SESSION_MARKER = "<!-- agent-session: {session} -->"
MARKER_RE = re.compile(r"<!--\s*agent-session:\s*(\S+)\s*-->")
PARK_RE = re.compile(r"<!--\s*jovie-auto-ready:\s*park\s*-->", re.I)  # scripts/lib/auto-ready-provenance.mjs


def session_cap(policy: dict) -> int | None:
    value = (policy or {}).get("perSessionCap")
    return None if value is None else max(1, int(value))


def per_session(producer: str, policy: dict) -> bool:
    return producer in set((policy or {}).get("perSession") or [])


def thread_rule(producer: str, policy: dict) -> dict | None:
    return ((policy or {}).get("threadCaps") or {}).get(producer)


def valid_thread(value: str | None, rule: dict) -> str | None:
    return value if value and re.fullmatch(rule["idPattern"], value) else None


def thread_of(pr: dict, rule: dict) -> str | None:
    markers = set(MARKER_RE.findall(pr.get("body") or ""))
    return valid_thread(markers.pop(), rule) if len(markers) == 1 else None


def parked(pr: dict) -> bool:
    return bool(pr.get("isDraft")) and bool(PARK_RE.search(pr.get("body") or ""))


def thread_scope(mine: list[dict] | None, session: str | None, rule: dict) -> tuple[str, int, list[dict] | None]:
    """The count that decides this opener: (scope, cap, PRs counted). The overall limit wins."""
    thread = valid_thread(session, rule)
    scope, cap = ("thread", int(rule["perThread"])) if thread else ("unmarked", int(rule["unmarked"]))
    if mine is None:
        return scope, cap, None
    if len(mine) >= int(rule["overall"]):
        return "producer", int(rule["overall"]), mine
    return scope, cap, [pr for pr in mine if not parked(pr) and thread_of(pr, rule) == thread]
