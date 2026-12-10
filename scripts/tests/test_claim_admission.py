"""Claim-key admission doctor and live-seat budgets (JOV-17144)."""
from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path

LANES = Path(__file__).resolve().parents[1] / "lanes"
sys.path.insert(0, str(LANES))
import claim_admission as ca  # noqa: E402
import lane_claim_key as lck  # noqa: E402

NOW = 1_793_500_000.0
STALE = NOW - ca.TODO_WAIT_S - 60


class ClaimAdmission(unittest.TestCase):
    def test_live_idle_seats_from_autoscale(self):
        with tempfile.TemporaryDirectory() as d:
            state = Path(d)
            (state / "autoscale.json").write_text(json.dumps({
                "lanes": {"codex": {"intakeEffective": 5, "running": 2}},
            }))
            self.assertEqual(ca.live_idle_seats(state), 3)

    def test_doctor_alerts_stale_marketing_todo_with_idle_seats(self):
        with tempfile.TemporaryDirectory() as d:
            state = Path(d)
            (state / "autoscale.json").write_text(json.dumps({
                "lanes": {"codex": {"intakeEffective": 4, "running": 1}},
            }))
            (state / "linear").mkdir()
            from datetime import datetime, timezone
            updated = datetime.fromtimestamp(STALE, tz=timezone.utc).isoformat().replace("+00:00", "Z")
            mirror = {"syncedAt": NOW, "issues": {"id-1": {
                "id": "id-1", "identifier": "JOV-9", "state": "Todo", "title": "Homepage",
                "description": "", "labels": ["priority:marketing"], "updatedAt": updated,
            }}}
            (state / "linear" / "JOV-mirror.json").write_text(json.dumps(mirror))
            block = ca.observe(state, NOW)
            self.assertEqual(block["idleSeats"], 3)
            self.assertEqual(len(block["staleTodoNoHolder"]), 1)
            alerts = ca.alerts(block)
            self.assertIn("claim-admission", alerts)

    def test_holder_blocks_second_issue_on_same_claim_key(self):
        from datetime import datetime, timezone
        updated = datetime.fromtimestamp(NOW, tz=timezone.utc).isoformat().replace("+00:00", "Z")
        a = {"id": "a", "identifier": "JOV-1", "state": "Todo", "title": "Home", "description": "",
             "labels": ["priority:marketing"], "updatedAt": updated}
        b = {"id": "b", "identifier": "JOV-2", "state": "Backlog", "title": "Home 2", "description": "",
             "labels": ["priority:marketing"], "updatedAt": updated}
        holders = ca.active_holders([a, b], now=NOW)
        key = lck.issue_claim_key(a)
        self.assertFalse(ca.holder_free(key, b["identifier"], holders))

    def test_doctor_alerts_count_cap_publication_on_marketing_path(self):
        row = {"cmd": "wip-admission", "at": NOW - 10, "allowed": False, "reason": "wip-cap",
               "claimKeyPath": "apps/web/components/homepage/HeroBand.tsx"}
        caps = ca.count_cap_publications([row])
        self.assertEqual(len(caps), 1)
        alerts = ca.alerts({"idleSeats": 0, "staleTodoNoHolder": [], "countCapPublications": caps})
        self.assertIn("wip-cap", alerts["claim-admission"])


if __name__ == "__main__":
    unittest.main()