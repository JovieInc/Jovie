import json
import sys
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lanes"))
import open_pr_cap_metric as M  # noqa: E402
import shipping_scale_gate as G  # noqa: E402
import throughput_sentinel as S  # noqa: E402

NOW = 1_800_000_000.0


def iso(ago: float) -> str:
    return datetime.fromtimestamp(NOW - ago, timezone.utc).isoformat().replace("+00:00", "Z")


class OpenPrCapMetricTest(unittest.TestCase):
    def test_binding_carries_its_start_across_refreshes_and_resets_below_cap(self):
        first = M.metric(None, 20, 1, 4, 2, NOW)
        self.assertEqual((first["binding"], first["bindingSince"], first["blocks24h"]), (True, NOW, 3), "flagged PRs are not enforced blocks")
        later = M.metric(first, 25, 0, 0, 0, NOW + 600)
        self.assertEqual(later["bindingSince"], NOW)
        below = M.metric(later, 19, 0, 0, 0, NOW + 1200)
        self.assertEqual((below["binding"], below["bindingSince"]), (False, None))
        unknown = M.metric(below, None, None, None, None, NOW)
        self.assertEqual((unknown["nonDraft"], unknown["binding"], unknown["blocks24h"]), (None, False, None))

    def test_pr_open_blocks_counts_only_refusals_in_the_last_day(self):
        with tempfile.TemporaryDirectory() as tmp:
            log = Path(tmp) / "pr-open.jsonl"
            rows = [{"at": iso(60), "cmd": "open-pr-cap", "allowed": False},
                    {"at": iso(3600), "cmd": "open-pr-cap", "allowed": False},
                    {"at": iso(90000), "cmd": "open-pr-cap", "allowed": False},
                    {"at": iso(60), "cmd": "open-pr-cap", "allowed": True},
                    {"at": iso(60), "cmd": "wip-admission", "allowed": False}]
            log.write_text("\n".join(json.dumps(r) for r in rows) + "\nnot json\n")
            self.assertEqual(M.pr_open_blocks(NOW, log), 2)
            self.assertEqual(M.pr_open_blocks(NOW, Path(tmp) / "missing.jsonl"), 0)

    def test_alerts_after_twelve_hours_binding_or_twenty_blocks_a_day(self):
        row = M.metric({"binding": True, "bindingSince": NOW - 13 * 3600}, 30, 5, 0, 4, NOW)
        self.assertEqual(set(M.alerts(row, NOW)), {"open-pr-cap-binding"})
        self.assertIn("30 non-draft open PRs", M.alerts(row, NOW)["open-pr-cap-binding"])
        busy = M.metric(None, 21, 15, 0, 5, NOW)
        self.assertEqual(set(M.alerts(busy, NOW)), {"open-pr-cap-blocks"})
        self.assertEqual(M.alerts(M.metric(None, 21, 1, 0, 1, NOW), NOW), {})

    def test_flagged_but_not_redrafted_is_reported_apart_and_alerts(self):
        row = M.metric(None, 30, 0, 3, 0, NOW)
        self.assertEqual((row["blocks24h"], row["backstopFlagged24h"]), (0, 3))
        self.assertIn("flagged but NOT redrafted 24 h: 3 (detection only, not enforcement)", M.readout_line(row))
        self.assertIn("enforced blocks 24 h: 0", M.readout_line(row))
        self.assertEqual(set(M.alerts(row, NOW)), {"open-pr-cap-not-enforced"})
        self.assertEqual(M.alerts(row, NOW + 7200), {}, "a stale readout never alerts")

    def test_gate_refresh_publishes_the_row_and_sentinel_routes_its_alert(self):
        with tempfile.TemporaryDirectory() as tmp:
            obs = {"openNonDraft": 38, "capRedrafted": 22, "capFlagged": 2, "queueHead": {}, "mergeGroupRuns": [], "prs": []}
            state = G.refresh(tmp, NOW, observe=lambda now: obs, pr_open_blocks=lambda now: 3)
            self.assertEqual(state["openPrCap"]["blocks24h"], 25)
            self.assertEqual(G.public_block(tmp, NOW)["openPrCap"]["nonDraft"], 38)
            self.assertIn("Open-PR cap: BINDING, 38 non-draft open PRs (cap 20)", G.readout(state))
            row = M.read_row(tmp)
            self.assertEqual((row["backstopRedrafted24h"], row["backstopFlagged24h"]), (22, 2))
            alerts = S.judge({"now": NOW, "sentinel": {"openPrCap": row}})
            self.assertIn("open-pr-cap-blocks", alerts)


if __name__ == "__main__":
    unittest.main()
