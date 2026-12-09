"""Shared rules for shippable slices and Linear blockedBy relations (JOV-17145)."""
from __future__ import annotations

import re

# Waits that must be modeled as blockedBy, not prose (detector + triage).
PROSE_WAIT = re.compile(
    r"(?is)"
    r"(?:\bstarts?\s+after\b|\bstart\s+after\b|\bwait\s+until\b|\bstarts?\s+when\b|"
    r"\bonce\b[^\n]{0,160}?\bmerges?\b|\bwait\s+for\b[^\n]{0,80}?\b(?:merge|land|ship)\b)"
)
IDENT = re.compile(r"\b([A-Z]{2,5}-\d+)\b")
NPM_WAIT = re.compile(r"(?i)jovie\s+link\s+live\s+on\s+npm|@jovie/cli[^\n]{0,80}?\bnpm\b")
PR_REF = re.compile(r"(?i)(?:JovieInc/Jovie|github\.com/JovieInc/Jovie)?#(\d+)\b")

FILING_RULE = (
    "Write each design or marketing issue as one shippable slice keyed by route+section. "
    "When a step truly needs another issue's files or output, split that step into its own thin "
    "sub-issue and set blockedBy on it. State the shared file in the description."
)

SCAN_STATES = frozenset({"Todo", "Backlog"})


def blocked_by_identifiers(row: dict) -> list[str]:
    values = row.get("blockedBy")
    if not isinstance(values, list):
        return []
    return sorted({item for item in values if isinstance(item, str) and IDENT.fullmatch(item)})


def blocked_by_relations(row: dict) -> list[dict]:
    rows = row.get("blockedByRelations")
    if not isinstance(rows, list):
        return []
    out = []
    for item in rows:
        if not isinstance(item, dict):
            continue
        ident = item.get("identifier")
        rel_id = item.get("relationId")
        if isinstance(ident, str) and isinstance(rel_id, str):
            out.append({"relationId": rel_id, "identifier": ident, "state": item.get("state")})
    return out


def prose_wait_identifiers(description: str) -> list[str]:
    if not PROSE_WAIT.search(description or ""):
        return []
    return sorted(set(IDENT.findall(description or "")))


def open_blocked_by(row: dict, open_identifiers: set[str]) -> list[str]:
    """Blockers still open in the mirror (non-terminal issues present in the cohort)."""
    return [ident for ident in blocked_by_identifiers(row)
            if ident in open_identifiers and ident != row.get("identifier")]


def prose_wait_without_relation(row: dict) -> dict | None:
    description = row.get("description") or ""
    prose_ids = prose_wait_identifiers(description)
    if not prose_ids:
        return None
    related = set(blocked_by_identifiers(row))
    missing = [ident for ident in prose_ids if ident not in related and ident != row.get("identifier")]
    if not missing:
        return None
    return {"identifier": row.get("identifier"), "kind": "prose-without-relation", "proseIds": prose_ids,
            "missingRelations": missing}


def stale_blocked_by(row: dict, by_identifier: dict[str, dict]) -> list[dict]:
    """Relations whose blocker is terminal, or absent from the open mirror."""
    stale = []
    for rel in blocked_by_relations(row):
        ident = rel["identifier"]
        blocker = by_identifier.get(ident)
        if blocker is None:
            stale.append({**rel, "reason": "blocker-not-open"})
            continue
        state = blocker.get("state") or ""
        state_type = blocker.get("stateType") or ""
        if state in ("Done", "Canceled", "Duplicate", "Cancelled") or state_type in ("completed", "canceled"):
            stale.append({**rel, "reason": f"blocker-{state or state_type}"})
    return stale


def pr_numbers_awaiting_merge(description: str) -> list[int]:
    if not PROSE_WAIT.search(description or ""):
        return []
    numbers = []
    for match in PR_REF.finditer(description or ""):
        try:
            numbers.append(int(match.group(1)))
        except (TypeError, ValueError):
            pass
    return sorted(set(numbers))


def mentions_npm_gate(description: str) -> bool:
    return bool(NPM_WAIT.search(description or ""))