"""Foundations batch check: 10+ unlinked PRs in one domain are flagged (hermetic)."""
from __future__ import annotations

import io
import json
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path

LANES = Path(__file__).resolve().parents[1] / "lanes"
sys.path.insert(0, str(LANES))
import factory_intake as fi  # noqa: E402
import factory_signals as fs  # noqa: E402
import foundations_batch as fb  # noqa: E402


def pr(number: int, title: str, body: str = "", labels=None, files=None) -> dict:
    return {
        "number": number,
        "title": title,
        "body": body,
        "labels": labels or [],
        "files": files or [],
    }


class FoundationsBatchTest(unittest.TestCase):
    def test_nine_unlinked_pricing_prs_do_not_flag(self):
        rows = [pr(i, f"feat(billing): checkout retry {i}") for i in range(1, 10)]
        report = fb.scan(rows)
        self.assertFalse(report["flagged"])
        self.assertEqual(report["flags"], [])

    def test_ten_unlinked_pricing_prs_flag_the_batch(self):
        rows = [pr(i, f"feat(billing): checkout retry {i}") for i in range(1, 11)]
        report = fb.scan(rows)
        self.assertTrue(report["flagged"])
        self.assertEqual(report["flags"][0]["domain"], "pricing")
        self.assertEqual(report["flags"][0]["unlinked"], 10)

    def test_linked_foundation_clears_the_batch(self):
        rows = [
            pr(i, f"feat(billing): checkout retry {i}", body="Foundation: JOV-9709 offer record")
            for i in range(1, 11)
        ]
        report = fb.scan(rows)
        self.assertFalse(report["flagged"])
        pricing = next(row for row in report["domains"] if row["domain"] == "pricing")
        self.assertEqual(pricing["linked"], 10)
        self.assertEqual(pricing["unlinked"], 0)

    def test_design_label_and_taste_citation_count_as_linked(self):
        rows = [
            pr(
                i,
                f"feat(design): token pass {i}",
                body="Uses TASTE.md and DS_FOUNDATION_V1",
                labels=[{"name": "ws:design-system"}],
            )
            for i in range(1, 11)
        ]
        self.assertTrue(all(fb.linked_foundation(row) for row in rows))
        self.assertFalse(fb.scan(rows)["flagged"])

    def test_body_mentions_do_not_reclassify_a_ci_pr_as_marketing(self):
        row = pr(
            1,
            "fix(ci): drop insights file map leftover after stub auto-resolve",
            body="This also mentions the homepage footer and marketing pages in passing.",
            files=[{"path": ".github/workflows/ci.yml"}],
        )
        self.assertEqual(fb.domain_of(row), "ci-factory")

    def test_cli_reads_snapshot_and_exits_nonzero_when_flagged(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        path = Path(tmp.name) / "open-prs.json"
        path.write_text(json.dumps([pr(i, f"feat(marketing): homepage block {i}") for i in range(10)]))
        with redirect_stdout(io.StringIO()):
            self.assertEqual(fb.main(["--prs-json", str(path)]), 1)

    def test_factory_signal_satisfies_intake_contract(self):
        rows = [pr(i, f"feat(billing): checkout retry {i}") for i in range(1, 11)]
        signals = fb.signals_from_report(fb.scan(rows))
        self.assertEqual(len(signals), 1)
        self.assertIsNone(fi.validate(signals[0]))
        self.assertEqual(signals[0]["fingerprint"], "foundations-batch-pricing")

    def test_adapter_reads_state_snapshot(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        state = Path(tmp.name)
        (state / "open-prs.json").write_text(
            json.dumps([pr(i, f"feat(billing): checkout retry {i}") for i in range(1, 11)])
        )
        signals = fs.foundations_batch_signals(state)
        self.assertEqual(len(signals), 1)
        self.assertIsNone(fi.validate(signals[0]))

    def test_missing_snapshot_files_nothing(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.assertEqual(fs.foundations_batch_signals(Path(tmp.name)), [])


if __name__ == "__main__":
    unittest.main()
