"""The doctor's stale-red-holds alert (JOV-16080).

Overflow from test_doctor.py (size-pinned). On 2026-11-29 #27179 sat CLEAN and green
under lane-fix-red for hours while the reconcile sweep skipped every release and nothing
said so. The sweep now records each green head it keeps red, with its reason, and the
doctor alerts on any reason the gates did not decide.

Run with:
    python3 -m unittest scripts/tests/test_doctor_stale_red_holds.py -v
"""
from __future__ import annotations

import importlib.util
import sys
import unittest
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

_devin_free_fixture = mock.patch('devin_free_policy.admission_open', return_value=True)


def setUpModule():
    _devin_free_fixture.start()


def tearDownModule():
    _devin_free_fixture.stop()


def obs(**overrides):
    base = {"now": 1_000_000.0, "tick": {"at": "2026-09-26T21:00:00Z", "unhealthy": [], "error": None},
            "gateTimeouts24h": 0, "failed24h": 0, "lastLandingAge": 600, "runs24h": 12, "busy": 3,
            "codex": {"count": 2, "available": ["a"], "accounts": {"a": {"resetsInS": 0}, "b": {"resetsInS": 900}}},
            "pool": 40, "linearError": None, "githubRemaining": 4000, "diskFreePct": 35.0,
            "openPRCount": 0, "newIssueBudgetByProvider": {"devin": {"reason": "within-budget"}},
            "hudExpected": True, "hudBeatAge": 3}
    base.update(overrides)
    if "codex" not in overrides:
        base["codex"] = {"generatedAt": doctor.epoch_iso(base["now"]), "count": 2, "available": ["a"], "accounts": {
            "a": {"available": True, "leased": False, "resetsInS": 0},
            "b": {"available": False, "leased": False, "lastKind": "limit",
                  "exhaustedUntil": doctor.epoch_iso(base["now"] + 900), "resetsInS": 900}}}
    return base


class StaleRedHoldTest(unittest.TestCase):
    def test_green_prs_the_sweep_kept_red_without_a_decided_reason_alert(self):
        held = [{"pr": 27179, "why": "applied-by:unreadable"}, {"pr": 2, "why": "eject-held"},
                {"pr": 3, "why": "hold"}, {"pr": 4, "why": "repair-active"}, {"pr": 5, "why": "unreadable"}]
        sweep = {"atEpoch": 1_000_000.0 - 60, "orphans": [], "counts": {"open": 150}, "redHeld": held}
        alerts = doctor.judge(obs(reconcile=sweep))
        self.assertEqual(alerts["stale-red-holds"].split(": ", 1)[1],
                         "#27179 (applied-by:unreadable) #5 (unreadable)")
        decided = {**sweep, "redHeld": held[1:4]}
        self.assertNotIn("stale-red-holds", doctor.judge(obs(reconcile=decided)), "gate-decided holds are not stalls")
        self.assertNotIn("stale-red-holds", doctor.judge(obs(reconcile={**sweep, "atEpoch": 0})),
                         "a stale sweep proves nothing")


if __name__ == "__main__":
    unittest.main()
