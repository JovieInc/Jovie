"""Clean-merge denominator and tokens per clean merge (hermetic)."""
from __future__ import annotations

import io
import json
import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts/lanes"))
import capacity_clean_merges as CCM  # noqa: E402
import capacity_metrics as CM  # noqa: E402

NOW = datetime(2026, 12, 30, 19, 20, tzinfo=timezone.utc).timestamp()


def merged(number, admissions=1, merged_at="2026-12-30T12:00:00Z", base="main"):
    nodes = [{"createdAt": f"2026-12-30T11:0{i}:00Z"} for i in range(admissions)]
    return {"number": number, "baseRefName": base, "mergedAt": merged_at, "adds": {"nodes": nodes}}


def receipt(pr, tokens, model="grok-4.7", started="2026-12-30T10:00:00Z", category="autonomous-created"):
    row = {"pr": pr, "repository": "JovieInc/Jovie", "startedAt": started, "model": model,
           "attribution": {"category": category}}
    if tokens is not None:
        row["cost"] = {"tokens": tokens, "totalUsd": 1}
    return row


class CleanMergeFigures(unittest.TestCase):
    def test_clean_merge_is_first_queue_attempt_and_not_an_escape(self):
        rows = [merged(1, 1), merged(2, 2), merged(3, 1), merged(4, 1)]
        figures = CM.clean_merge_figures(rows, {"escapes": [{"originPr": 3}]}, [receipt(1, 100), receipt(4, 50)])
        self.assertEqual(figures["merged"], 4)
        self.assertEqual(figures["firstQueueAttempt"], 3)
        self.assertEqual(figures["reentered"], 1)
        self.assertEqual(figures["escaped"], 1)
        self.assertEqual(figures["cleanMerges"], 2)
        self.assertEqual(figures["cleanMergePrs"], [1, 4])
        self.assertEqual(figures["tokens"], 150)
        self.assertEqual(figures["tokensPerCleanMerge"], 75)

    def test_github_total_count_is_not_an_admission_count(self):
        row = {"number": 9, "baseRefName": "main", "adds": {"totalCount": 12, "nodes": [{"createdAt": "2026-12-30T11:00:00Z"}]}}
        self.assertEqual(CM.admission_count(row), 1)
        self.assertIsNone(CM.admission_count({"number": 9, "adds": {"totalCount": 1}}))

    def test_unknown_admission_is_not_clean(self):
        figures = CM.clean_merge_figures([{"number": 1, "baseRefName": "main"}], {"escapes": []}, [])
        self.assertEqual((figures["unknownAdmission"], figures["cleanMerges"]), (1, 0))
        self.assertIsNone(figures["tokensPerCleanMerge"])

    def test_missing_receipt_tokens_leave_the_ratio_null(self):
        figures = CM.clean_merge_figures([merged(1)], {"escapes": []}, [receipt(1, None)])
        self.assertEqual(figures["cleanMerges"], 1)
        self.assertIsNone(figures["tokens"])
        self.assertIsNone(figures["tokensPerCleanMerge"])
        self.assertEqual(figures["tokensBasis"], "incomplete-receipt-tokens")

    def test_missing_ledger_does_not_invent_tokens(self):
        figures = CM.clean_merge_figures([merged(1)], {"escapes": []}, None)
        self.assertEqual(figures["cleanMerges"], 1)
        self.assertIsNone(figures["tokensPerCleanMerge"])
        self.assertEqual(figures["tokensBasis"], "receipts-missing")

    def test_model_labels_come_from_receipts(self):
        rows = [merged(1), merged(2)]
        receipts = [receipt(1, 80, model="grok-4.7"), receipt(2, 20, model="glm-5.3")]
        figures = CM.clean_merge_figures(rows, {"escapes": []}, receipts)
        self.assertEqual(figures["byModel"]["grok-4.7"]["cleanMerges"], 1)
        self.assertEqual(figures["byModel"]["grok-4.7"]["tokensPerCleanMerge"], 80)
        self.assertEqual(figures["byModel"]["glm-5.3"]["tokens"], 20)

    def test_input_and_output_tokens_sum_when_receipts_record_them(self):
        row = {"cost": {"inputTokens": 10, "outputTokens": 5, "cachedTokens": 2}}
        self.assertEqual(CM.receipt_tokens(row), 17)
        self.assertIsNone(CM.receipt_tokens({"cost": {"totalUsd": 1}}))

    def test_zero_clean_merges_is_null_not_zero(self):
        figures = CM.clean_merge_figures([merged(1, 2)], {"escapes": []}, [receipt(1, 9)])
        self.assertEqual(figures["cleanMerges"], 0)
        self.assertIsNone(figures["tokensPerCleanMerge"])


class ReportWindows(unittest.TestCase):
    def test_report_prints_both_windows_from_injected_evidence(self):
        admissions = {"complete": True, "prs": [
            merged(1, 1, merged_at="2026-12-30T12:00:00Z"),
            merged(2, 1, merged_at="2026-12-28T12:00:00Z"),
        ]}
        report = CM.report_windows(NOW, admissions=admissions, escapes={"escapes": []},
                                   receipts=[receipt(1, 40), receipt(2, 10, started="2026-12-28T10:00:00Z")])
        self.assertEqual(report["windows"]["24h"]["cleanMerges"], 1)
        self.assertEqual(report["windows"]["24h"]["tokensPerCleanMerge"], 40)
        self.assertEqual(report["windows"]["7d"]["cleanMerges"], 2)
        self.assertEqual(report["windows"]["7d"]["tokens"], 50)

    def test_incomplete_admissions_do_not_invent_counts(self):
        report = CM.report_windows(NOW, admissions={"complete": False, "reason": "fetch_failed", "prs": []},
                                   escapes={"escapes": []}, receipts=[])
        self.assertEqual(report["windows"]["24h"]["incomplete"], "fetch_failed")
        self.assertIsNone(report["windows"]["24h"]["cleanMerges"])

    def test_cli_prints_the_report(self):
        payload = {"schema": "jovie.capacity-clean-merges/v1", "windows": {"24h": {"cleanMerges": 1}, "7d": {"cleanMerges": 2}}}
        with patch.object(CCM, "report_windows", return_value=payload), patch("sys.stdout", new=io.StringIO()) as out:
            self.assertEqual(CM.main([]), 0)
            printed = json.loads(out.getvalue())
        self.assertEqual(printed["windows"]["7d"]["cleanMerges"], 2)


if __name__ == "__main__":
    unittest.main()
