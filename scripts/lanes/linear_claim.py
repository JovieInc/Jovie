"""Linear-key claims for pr-open admission (JOV-17473, JOV-INV-052).

44 PRs closed as superseded or duplicate in a month and 123 Linear keys had more than one PR
(2026-12-17 doctrine audit). A new PR names the Linear issue it delivers, and that key is a claim
in JOV-17144 admission: one open PR per key. A stack shares its root's key. Producers listed in
`linearKeyExemptProducers` open machine work with no issue and only skip naming one.

The holder read is its own light inventory: the shared open-PR query carries every PR body and
GitHub times it out past the first page (2026-12-17: page two of 100 returned an HTML error, so
admission silently saw no PRs). Branches and titles come from a body-free query; claim markers
come from one search for the key, whose items carry their bodies.

api-budget: github-user-graphql 12/hr - pr-open admit and recheck, one light open-PR read (<=3 pages) plus one newest-30 read each
api-budget: github-search 12/hr - pr-open admit and recheck, one search each per keyed publication
api-budget: github-user-core 12/hr - pr-open admit and recheck, only when a GraphQL read fails: one REST open-PR list (<=3 pages)

Some cloud sessions are refused GitHub GraphQL outright, so every keyed publication deferred there.
When either GraphQL read fails, the REST pull list stands in for both: it carries branches, titles
and every body. The search still runs. If the REST list fails too, or fills all its pages, the
inventory is unknown and the publication defers, exactly as before.
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

LINEAR_KEY = re.compile(r"(?<![A-Za-z0-9])((?:JOV|LYB|SYM)-[1-9]\d*)(?![A-Za-z0-9])", re.IGNORECASE)
LINEAR_CLAIM_MARKER = re.compile(r"<!-- linear-claim-key: ((?:JOV|LYB|SYM)-[1-9]\d*) -->", re.IGNORECASE)
REFUSED = ("linear-key-required", "linear-key-conflict")
REPO_OWNER, REPO_NAME = "JovieInc", "Jovie"
LIGHT_QUERY = ("query($endCursor:String){repository(owner:\"%s\",name:\"%s\"){pullRequests(states:OPEN,first:100,"
               "after:$endCursor){pageInfo{hasNextPage endCursor} nodes{number title headRefName baseRefName createdAt}}}}"
               % (REPO_OWNER, REPO_NAME))
# The newest open PRs with their bodies: search indexes a new PR's body late, so a PR whose key is
# only in its claim marker was invisible to the search for a while (pr-admission.tla.ts search-lag).
# A racing PR is by definition among the newest, so this read covers the lag window.
RECENT_LIMIT = 30
RECENT_QUERY = (f'query{{repository(owner:"{REPO_OWNER}",name:"{REPO_NAME}"){{pullRequests(states:OPEN,'
                f"first:{RECENT_LIMIT},orderBy:{{field:CREATED_AT,direction:DESC}}){{nodes{{number body}}}}}}}}")

# REST fallback: the open pull list, newest first, with the fields the light query and the recent
# bodies read give. A third full page means more PRs than one read covers: unknown, not empty.
REST_PAGE_SIZE = 100
REST_MAX_PAGES = 3
REST_JQ = (".[] | {number, title, headRefName: .head.ref, baseRefName: .base.ref, "
           "createdAt: .created_at, body} | tojson")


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


def duplicate_of(prs: list[dict], key: str, number: int, branch: str | None = None,
                 base: str | None = None) -> int | None:
    """After PR `number` is created: the lowest-numbered other open PR holding `key`, if it is
    older than `number`. Admission reads, then `gh pr create` acts, so two publications that both
    read no holder both create; each re-reads after creating and the higher number closes itself.
    PR numbers are assigned once, in order, so every racer picks the same survivor."""
    earlier = [held for held in holders(prs, key, branch, base) if held < int(number)]
    return min(earlier) if earlier else None


def refusal(producer: str, policy: dict, key: str | None, branch: str | None = None, base: str | None = None,
            prs: list[dict] | None = None) -> dict | None:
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


def _rows(result) -> list[dict] | None:
    if result.get("code") != 0:
        return None
    try:
        return [json.loads(line) for line in (result.get("stdout") or "").split("\n") if line.strip()]
    except ValueError:
        return None


def holder_inventory(key: str, run_gh=None) -> list[dict] | None:
    """Open PRs that could hold `key`: all branches and titles, plus bodies of the PRs a search
    for the key finds and of the newest open PRs (the search index lags). None when any read
    fails, which defers the publication."""
    if run_gh is None:
        sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
        from apiclient import run_gh  # noqa: PLC0415  (the one client layer)
    light = _rows(run_gh(["api", "graphql", "--paginate", "-f", f"query={LIGHT_QUERY}",
                          "--jq", ".data.repository.pullRequests.nodes[] | tojson"], priority="report"))
    found = _rows(run_gh(["api", "-X", "GET", "search/issues", "-f",
                          f'q=repo:{REPO_OWNER}/{REPO_NAME} is:pr is:open "{key}"',
                          "--jq", ".items[] | {number, body} | tojson"], priority="report"))
    recent = None if light is None else _rows(run_gh(
        ["api", "graphql", "-f", f"query={RECENT_QUERY}",
         "--jq", ".data.repository.pullRequests.nodes[] | tojson"], priority="report"))
    if light is None or recent is None:
        light = rest_inventory(run_gh)
        recent = light
    if light is None or found is None or recent is None:
        return None
    bodies = {row.get("number"): row.get("body") for row in recent if row.get("body")}
    bodies.update({row.get("number"): row.get("body") for row in found if row.get("body")})
    return [{**row, "body": bodies.get(row.get("number"))} for row in light]


def rest_inventory(run_gh) -> list[dict] | None:
    """Every open PR from the REST pull list, with bodies: the stand-in when GraphQL is refused.
    None when a page fails or the last allowed page is full, so the caller still defers."""
    rows: list[dict] = []
    for page in range(1, REST_MAX_PAGES + 1):
        batch = _rows(run_gh(["api", "-X", "GET", f"repos/{REPO_OWNER}/{REPO_NAME}/pulls",
                              "-f", "state=open", "-f", f"per_page={REST_PAGE_SIZE}", "-f", f"page={page}",
                              "--jq", REST_JQ], priority="report"))
        if batch is None:
            return None
        rows.extend(batch)
        if len(batch) < REST_PAGE_SIZE:
            return rows
    return None


def context(key: str | None, branch: str | None, base: str | None, read=None) -> dict:
    """The `linear` admission argument: the key, where it publishes, and the holders read."""
    return {"key": key, "branch": branch, "base": base, "prs": (read or holder_inventory)(key) if key else []}
