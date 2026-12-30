"""Escalation reconcile: `lane-fix-escalating` is consumed, never a dead drop.

2026-11-02: 64 open PRs carried `lane-fix-escalating`, 40 of them untouched for more than two days
(#23301, the chat-first Home, sat red from 10-26). `pr_is_terminal` treats the label as terminal, so
ordinary repair skips the PR, while only the exact lane named in `pendingEscalation` may pick it up.
49 of the 64 had no escalation state at all for their head (a new head generation reset the record but
the label stayed), and 15 waited on a lane with one seat. Nothing consumed either.

Every RECONCILE_S the dispatch tick reads the labeled PRs once and decides per PR (pure `disposition`):

- ``orphan``: no pending escalation and no escalation rung for this head, not surfaced. The label is a
  stale signal: remove it, and the PR is back in ordinary repair, where its `lane-fix-red` /
  `lane-fix-conflict` labels put it first.
- ``stale``: a pending escalation older than STALE_S, or one aimed at a lane that cannot run repairs
  (disabled, `repairs: false`, zero slots). Record a failed rung for that lane and drop the pending
  entry, so the ladder retries another lane and, when every lane is spent, surfaces to Summer through
  the existing Linear path (`_surface_exhausted`).
- ``idle``: escalation rungs exist for this head but none pending and the last is older than STALE_S.
  Remove the label so the escalation pass can plan the next rung.
- ``live`` / ``surfaced``: leave it.

Each applied action is journaled (`runs/escalation-reconcile.jsonl`) for detect/act timing.
"""
from __future__ import annotations

import json
import math
import os
import re
import time
from datetime import datetime
from pathlib import Path

import pr_events
import session_wip

LABEL = "lane-fix-escalating"
STALE_S = int(os.environ.get("LANES_ESCALATION_STALE_S", str(6 * 3600)))
RECONCILE_S = int(os.environ.get("LANES_ESCALATION_RECONCILE_S", "1800"))
SCHEMA = "jovie.escalation-reconcile/v1"
# PRs another agent owns right now (e.g. 2026-11-02 #23301, the chat-first Home): never reconciled.
HOLD_LABELS = pr_events.HOLD_LABELS | {"agent-owned", "do-not-ready", "do-not-merge", "queue-poison"}


def skipped() -> set[int]:
    return {int(x) for x in os.environ.get("LANES_ESCALATION_SKIP", "").replace(" ", "").split(",") if x.isdigit()}


def _timestamp(value: object) -> float | None:
    if type(value) in (int, float):
        return value if math.isfinite(value) else None
    if not isinstance(value, str):
        return None
    try:
        stamp = datetime.fromisoformat(value.replace("Z", "+00:00"))
        return stamp.timestamp() if stamp.tzinfo is not None else None
    except ValueError:
        return None


def _rows(record: dict, head: str) -> list[dict]:
    return [row for row in record.get("escalations") or []
            if head and isinstance(row, dict) and row.get("head") == head]


def _pending_for_head(record: dict, head: str) -> dict | None:
    pending = record.get("pendingEscalation")
    return pending if head and isinstance(pending, dict) and pending.get("head") == head else None


def progress_s(pr: dict, record: dict, now: float) -> tuple[float | None, str]:
    """Return current-head progress age and its source (or why it is unknown)."""
    head = pr.get("headRefOid")
    if not isinstance(head, str) or not re.fullmatch(r"[0-9a-f]{40}", head):
        return None, "head-unverified"
    commits = pr.get("commits")
    if not isinstance(commits, list):
        return None, "commits-unreadable"
    commit = next((row for row in commits if isinstance(row, dict) and row.get("oid") == head), None)
    if commits and commit is None:
        return None, "head-commit-mismatch"
    pending = _pending_for_head(record, head) or {}
    candidates = [(_timestamp((commit or {}).get("committedDate")), "head-commit"),
                  (_timestamp(pending.get("at")), "pending")]
    candidates.extend((_timestamp(row.get("at")), "rung") for row in _rows(record, head))
    at, source = max(((at, source) for at, source in candidates if at is not None),
                     key=lambda item: item[0], default=(None, "updatedAt"))
    if at is None:
        at = _timestamp(pr.get("updatedAt"))
    return (None, "progress-unavailable") if at is None else (now - at, source)


def lane_can_repair(providers: dict, lane: str | None, slots=None) -> bool:
    spec = providers.get(lane) if lane else None
    if not isinstance(spec, dict) or not spec.get("enabled", True) or spec.get("repairs") is False:
        return False
    return slots is None or slots(lane, spec.get("slots", 1)) > 0


def disposition(pr: dict, record: dict | None, providers: dict, now: float, slots=None) -> str:
    record = record if isinstance(record, dict) else {}
    head = pr.get("headRefOid") or ""
    labels = {label.lower() for label in pr_events.label_names(pr)}
    if record.get("escalated") or pr_events.PREFIX + pr_events.EXHAUSTED in labels:
        count = record.get("count")
        if type(count) is not int or count <= 0 or pr_events.same_generation(record, head):
            return "surfaced"
    if record.get("budgetSpentHead") == head:
        return "surfaced"
    pending = _pending_for_head(record, head)
    if pending is not None:
        at = _timestamp(pending.get("at"))
        if pending.get("lane") and not lane_can_repair(providers, pending["lane"], slots):
            return "stale"
        if at is not None and now - at >= STALE_S:
            return "stale"
        return "live"
    rows = _rows(record, head)
    if not rows:
        return "orphan"
    latest = max((at for row in rows if (at := _timestamp(row.get("at"))) is not None), default=None)
    return "idle" if latest is not None and now - latest >= STALE_S else "live"


def expire_pending(record: dict, now: float) -> dict:
    """The pending lane never ran it: a failed rung for that lane, so the ladder moves on."""
    entry = dict(record)
    pending = entry.pop("pendingEscalation", None) or {}
    rows = list(entry.get("escalations") or [])
    rows.append({"rung": "stale-escalation", "lane": pending.get("lane"), "cls": pending.get("cls") or "fixable-by-model",
                 "at": now, "head": pending.get("head"), "kind": "model", "topRung": bool(pending.get("topRung")),
                 "ok": False})
    entry["escalations"] = rows
    return entry


def product_rank(pr: dict) -> tuple:
    """Closest to product and revenue first: product surfaces, then features, then the rest; oldest first."""
    title = (pr.get("title") or "").lower()
    files = " ".join(f.get("path", "") for f in pr.get("files") or [] if isinstance(f, dict))
    product = any(key in title for key in ("home", "checkout", "pricing", "billing", "onboarding", "chat", "profile",
                                           "waitlist", "invite", "signup", "paywall", "activation")) \
        or "apps/web/app" in files
    feature = title.startswith(("feat", "fix")) and not title.startswith(("feat(lanes", "fix(lanes", "feat(ci", "fix(ci"))
    return (0 if product else 1 if feature else 2, pr.get("updatedAt") or "")


def reconcile(state: Path, prs: list[dict], providers: dict, *, update_attempts, remove_label, now: float | None = None,
              slots=None) -> dict:
    """Apply dispositions. `update_attempts(change)` mutates fix-attempts.json under the lanes' own writer;
    `remove_label(pr)` verifies the exact head before dropping the label. Returns the tick receipt."""
    now = time.time() if now is None else now
    path = state / "fix-attempts.json"
    try:
        attempts = json.loads(path.read_text())
    except (OSError, ValueError):
        return {"at": now, "error": "attempts-unreadable"}
    if not isinstance(attempts, dict):
        return {"at": now, "error": "attempts-unreadable"}
    receipt = {"at": now, "seen": len(prs), "orphan": [], "stale": [], "idle": [], "live": 0, "surfaced": 0, "errors": []}
    expire = {}
    skip = skipped()
    receipt["skipped"] = []

    def record_action(row: dict) -> None:
        receipt[row["disposition"]].append(row["pr"])
        try:
            _journal(state, row)
        except OSError as error:
            receipt["errors"].append(f"{row['pr']}:{type(error).__name__}")

    for pr in sorted(prs, key=product_rank):
        number = pr.get("number")
        labels = {label.lower() for label in pr_events.label_names(pr)}
        if (number in skip or labels & HOLD_LABELS or session_wip.parked(pr)
                or pr.get("isInMergeQueue") or pr.get("isCrossRepository")):
            receipt["skipped"].append(number)
            continue
        record = attempts.get(str(number), {})
        if not isinstance(record, dict):
            receipt["errors"].append(f"{number}:attempt-unreadable")
            continue
        if record.get("at") and not record.get("endedAt") and (
                type(record["at"]) not in (float, int) or not math.isfinite(record["at"])
                or pr_events.in_flight(record, {"headRefOid": record.get("sha")}, now)):
            receipt["skipped"].append(number)
            continue
        age, source = progress_s(pr, record, now)
        if age is None:
            receipt["errors"].append(f"{number}:{source}")
            continue
        if age < STALE_S:
            receipt["skipped"].append(number)
            continue
        kind = disposition(pr, record, providers, now, slots)
        if kind in ("live", "surfaced"):
            receipt[kind] += 1
            continue
        row = {"pr": number, "disposition": kind, "at": now, "head": pr["headRefOid"],
               "title": (pr.get("title") or "")[:120], "updatedAt": pr.get("updatedAt"),
               "progressAgeS": age, "progressSource": source}
        try:
            if kind == "stale":
                expire[str(number)] = (record, row)
            elif remove_label(pr) is False:
                receipt["errors"].append(f"{number}:label")
            else:
                record_action(row)
        except Exception as error:  # one PR never stops the rest
            receipt["errors"].append(f"{number}:{type(error).__name__}")
    if expire:
        applied = []

        def change(current: dict) -> None:
            for key, (record, row) in expire.items():
                if current.get(key) != record:
                    receipt["errors"].append(f"{key}:attempt-changed")
                    continue
                current[key] = expire_pending(record, now)
                applied.append(row)

        update_attempts(change)
        for row in applied:
            record_action(row)
    return receipt


def due(state: Path, now: float | None = None) -> bool:
    now = time.time() if now is None else now
    stamp = state / "escalation-reconcile.json"
    try:
        last = float(json.loads(stamp.read_text()).get("at") or 0)
    except (OSError, ValueError, AttributeError):
        last = 0.0
    return now - last >= RECONCILE_S


def stamp(state: Path, receipt: dict) -> None:
    tmp = state / "escalation-reconcile.json.tmp"
    tmp.write_text(json.dumps({**receipt, "schema": SCHEMA}, sort_keys=True))
    os.replace(tmp, state / "escalation-reconcile.json")


def _journal(state: Path, row: dict) -> None:
    runs = state / "runs"
    runs.mkdir(parents=True, exist_ok=True)
    with open(runs / "escalation-reconcile.jsonl", "a") as out:
        out.write(json.dumps({"schema": SCHEMA, **row}, sort_keys=True) + "\n")


def fetch_labeled(gh=None) -> list[dict] | None:
    """Every open PR carrying the label, one budgeted read."""
    if gh is None:
        from gh_budget import gh_call as gh
    result = gh(["pr", "list", "--repo", "JovieInc/Jovie", "--label", LABEL, "--state", "open", "--limit", "300",
                 "--json", "number,title,headRefOid,updatedAt,files,labels,commits,isDraft,body,isCrossRepository"], priority="repair")
    if result.returncode != 0:
        return None
    try:
        rows = json.loads(result.stdout)
    except ValueError:
        return None
    return rows if isinstance(rows, list) and all(isinstance(row, dict) for row in rows) else None


def remove_label_via(gh=None):
    if gh is None:
        from gh_budget import gh_call as gh

    def remove(pr: dict) -> bool:
        number = pr["number"]
        read = gh(["api", "graphql", "-f", f"query={pr_events.RETIREMENT_QUERY}",
                   "-F", "owner=JovieInc", "-F", "name=Jovie", "-F", f"number={number}"], priority="repair")
        try:
            data = json.loads(read.stdout) if read.returncode == 0 else {}
            live = data["data"]["repository"]["pullRequest"]
            labels = {item["name"].lower() for item in live["labels"]["nodes"]}
            if (data.get("errors") or live["labels"]["pageInfo"]["hasNextPage"] is not False
                    or live["number"] != number or live["state"] != "OPEN" or live["headRefOid"] != pr["headRefOid"]
                    or live["isCrossRepository"] is not False or live["isInMergeQueue"] is not False
                    or labels & HOLD_LABELS or labels != {label.lower() for label in pr_events.label_names(pr)}):
                return False
        except (ValueError, TypeError, KeyError, AttributeError):
            return False
        return gh(["api", "-X", "DELETE", f"repos/JovieInc/Jovie/issues/{number}/labels/{LABEL}"],
                  priority="repair").returncode == 0
    return remove
