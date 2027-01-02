#!/usr/bin/env python3
import importlib.util
import subprocess
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
LANES = ROOT / "scripts" / "lanes"
sys.path.insert(0, str(ROOT / "scripts" / "tests"))
sys.path.insert(0, str(LANES))

from test_pr_events import events, pr  # noqa: E402

sys.modules["pr_events"] = events

spec = importlib.util.spec_from_file_location("lane_fix_red_ttl", LANES / "lane_fix_red_ttl.py")
ttl = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ttl)  # type: ignore[union-attr]


class LaneFixRedTtlTest(unittest.TestCase):
    head = "a" * 40
    now = 1_700_000_000.0
    old_label = "2023-11-14T10:00:00Z"  # >2h before `now`

    def pr_row(self, *, merge="CLEAN", labels=None):
        return pr(
            number=42,
            sha=self.head,
            merge=merge,
            labels=labels or ["lane-fix-red"],
            state="OPEN",
        )

    def test_dwell_uses_label_episode_on_head(self):
        row = self.pr_row()
        with patch.object(events, "label_episode", return_value=("jovie-bot[bot]", self.old_label)):
            dwell = ttl.lane_fix_red_dwell_s(42, row, subprocess.run, now=self.now)
        self.assertIsNotNone(dwell)
        self.assertGreater(dwell, events.GREEN_TTL_S)

    def test_stall_emits_once_and_skips_when_cleared(self):
        row = self.pr_row()
        captured = []

        def emitter(event):
            captured.append(event)
            return {"ok": True, "action": "filed"}

        with patch.object(events, "label_episode", return_value=("jovie-bot[bot]", self.old_label)), \
             patch.object(events, "clear_stale_lane_fix_red", return_value=False):
            out = ttl.scan_lane_fix_red_stalls([row], self.now, subprocess.run, emitter=emitter)
        self.assertEqual(out, [(42, "factory-stall")])
        self.assertEqual(len(captured), 1)
        self.assertIn("lane-fix-red-stall-42", captured[0]["fingerprint"])

        with patch.object(events, "label_episode", return_value=("jovie-bot[bot]", self.old_label)), \
             patch.object(events, "clear_stale_lane_fix_red", return_value=True), \
             patch.object(events, "wake_green_enroll", return_value=True):
            out2 = ttl.scan_lane_fix_red_stalls([row], self.now, subprocess.run, emitter=emitter, emitted=set())
        self.assertIn((42, "cleared-red-ttl"), out2)
        self.assertIn((42, "enroll-wake"), out2)
        self.assertEqual(len(captured), 1)

    def test_under_ttl_no_emit(self):
        row = self.pr_row()
        fresh = "2023-11-14T21:50:00Z"  # 23m before `now`
        with patch.object(events, "label_episode", return_value=("jovie-bot[bot]", fresh)):
            out = ttl.scan_lane_fix_red_stalls(
                [row], self.now, subprocess.run, emitter=lambda e: {"ok": True}
            )
        self.assertEqual(out, [])


if __name__ == "__main__":
    unittest.main()