import tempfile
import unittest
from pathlib import Path

from scripts.lanes import capacity_metrics as metrics


class RunCosts(unittest.TestCase):
    def metric(self, *rows):
        provider = {"id": "a", "lane": "a", "usageModel": "credits", "spendIds": ["a"]}
        spend = {"providers": [{"id": "a", "burnPerDayUsd": 99}]}
        base = {
            "startedAt": "2026-12-13T00:00:00Z",
            "repository": "repo",
            "provider": "a",
            "attribution": {"category": "autonomous-created"},
        }
        return metrics.compute(
            {"providers": [provider]},
            [base | row for row in rows],
            {"repo#1"},
            spend,
            1797120000,
            repository="repo",
        )["a"]

    def test_total_includes_failed_attempts_but_not_replays_or_plan_burn(self):
        landed = {"runId": "one", "pr": 1, "cost": {"inferenceUsd": 5, "totalUsd": 8}}
        failed = {"runId": "two", "cost": {"totalUsd": 0.0000003}}
        row = self.metric(landed, landed, failed, {**failed, "repository": "other"})
        self.assertEqual(row["costPerMergedUsd"], 8.0000003)
        self.assertEqual(row["costBasis"], "credit-run-total")
        self.assertEqual(row["runs"], 2)

    def test_incomplete_window_is_not_a_routing_bargain(self):
        for other in (
            {},
            {"cost": None},
            {"cost": {"totalUsd": None}},
            {"cost": {"totalUsd": False}},
            {"cost": {"totalUsd": 0, "unknown": ["vendor"]}},
        ):
            row = self.metric({"pr": 1, "cost": {"totalUsd": 0}}, other)
            self.assertIsNone(row["costPerMergedUsd"])
            self.assertEqual(row["costBasis"], "incomplete-run-cost")

    def test_first_full_record_survives_tail_read(self):
        with tempfile.TemporaryDirectory() as folder:
            ledger = Path(folder) / "ledger.jsonl"
            ledger.write_text('{"pr":1}\n{"pr":2}\n')
            self.assertEqual(len(metrics.read_ledger_tail(ledger)), 2)
            self.assertEqual(metrics.read_ledger_tail(ledger, 9), [{"pr": 2}])
