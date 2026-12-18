"""Shipping scale gate (JOV-17524): readout, hysteresis and the intake-only cap."""
from __future__ import annotations

import importlib.util
import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts/lanes"))
spec = importlib.util.spec_from_file_location("shipping_scale_gate", ROOT / "scripts/lanes/shipping_scale_gate.py")
G = importlib.util.module_from_spec(spec)
sys.modules["shipping_scale_gate"] = G
spec.loader.exec_module(G)
NOW = 1_800_000_000.0


def stamp(seconds_ago):
    return G.time.strftime("%Y-%m-%dT%H:%M:%SZ", G.time.gmtime(NOW - seconds_ago))


def verdict(number, merged=False, login="github-actions", fixer="gem", ago=3600):
    return {"number": number, "state": "MERGED" if merged else "OPEN", "merged": merged, "isInMergeQueue": False,
            "mergeable": "MERGEABLE", "headRefOid": "c" * 40, "labels": {"nodes": []},
            "comments": {"nodes": [{"author": {"login": login}, "createdAt": stamp(ago),
                                    "body": f"{G.rv.VERDICT_PREFIX}pr={number} from={'a' * 40} to={'c' * 40} "
                                            f"verdict=pass outcome=repaired fixer={fixer} verifier=gha-remediation-verify"}]},
            "commits": {"nodes": [{"commit": {"committedDate": stamp(ago), "statusCheckRollup": {"contexts": {"nodes": []}}}}]}}


def red_pr(number, comments=(), label_names=(), committed_ago=4 * 3600):
    return {"number": number, "state": "OPEN", "merged": False, "isInMergeQueue": False, "mergeable": "MERGEABLE",
            "headRefOid": "d" * 40, "labels": {"nodes": [{"name": name} for name in label_names]},
            "comments": {"nodes": list(comments)},
            "commits": {"nodes": [{"commit": {"committedDate": stamp(committed_ago), "statusCheckRollup": {"contexts": {"nodes": [
                {"__typename": "CheckRun", "name": "PR Ready", "status": "COMPLETED", "conclusion": "FAILURE",
                 "completedAt": stamp(committed_ago - 60)}]}}}}]}}


def healthy(**over):
    obs = {"openNonDraft": 30, "queueHead": {"number": 7, "enqueuedAt": stamp(600), "lastMergeAt": stamp(300)},
           "mergeGroupRuns": [{"conclusion": "success"}] * 14 + [{"conclusion": "failure"}] * 2,
           "prs": [verdict(n, merged=n % 2 == 0) for n in range(1, 11)]}
    obs.update(over)
    return obs


class GateTest(unittest.TestCase):
    def test_all_three_hold_opens_the_gate(self):
        conditions = G.evaluate(healthy(), NOW)
        self.assertTrue(all(row["ok"] for row in conditions.values()), conditions)
        self.assertEqual(conditions["remediation"]["value"]["landed"], 5)
        state = G.advance(None, conditions, NOW)
        self.assertEqual((state["open"], state["shippingIntakeCap"]), (True, None))

    def test_each_threshold(self):
        self.assertFalse(G.evaluate(healthy(openNonDraft=41), NOW)["backlog"]["ok"])
        runs = [{"conclusion": "success"}] * 12 + [{"conclusion": "failure"}] * 4
        self.assertFalse(G.evaluate(healthy(mergeGroupRuns=runs), NOW)["queue"]["ok"], "12/16 is 75%")
        self.assertFalse(G.evaluate(healthy(mergeGroupRuns=runs[:13]), NOW)["queue"]["ok"], "fewer than 16 groups")
        cancelled = [{"conclusion": "cancelled"}] * 10 + healthy()["mergeGroupRuns"]
        self.assertTrue(G.evaluate(healthy(mergeGroupRuns=cancelled), NOW)["queue"]["ok"], "cancelled runs are excluded")
        stuck = {"number": 7, "enqueuedAt": stamp(4000), "lastMergeAt": stamp(3000)}
        self.assertFalse(G.evaluate(healthy(queueHead=stuck), NOW)["queue"]["ok"])
        self.assertTrue(G.evaluate(healthy(queueHead={"number": None}), NOW)["queue"]["ok"], "an empty queue is not stuck")
        self.assertFalse(G.evaluate(healthy(prs=healthy()["prs"][:9]), NOW)["remediation"]["ok"])

    def test_verdicts_from_a_fixer_identity_or_outside_24h_do_not_count(self):
        prs = [verdict(n, login="jovie-bot") for n in range(1, 11)]
        self.assertEqual(G.evaluate(healthy(prs=prs), NOW)["remediation"]["value"]["verified"], 0)
        prs = [verdict(n, ago=25 * 3600) for n in range(1, 11)]
        self.assertEqual(G.evaluate(healthy(prs=prs), NOW)["remediation"]["value"]["verified"], 0)
        prs = [verdict(n, fixer=G.rv.VERIFIER_HOST) for n in range(1, 11)]
        self.assertEqual(G.evaluate(healthy(prs=prs), NOW)["remediation"]["value"]["verified"], 0)

    def test_a_stuck_pr_nobody_holds_is_a_silent_skip(self):
        conditions = G.evaluate(healthy(prs=healthy()["prs"] + [red_pr(99)]), NOW)
        self.assertEqual(conditions["remediation"]["value"]["silentPrs"], [99])
        self.assertFalse(conditions["remediation"]["ok"])
        claimed = red_pr(99, comments=[{"author": {"login": "x"}, "createdAt": stamp(7200),
                                        "body": f"🤖 lane claim kind=fix sha={'d' * 40} host=gem at={stamp(7200)}"}])
        held, fresh = red_pr(98, label_names=["lane-fix-exhausted"]), red_pr(97, committed_ago=600)
        conditions = G.evaluate(healthy(prs=healthy()["prs"] + [claimed, held, fresh]), NOW)
        self.assertEqual(conditions["remediation"]["value"]["silentSkips"], 0)

    def test_unreadable_signals_fail_closed(self):
        conditions = G.evaluate({}, NOW)
        self.assertFalse(any(row["ok"] for row in conditions.values()))
        self.assertFalse(any(row["known"] for row in conditions.values()))
        self.assertFalse(G.advance(None, conditions, NOW)["open"])

    def test_hysteresis_closes_only_after_two_hours_of_one_failure(self):
        state = G.advance(None, G.evaluate(healthy(), NOW), NOW)
        bad = G.evaluate(healthy(openNonDraft=60), NOW)
        state = G.advance(state, bad, NOW + 60)
        self.assertTrue(state["open"])
        self.assertEqual(state["failingSince"], {"backlog": NOW + 60})
        state = G.advance(state, bad, NOW + 60 + G.CLOSE_AFTER_S - 1)
        self.assertTrue(state["open"])
        state = G.advance(state, bad, NOW + 60 + G.CLOSE_AFTER_S)
        self.assertEqual((state["open"], state["shippingIntakeCap"]), (False, G.SHIPPING_INTAKE_CAP))
        self.assertTrue(state["reason"].startswith("closed-after-2h:backlog"))

    def test_a_recovered_condition_resets_its_clock(self):
        state = G.advance(None, G.evaluate(healthy(), NOW), NOW)
        state = G.advance(state, G.evaluate(healthy(openNonDraft=60), NOW), NOW + 60)
        state = G.advance(state, G.evaluate(healthy(), NOW), NOW + 3600)
        state = G.advance(state, G.evaluate(healthy(openNonDraft=60), NOW), NOW + 3700)
        state = G.advance(state, G.evaluate(healthy(openNonDraft=60), NOW), NOW + 3700 + G.CLOSE_AFTER_S - 1)
        self.assertTrue(state["open"])

    def test_intake_cap_reads_closed_unless_a_fresh_open_file(self):
        with tempfile.TemporaryDirectory() as tmp:
            self.assertEqual(G.intake_cap(tmp, NOW), G.SHIPPING_INTAKE_CAP)
            G.refresh(tmp, NOW, observe=lambda now: healthy())
            self.assertIsNone(G.intake_cap(tmp, NOW + 60))
            self.assertEqual(G.intake_cap(tmp, NOW + G.STALE_S + 1), G.SHIPPING_INTAKE_CAP)
            written = json.loads((Path(tmp) / G.STATE_FILE).read_text())
            self.assertIn("Shipping scale gate: OPEN", G.readout(written))

    def test_cap_trims_intake_only_and_leaves_repair_seats(self):
        rows = {"codex": {"effective": 6, "intakeEffective": 6, "intakeBlockers": []},
                "claude": {"effective": 5, "intakeEffective": 5, "intakeBlockers": []},
                "glm": {"effective": 3, "intakeEffective": 0, "intakeBlockers": ["cooling"]}}
        G.cap_intake(rows, 8)
        self.assertEqual(sum(row["intakeEffective"] for row in rows.values()), 8)
        self.assertEqual([rows[name]["effective"] for name in ("codex", "claude", "glm")], [6, 5, 3])
        self.assertIn("shipping-scale-gate", rows["claude"]["intakeBlockers"])
        self.assertEqual(G.cap_intake({"x": {"effective": 20, "intakeEffective": 20}}, None)["x"]["intakeEffective"], 20)

    def test_tick_refreshes_at_most_once_per_interval(self):
        spawned = []
        with tempfile.TemporaryDirectory() as tmp:
            first = G.tick(tmp, now=NOW, spawn=lambda command, env: spawned.append(command), env={}, host="gem")
            second = G.tick(tmp, now=NOW + 60, spawn=lambda command, env: spawned.append(command), env={}, host="gem")
            third = G.tick(tmp, now=NOW + G.REFRESH_S, spawn=lambda command, env: spawned.append(command), env={}, host="gem")
        self.assertEqual([first["status"], second["status"], third["status"]], ["refreshing", "fresh", "refreshing"])
        self.assertEqual(len(spawned), 2)
        self.assertEqual(G.tick("/nonexistent", env={"LANES_SHIPPING_SCALE_GATE": "0"}, host="gem")["status"], "off")
        self.assertEqual(G.tick("/nonexistent", env={}, host="worker-2")["status"], "not-owner")


class AutoscaleWiringTest(unittest.TestCase):
    def test_the_gate_caps_intake_fleet_wide_but_never_repair_seats(self):
        sys.path.insert(0, str(ROOT / "scripts/tests"))
        from test_autoscale import A, cfg, obs, sample  # noqa: PLC0415  (shared autoscale fixtures)
        bases = {"devin": 6, "codex": 6}
        open_gate = A.decide(None, obs(), sample(), bases, cfg(), NOW)
        capped = A.decide(None, obs(shippingIntakeCap=8), sample(), bases, cfg(), NOW)
        self.assertGreater(sum(row["intakeEffective"] for row in open_gate["lanes"].values()), 8)
        self.assertEqual(sum(row["intakeEffective"] for row in capped["lanes"].values()), 8)
        self.assertEqual({name: row["effective"] for name, row in capped["lanes"].items()},
                         {name: row["effective"] for name, row in open_gate["lanes"].items()}, "repair seats are not gated")
        self.assertEqual(capped["shippingIntakeCap"], 8)
        with tempfile.TemporaryDirectory() as tmp:
            self.assertEqual(A.collect(Path(tmp), {}, NOW)["shippingIntakeCap"], 8, "no gate file reads closed")


if __name__ == "__main__":
    unittest.main()
