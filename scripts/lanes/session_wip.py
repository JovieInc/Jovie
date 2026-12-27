"""Which open PRs count toward a producer whose one branch prefix many sessions share.

`perSession` producers (`claude/`) are counted through a marker search in pr_wip.py.
`threadCaps` producers (`capy/`, JOV-17878) are counted from the open-PR bodies already read:
one thread's PRs against `perThread`, PRs with no valid thread marker together against
`unmarked`, and every unheld PR against `overall`. A thread id is self-reported, so a missing,
malformed or ambiguous one joins the shared unmarked count instead of getting its own room.
A draft parked on purpose takes no lane, so it counts toward `overall` only.

A stack is one piece of work and counts once in every scope (JOV-17568): a PR whose base is the
branch of another open PR is a layer. Opening a layer on a stack that is already counted adds
nothing, so a full count refuses new work and never the rest of a stack.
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


def thread_scope(mine: list[dict] | None, session: str | None, rule: dict,
                 prs: list[dict] | None = None) -> tuple[str, int, list[dict] | None]:
    """The count that decides this opener: (scope, cap, PRs counted). The overall limit wins."""
    thread = valid_thread(session, rule)
    scope, cap = ("thread", int(rule["perThread"])) if thread else ("unmarked", int(rule["unmarked"]))
    if mine is None:
        return scope, cap, None
    if len(stacks_once(mine, prs, None)[0]) >= int(rule["overall"]):
        return "producer", int(rule["overall"]), mine
    return scope, cap, [pr for pr in mine if not parked(pr) and thread_of(pr, rule) == thread]


def layers_of(prs: list[dict] | None) -> set[int]:
    """Numbers of the PRs that sit on another open PR's branch; the root is not one of them."""
    heads = {pr.get("headRefName") for pr in prs or []} - {None, "main"}
    return {pr["number"] for pr in prs or [] if pr.get("baseRefName") in heads
            and pr.get("baseRefName") != pr.get("headRefName")}


def stacks_once(counted: list[dict] | None, prs: list[dict] | None, base: str | None) -> tuple[list[dict] | None, bool]:
    """(PRs that count, whether a new PR on `base` joins a stack already counted).

    A layer leaves the count only while the root of its stack is counted too, so a stack is never
    free: a layer on someone else's or a held root counts as its own work. Without the open-PR
    inventory nothing is known about stacks, so every PR counts."""
    if counted is None or prs is None:
        return counted, False
    by_head = {pr.get("headRefName"): pr for pr in prs}
    layers, mine = layers_of(prs), {pr["number"] for pr in counted}

    def root(pr: dict) -> int:
        seen = set()
        while pr["number"] in layers and pr["number"] not in seen:
            seen.add(pr["number"])
            pr = by_head[pr["baseRefName"]]
        return pr["number"]

    known = {pr["number"]: pr for pr in prs}
    kept = [pr for pr in counted if pr["number"] not in known or pr["number"] not in layers
            or root(known[pr["number"]]) not in mine]
    parent = by_head.get(base) if base and base != "main" else None
    return kept, parent is not None and root(parent) in mine
