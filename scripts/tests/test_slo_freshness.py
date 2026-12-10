"""Read-side freshness of the embedded shipping-SLO snapshot (TIM-278/JOVI-236).

The collector publishes `freshness` (JovieInc/Jovie#28985). Nothing consumed
it, so the lanes status gist embedded yesterday's numbers as today's.

Run with:
    python3 -m unittest scripts/tests/test_slo_freshness.py -v
"""
from __future__ import annotations

import importlib.util
import json
import sys
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[2]


def load(name):
    spec = importlib.util.spec_from_file_location(name, ROOT / f"scripts/lanes/{name}.py")
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


doctor = load("doctor")
slo = load("slo_freshness")
gh_budget = load("gh_budget")


def epoch_iso(epoch: float) -> str:
    return datetime.fromtimestamp(epoch, timezone.utc).isoformat().replace("+00:00", "Z")


def throughput_stub(_receipts, provider_names=(), _merged=None, attribution_receipts=None):
    return {"schema": "jovie-provider-throughput/v1", "windowHours": 24,
            "providers": {name: {} for name in provider_names}, "landedByAttribution": {}}


def observation(**overrides):
    base = {"now": 1_000_000.0, "tick": {"at": "2026-12-10T00:00:00Z", "unhealthy": [], "error": None},
            "pool": 40, "linearError": None, "githubRemaining": 4000, "diskFreePct": 35.0,
            "openPRCount": 0, "newIssueBudgetByProvider": {}}
    base.update(overrides)
    return base


class SloFreshnessTest(unittest.TestCase):
    NOW = 1_800_000_000.0

    def snapshot(self, *, age_s=3600, block=True, status="collected", unavailable=(),
                 missed=0, gap=None):
        collected = epoch_iso(self.NOW - age_s)
        row = {"at": collected, "throughput": {"mergesPerDay": 25}}
        if block:
            row["freshness"] = {
                "collectedAt": collected,
                "expiresAt": epoch_iso(self.NOW - age_s + 30 * 3600),
                "cadenceSeconds": 24 * 3600,
                "staleAfterSeconds": 30 * 3600,
                "gapSeconds": gap,
                "missedCollections": missed,
                "collection": {"status": status, "unavailableSources": list(unavailable),
                               "collectionId": "48648396879/1", "event": "schedule"},
            }
        return row

    def feed(self, snapshot):
        with tempfile.TemporaryDirectory() as tmp:
            host = type("Host", (), {"state": Path(tmp)})()
            lane = type("Lane", (), {"HOST": "gem", "provider_throughput": staticmethod(throughput_stub)})()
            alerts = {}
            with mock.patch.object(doctor.time, "time", return_value=self.NOW):
                return doctor.status_feed(host, lane, observation(slo=snapshot), alerts, {}), alerts

    def test_a_current_snapshot_publishes_its_age_and_raises_no_alert(self):
        feed, alerts = self.feed(self.snapshot(age_s=3600))
        self.assertEqual(feed["sloFreshness"]["state"], "current")
        self.assertEqual(feed["sloFreshness"]["ageSeconds"], 3600)
        self.assertEqual(feed["sloFreshness"]["collectionId"], "48648396879/1")
        self.assertNotIn(slo.SLO_FRESHNESS_ALERT, alerts)

    def test_a_snapshot_past_the_stale_after_contract_alerts_with_its_age(self):
        feed, alerts = self.feed(self.snapshot(age_s=31 * 3600, missed=1, gap=31 * 3600))
        self.assertEqual(feed["sloFreshness"]["state"], "stale")
        self.assertIn("snapshot-stale", feed["sloFreshness"]["problems"])
        self.assertIn(slo.SLO_FRESHNESS_ALERT, alerts)
        self.assertIn("31h old", alerts[slo.SLO_FRESHNESS_ALERT])
        self.assertIn("1 missed collection", alerts[slo.SLO_FRESHNESS_ALERT])

    def test_a_partial_collection_alerts_even_when_recent(self):
        feed, alerts = self.feed(self.snapshot(age_s=60, status="partial", unavailable=["LogYourBody"]))
        self.assertEqual(feed["sloFreshness"]["state"], "current")
        self.assertIn("collection-partial", feed["sloFreshness"]["problems"])
        self.assertIn(slo.SLO_FRESHNESS_ALERT, alerts)
        self.assertIn("LogYourBody", alerts[slo.SLO_FRESHNESS_ALERT])

    def test_without_the_block_the_age_comes_from_the_snapshot_timestamp(self):
        feed, _ = self.feed(self.snapshot(block=False, age_s=2 * 3600))
        verdict = feed["sloFreshness"]
        self.assertEqual(verdict["source"], "generatedAt")
        self.assertEqual(verdict["ageSeconds"], 2 * 3600)
        self.assertEqual(verdict["state"], "current")
        self.assertIn("freshness-block-missing", verdict["problems"])

    def test_without_any_timestamp_the_age_is_unknown_not_zero(self):
        feed, alerts = self.feed({})
        verdict = feed["sloFreshness"]
        self.assertIsNone(verdict["ageSeconds"])
        self.assertEqual(verdict["state"], "unknown")
        self.assertNotEqual(verdict["ageSeconds"], 0)
        self.assertIn("age-unknown", verdict["problems"])
        self.assertIn(slo.SLO_FRESHNESS_ALERT, alerts)
        self.assertIn("age unknown", alerts[slo.SLO_FRESHNESS_ALERT])

    def test_no_snapshot_at_all_stays_silent_here(self):
        feed, alerts = self.feed(None)
        self.assertIsNone(feed["sloFreshness"])
        self.assertNotIn(slo.SLO_FRESHNESS_ALERT, alerts)

    def test_the_verdict_is_published_never_a_gate(self):
        verdict = slo.slo_freshness(self.snapshot(age_s=72 * 3600), self.NOW)
        self.assertEqual(verdict["state"], "stale")
        self.assertEqual(verdict["ageSeconds"], 72 * 3600)
        self.assertIn("snapshot-stale", slo.freshness_alert(verdict))

    def test_fetch_slo_caches_and_survives_failures(self):
        snapshot = {"at": "x", "throughput": {"mergesPerDay": 21}}
        ok = type("R", (), {"returncode": 0, "stdout": json.dumps(snapshot), "stderr": ""})
        with tempfile.TemporaryDirectory() as tmp:
            host = type("Host", (), {"state": Path(tmp)})()
            lane = type("Lane", (), {"load_github_env": staticmethod(lambda: None)})()
            with mock.patch.object(gh_budget, "gh_call", side_effect=lambda *a, **k: ok()):
                self.assertEqual(doctor.fetch_slo(host, lane), snapshot)
            # A fresh-enough cache means no second GitHub call.
            with mock.patch.object(gh_budget, "gh_call", side_effect=AssertionError("cache missed")):
                self.assertEqual(doctor.fetch_slo(host, lane), snapshot)
            # A failed refresh falls back to the stale cache instead of raising.
            (host.state / "slo.json").write_text(json.dumps(
                {"fetchedAt": "2020-01-01T00:00:00Z", "snapshot": snapshot}))
            bad = type("R", (), {"returncode": 1, "stdout": "", "stderr": "nope"})
            with mock.patch.object(gh_budget, "gh_call", side_effect=lambda *a, **k: bad()):
                self.assertEqual(doctor.fetch_slo(host, lane), snapshot)


if __name__ == "__main__":
    unittest.main()
