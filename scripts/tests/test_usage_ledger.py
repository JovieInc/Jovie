"""Hermetic checks for the lanes Python usage-ledger reader and writer (JOV-16313)."""

from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path

from scripts.lanes import usage_ledger

FIXTURE = Path(__file__).resolve().parents[1] / "lib/__tests__/fixtures/cursor-usage-quota-event.json"
NOW = 1_738_268_472.0
LIMIT_OUTPUT = (
    "error: You've hit your usage limit for the default model pool.\n"
    "Try again in 2 hours.\n"
)


class UsageLedgerReaderTest(unittest.TestCase):
    def test_python_reader_matches_fixture_event(self):
        payload = json.loads(FIXTURE.read_text())
        ledger = {
            "schema": usage_ledger.LEDGER_SCHEMA,
            "events": [
                {
                    "schema": "jovie.usage-limit-event/v1",
                    "provider": "cursor",
                    "accountId": payload["accountId"],
                    "pool": payload["pool"],
                    "condition": "exhausted",
                    "observedAt": payload["observedAt"],
                    "remaining": {"unit": "percent", "value": None},
                    "source": {"channel": "cursor-cli", "receipt": {"transcript": "redacted"}},
                }
            ],
        }
        now = usage_ledger._parse_iso(payload["observedAt"])
        assert now is not None
        state = usage_ledger.pool_state(
            ledger,
            "cursor",
            payload["accountId"],
            payload["pool"],
            now=now + 60,
        )
        self.assertEqual(state["condition"], "exhausted")
        self.assertEqual(state["freshness"], "fresh")
        projection = usage_ledger.project_ovie_pools(ledger)
        self.assertEqual(projection["controls"], "read-only")
        self.assertEqual(len(projection["pools"]), 1)
        self.assertIn("limitScope", projection["pools"][0])
        self.assertIn("source", projection["pools"][0])


class UsageLedgerWriterTest(unittest.TestCase):
    def test_record_codex_terminal_limit_appends_and_dedupes(self):
        with tempfile.TemporaryDirectory() as tmp:
            state = Path(tmp)
            applied_first = usage_ledger.record_codex_terminal_limit(
                state, "lane-alpha", LIMIT_OUTPUT, "limit", NOW, NOW + 7200
            )
            applied_second = usage_ledger.record_codex_terminal_limit(
                state, "lane-alpha", LIMIT_OUTPUT, "limit", NOW, NOW + 7200
            )
            self.assertTrue(applied_first)
            self.assertFalse(applied_second)
            ledger = usage_ledger.load(state / "usage-ledger.json")
            self.assertEqual(len(ledger.get("events") or []), 1)
            projection = usage_ledger.project_ovie_pools(ledger, now=NOW + 60)
            self.assertEqual(projection["pools"][0]["condition"], "exhausted")
            self.assertEqual(projection["pools"][0]["provider"], "codex")


if __name__ == "__main__":
    unittest.main()