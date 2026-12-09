#!/usr/bin/env python3
"""Detect prose sequencing waits and stale blockedBy relations; clear stale edges (JOV-17145)."""
from __future__ import annotations

import argparse
import json
import os
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import issue_filing_slices as slices  # noqa: E402
import linear_sync as ls  # noqa: E402
from atomic_state import atomic_write_text  # noqa: E402

SCHEMA = "jovie-blocked-by-hygiene/v1"
COMMENT_MARKER = "<!-- blocked-by-hygiene:"
REPORT_NAME = "blocked-by-hygiene.json"
RELATION_DELETE = "mutation($id:String!){issueRelationDelete(id:$id){success}}"


def _read_json(path: Path) -> dict:
    try:
        data = json.loads(path.read_text())
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def _rows(state: Path, teams: tuple[str, ...]) -> tuple[list[dict], dict[str, dict]]:
    rows, by_ident = [], {}
    for team in teams:
        mirror = ls.read_mirror(state, team)
        for row in (mirror.get("issues") or {}).values():
            rows.append(row)
            if isinstance(row.get("identifier"), str):
                by_ident[row["identifier"]] = row
    return rows, by_ident


def scan(state: Path, teams: tuple[str, ...] = ls.TEAMS) -> dict:
    rows, by_ident = _rows(state, teams)
    prose_offenders, stale_offenders = [], []
    for row in rows:
        if row.get("state") not in slices.SCAN_STATES:
            continue
        hit = slices.prose_wait_without_relation(row)
        if hit:
            prose_offenders.append(hit)
        for rel in slices.stale_blocked_by(row, by_ident):
            stale_offenders.append({"issue": row.get("identifier"), "issueId": row.get("id"), **rel})
    return {"schema": SCHEMA, "at": time.time(), "proseWithoutRelation": prose_offenders,
            "staleBlockedBy": stale_offenders,
            "counts": {"prose": len(prose_offenders), "stale": len(stale_offenders)}}


def _comment_body(report: dict) -> str:
    lines = [f"{COMMENT_MARKER}summary -->", "Symphony lanes doctor: issue-filing blockedBy hygiene.",
             f"Prose waits without blockedBy: {report['counts']['prose']}.",
             f"Stale blockedBy relations: {report['counts']['stale']}."]
    if report["proseWithoutRelation"]:
        lines.append("\n### Prose without relation")
        for item in report["proseWithoutRelation"][:40]:
            missing = ", ".join(item.get("missingRelations") or [])
            lines.append(f"- {item['identifier']}: missing blockedBy for {missing}")
    if report["staleBlockedBy"]:
        lines.append("\n### Stale blockedBy (auto-cleared this run)")
        for item in report["staleBlockedBy"][:40]:
            lines.append(f"- {item['issue']} blocked by {item['identifier']} ({item.get('reason')})")
    if report["counts"]["prose"] > 40 or report["counts"]["stale"] > 40:
        lines.append("\n(list truncated; see local receipt under linear/blocked-by-hygiene.json)")
    return "\n".join(lines)


def apply(state: Path, linear, report: dict, *, dry_run: bool = False) -> dict:
    """Clear stale relations and post one aggregated hygiene comment."""
    cleared, errors = [], []
    for item in report.get("staleBlockedBy") or []:
        rel_id = item.get("relationId")
        if not rel_id:
            continue
        if dry_run:
            cleared.append({"relationId": rel_id, "dryRun": True})
            continue
        try:
            result = (linear.gql(RELATION_DELETE, {"id": rel_id}) or {}).get("issueRelationDelete") or {}
            if result.get("success") is True:
                cleared.append({"relationId": rel_id, "issue": item.get("issue")})
            else:
                errors.append({"relationId": rel_id, "error": "delete-not-confirmed"})
        except Exception as error:  # noqa: BLE001
            errors.append({"relationId": rel_id, "error": f"{type(error).__name__}: {error}"[:120]})

    comment_key = None
    body = _comment_body(report)
    if not dry_run and linear is not None and (report["counts"]["prose"] or report["counts"]["stale"] or cleared):
        target = os.environ.get("BLOCKED_BY_HYGIENE_ISSUE_ID")
        if target:
            comment_key = ls.enqueue(state, "comment", target, body=body)
    receipt = {**report, "cleared": cleared, "errors": errors, "commentKey": comment_key, "dryRun": dry_run}
    path = state / "linear" / REPORT_NAME
    path.parent.mkdir(parents=True, exist_ok=True)
    atomic_write_text(path, json.dumps(receipt, indent=1) + "\n")
    return receipt


def tick(state: Path, linear=None, *, dry_run: bool = False, teams: tuple[str, ...] = ls.TEAMS) -> dict:
    report = scan(state, teams)
    return apply(state, linear, report, dry_run=dry_run)


def attach_doctor_result(host, tracker, result: dict) -> None:
    if os.environ.get("LANES_SELFTEST"):
        return
    try:
        linear = getattr(tracker, "linear", None)
        result["blockedByHygiene"] = tick(
            host.state, linear, dry_run=linear is None or not os.environ.get("BLOCKED_BY_HYGIENE_ISSUE_ID"))
    except Exception as error:  # noqa: BLE001
        result["blockedByHygiene"] = {"error": f"{type(error).__name__}: {error}"[:120]}


def main(argv: list[str] | None = None) -> int:
  parser = argparse.ArgumentParser(description=__doc__)
  parser.add_argument("command", nargs="?", default="run", choices=("run", "scan"))
  parser.add_argument("--dry-run", action="store_true")
  parser.add_argument("--state", default=os.environ.get("LANES_STATE") or str(Path.home() / ".local/state/jovie-lanes"))
  args = parser.parse_args(argv)
  state = Path(args.state)
  if args.command == "scan":
    print(json.dumps(scan(state), indent=1))
    return 0
  print(json.dumps(tick(state, linear=None, dry_run=True if args.dry_run else False), indent=1))
  return 0


if __name__ == "__main__":
  raise SystemExit(main())