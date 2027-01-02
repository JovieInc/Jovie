"""Gem tick, feed and Tracker contract with no GitHub or Linear traffic."""
import json
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock

SCRIPTS = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(SCRIPTS / "lanes"), str(SCRIPTS)]
import doctor
import queue_investigator as investigator


class QueueInvestigatorTests(unittest.TestCase):
    def setUp(self):
        self.body = f"Always Be Shipping #42 {'a' * 40} resolve conflicts"
        self.event = {"fingerprint": "empty-queue-investigator:JovieInc/Jovie",
                      "detail": self.body}
        self.row = {"event": self.event, "investigation": self.body, "summary": "dirty-or-conflict"}
        self.sample = {"failures": {"JovieInc/Jovie": self.row}, "errors": []}
        self.obs = {"sentinel": {"emptyQueues": self.sample}}

    def test_sample_is_bounded_and_cached(self):
        run = Mock(return_value=SimpleNamespace(stdout=json.dumps(self.sample)))
        with tempfile.TemporaryDirectory() as directory:
            state = Path(directory)
            self.assertEqual(investigator.observe(state, 1000, 3, False), {})
            first = investigator.sample(state, 1000, 3, run)
            self.assertEqual(investigator.sample(state, 1899, 3, run), first)
            run.assert_called_once()
            self.assertEqual(run.call_args.args[0][-1], "3")
            investigator.sample(state, 1900, 3, run)
            self.assertEqual(run.call_count, 2)

    def test_feed_and_repeated_doctor_ticks_create_one_investigation(self):
        tracker = SimpleNamespace(open=Mock(return_value="fixture-id"))
        previous = {}
        for now in (1000, 1100):
            alerts = {"throughput-queue-starved": "same queue"}
            investigator.combine(self.obs, alerts)
            previous = doctor.reconcile(alerts, previous, tracker, now)
        tracker.open.assert_called_once_with("throughput-queue-empty:JovieInc/Jovie", self.body, None)

    def test_gist_and_ovie_get_the_event_without_private_head_details(self):
        key = "throughput-queue-empty:JovieInc/Jovie"
        fields = investigator.status_fields(self.obs, {key: self.body}, {key: {"evidence": self.body}})
        self.assertEqual(fields["factoryFailures"], [{**self.event, "detail": "dirty-or-conflict"}])
        self.assertNotIn("a" * 40, json.dumps(fields))
        self.assertEqual(fields["alerts"][key], "dirty-or-conflict")
        self.assertEqual(fields["conditions"][key]["evidence"], "dirty-or-conflict")

    def test_recent_red_groups_enrich_the_existing_alert(self):
        alerts = {"throughput-queue-empty-red": "main red", "throughput-queue-starved": "same queue"}
        investigator.combine(self.obs, alerts)
        self.assertEqual(alerts, {"throughput-queue-empty-red": f"main red\n\n{self.body}"})
