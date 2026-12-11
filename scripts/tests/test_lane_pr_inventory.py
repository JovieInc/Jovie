"""Hermeticity regression for the lanes open-PR inventory read.

`open_prs_summary(refresh=True)` must read the local inventory rather than
calling the GitHub API, so unit tests that need a fresh census stay offline.
Run with:
    python3 -m pytest scripts/tests/test_lane_pr_inventory.py -v
"""
from __future__ import annotations

import importlib.util
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
SPEC = importlib.util.spec_from_file_location("lane_runner", ROOT / "scripts/lanes/lane_runner.py")
lane = importlib.util.module_from_spec(SPEC)
sys.modules["lane_runner"] = lane
SPEC.loader.exec_module(lane)


class InventoryReadTest(unittest.TestCase):
    def test_default_refresh_returns_the_local_inventory_without_a_live_read(self):
        receipts = []
        with patch.object(lane.pr_events, "open_prs_state", return_value=[]), \
                patch.object(lane, "sh", side_effect=AssertionError("live PR inventory read")):
            self.assertEqual(lane.open_prs_summary(capture=receipts, refresh=True), [])
        self.assertEqual([(record["readable"], record["prs"]) for record in receipts], [(True, [])])
