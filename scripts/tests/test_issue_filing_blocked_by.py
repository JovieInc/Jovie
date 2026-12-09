"""Issue filing slices and blocked-by hygiene (JOV-17145)."""
from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path

LANES = Path(__file__).resolve().parents[1] / "lanes"
sys.path.insert(0, str(LANES))
import binding_refill as br  # noqa: E402
import blocked_by_hygiene as hygiene  # noqa: E402
import issue_filing_slices as slices  # noqa: E402
import linear_sync as ls  # noqa: E402

BODY = "## Acceptance\n- [ ] done\n" + "x" * 220


def row(ident, state="Backlog", description=BODY, blocked_by=None):
    return {"id": f"id-{ident}", "identifier": ident, "title": "t", "description": description,
            "priority": 3, "createdAt": "2026-10-01T00:00:00.000Z", "updatedAt": "2026-10-20T00:00:00.000Z",
            "state": state, "stateType": "backlog", "parentId": None, "labels": ["agent-ready"],
            "labelsComplete": True, "blockedBy": blocked_by or [], "blockedByRelations": []}


class SliceRulesTests(unittest.TestCase):
    def test_prose_wait_requires_relation(self):
        r = row("JOV-2", description=BODY + "\nStarts after JOV-1 merges.\n")
        hit = slices.prose_wait_without_relation(r)
        self.assertEqual(hit["missingRelations"], ["JOV-1"])
        r["blockedBy"] = ["JOV-1"]
        self.assertIsNone(slices.prose_wait_without_relation(r))

    def test_refill_waits_on_relation_not_prose(self):
        rows = [row("JOV-1"), row("JOV-2", description=BODY + "\nBlocked by JOV-1.\n")]
        picked, skipped = br.select(rows, 5)
        self.assertEqual([r["identifier"] for r in picked], ["JOV-1", "JOV-2"])
        rows[1]["blockedBy"] = ["JOV-1"]
        picked2, skipped2 = br.select(rows, 5)
        self.assertEqual(skipped2.get("JOV-2"), "blocked-by:JOV-1")
        self.assertEqual(len(picked2), 1)


class HygieneScanTests(unittest.TestCase):
    def test_scan_finds_prose_and_stale(self):
        with tempfile.TemporaryDirectory() as tmp:
            state = Path(tmp)
            mirror = {"schema": ls.MIRROR, "syncedAt": 1.0, "issues": {
                row("JOV-1", state="Done")["id"]: row("JOV-1", state="Done"),
                row("JOV-2", state="Todo", description=BODY + "\nWait until JOV-9 lands.\n")["id"]:
                    row("JOV-2", state="Todo", description=BODY + "\nWait until JOV-9 lands.\n"),
                row("JOV-3", state="Backlog", blocked_by=["JOV-1"])["id"]:
                    dict(row("JOV-3", blocked_by=["JOV-1"]),
                         blockedByRelations=[{"relationId": "rel-1", "identifier": "JOV-1", "state": "Done"}]),
            }}
            path = ls.mirror_path(state, "JOV")
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(json.dumps(mirror))
            report = hygiene.scan(state, teams=("JOV",))
            self.assertEqual(report["counts"]["prose"], 1)
            self.assertEqual(report["counts"]["stale"], 1)


if __name__ == "__main__":
    unittest.main()