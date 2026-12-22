"""JOV-17787: eligible work never sits unclaimed without a named reason, an owner and an alert.

Run with:
    python3 -m pytest scripts/tests/test_dispatch_visibility.py -q
"""
from __future__ import annotations

import json
import subprocess
import sys
import tempfile
import time
import unittest
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

LANES = Path(__file__).resolve().parents[1] / "lanes"
sys.path.insert(0, str(LANES))
import checkout_capacity
import dispatch_visibility as dv
import doctor
import lane_runner as lane
import linear_sync as ls
import ownership

NOW = 1_000_000.0
_devin_free_fixture = mock.patch("devin_free_policy.admission_open", return_value=True)


def setUpModule():
    _devin_free_fixture.start()


def tearDownModule():
    _devin_free_fixture.stop()


def throughput_stub(_receipts, provider_names=(), _merged=None, attribution_receipts=None):
    return {"schema": "jovie-provider-throughput/v1", "windowHours": 24,
            "providers": {name: {} for name in provider_names}, "landedByAttribution": {}}


def report(**rows):
    return {"generatedAt": doctor.epoch_iso(NOW), "count": len(rows), "available": [], "accounts": rows}


def observation(**overrides):
    base = {"now": NOW, "tick": {"at": doctor.epoch_iso(NOW), "unhealthy": [], "error": None, "spawned": ["codex"]},
            "gateTimeouts24h": 0, "failed24h": 0, "lastLandingAge": 600, "runs24h": 12, "busy": 0,
            "pool": 6, "linearError": None, "githubRemaining": 4000, "diskFreePct": 35.0, "openPRCount": 0,
            "newIssueBudgetByProvider": {"codex": {"reason": "within-budget"}}, "hudExpected": True, "hudBeatAge": 3,
            "poolByProvider": {"codex": 6}, "capacityByProvider": {"codex": {"running": 0, "slots": 2}},
            "codex": report(a={"available": True, "leased": False})}
    base.update(overrides)
    return base


NO_RESET = {"available": False, "leased": False, "freeSlots": 1, "exhaustedUntil": None, "lastKind": "ok",
            "atFloor": False, "floorUntil": None}


class AccountStatusIsPerAccountTest(unittest.TestCase):
    """One row without a readable hold made the whole lane `account-status-unknown`."""

    def test_one_unknown_row_no_longer_hides_a_free_account(self):
        result = doctor.codex_attribution(report(a={"available": True, "leased": False}, b=NO_RESET), NOW)
        self.assertEqual(result["state"], "unleased-available")
        self.assertEqual(result["unleasedAvailable"], 1)
        self.assertEqual(result["unknownAccounts"], ["b"])
        self.assertEqual(result["unknownAccountReasons"], {"b": "unavailable-without-reset"})

    def test_idle_timer_runs_when_a_known_account_is_free(self):
        codex = report(a={"available": True, "leased": False}, b=NO_RESET)
        obs = observation(codex=codex, codexAttribution=doctor.codex_attribution(codex, NOW))
        lane_stub = SimpleNamespace(HOST="test", provider_throughput=throughput_stub)
        feed = doctor.status_feed(SimpleNamespace(), lane_stub, obs, {}, {}, {"idleQualifiedSince": {"codex": NOW - 100}})
        metric = feed["throughput"]["providers"]["codex"]
        self.assertNotEqual(metric["idleReason"], "account-status-unknown")
        self.assertEqual(metric["accountIdleSecondsWhileQualifiedWorkExists"], 100)
        self.assertEqual(feed["codexAttribution"]["unknownAccounts"], ["b"])

    def test_expired_reset_is_that_accounts_unknown_and_banked_needs_every_row(self):
        banked = {"available": False, "leased": False, "lastKind": "limit", "exhaustedUntil": doctor.epoch_iso(NOW + 600)}
        passed = {**banked, "exhaustedUntil": doctor.epoch_iso(NOW - 1)}
        result = doctor.codex_attribution(report(a=banked, b=passed), NOW)
        self.assertEqual((result["state"], result["quotaBanked"], result["earliestCooldownS"]), ("cooldown", 1, 600))
        self.assertEqual(result["unknownAccountReasons"], {"b": "reset-passed-since-report"})
        self.assertNotIn("codex-all-banked", doctor.judge(observation(codex=report(a=banked, b=passed))))

    def test_lane_is_unknown_only_when_every_row_is(self):
        result = doctor.codex_attribution(report(a=NO_RESET, b={**NO_RESET, "lastKind": []}), NOW)
        self.assertEqual(result["state"], "unknown")
        self.assertEqual(result["reason"], "every-account-status-unknown")
        self.assertEqual(result["unknownAccountReasons"], {"a": "unavailable-without-reset", "b": "unavailable-without-reset"})
        self.assertEqual(dv.unknown_account_reason(-60, 7), "malformed-last-kind")


class RejectedIssueViewTest(unittest.TestCase):
    def test_longest_waiting_first_capped_with_counts_over_all(self):
        rejected = {f"JOV-{n}": "sensitive-text" for n in range(100, 125)}
        rejected["JOV-17791"] = "sensitive-text"
        rejected["JOV-17792"] = "route-held:frontier"
        created = {ident: NOW - 3600 for ident in rejected}
        created.update({"JOV-17791": NOW - 9 * 3600, "JOV-17792": NOW - 8 * 3600})
        del created["JOV-100"]  # unknown age sorts last
        view = dv.rejected_view(rejected, created, NOW)
        self.assertEqual(list(view["rejectedIssues"])[:2], ["JOV-17791", "JOV-17792"])
        self.assertEqual(len(view["rejectedIssues"]), dv.REJECTED_SHOWN)
        self.assertNotIn("JOV-100", view["rejectedIssues"])
        self.assertEqual(view["rejectedReasonCounts"], {"route-held": 1, "sensitive-text": 26})
        self.assertEqual(view["rejectedTotal"], 27)
        first = view["rejectedIssueDetails"][0]
        self.assertEqual((first["issue"], first["waitingS"]), ("JOV-17791", 9 * 3600))
        self.assertIn("sensitive-text-reviewed", first["nextAction"])
        self.assertIn("no qualified route", view["rejectedIssueDetails"][1]["nextAction"])
        self.assertEqual(dv.next_action("in-flight-pr"), "land or close the open PR")
        self.assertEqual(dv.next_action("something-new"), dv.GENERIC_ACTION)


ELIGIBLE = {"JOV-17788": ["codex"], "JOV-17789": ["codex"]}


class EligibleWorkUnclaimedTest(unittest.TestCase):
    def obs(self, **overrides):
        return observation(**{"_eligibleIds": ELIGIBLE, "lastClaimAt": NOW - 3 * 3600, **overrides})

    def test_first_seen_is_kept_and_unknown_eligibility_never_resets_it(self):
        since = dv.eligible_since(self.obs(), {"eligibleSince": {"JOV-17788": NOW - 10, "JOV-OLD": 1}})
        self.assertEqual(since, {"JOV-17788": NOW - 10, "JOV-17789": NOW})
        self.assertEqual(dv.eligible_since(self.obs(_eligibleIds=None), {"eligibleSince": since}), since)

    def test_fires_past_the_threshold_with_issue_reason_and_next_action(self):
        previous = {"eligibleSince": {"JOV-17788": NOW - 2.5 * 3600, "JOV-17789": NOW - 3 * 3600}}
        alerts = doctor.judge(self.obs(), previous)
        text = alerts["eligible-work-unclaimed"]
        self.assertIn("oldest JOV-17789 eligible for 180m", text)
        self.assertIn("codex: capacity-idle-with-qualified-work", text)
        self.assertIn("worker-idle.json", text)
        receipt = doctor.condition_receipts(alerts, previous, self.obs(), "test")["eligible-work-unclaimed"]
        self.assertEqual(receipt["recovery"]["action"], "dispatch-a-qualified-worker-or-clear-the-named-idle-reason")
        self.assertEqual(receipt["state"], "active")

    def test_names_the_blocking_gate_instead_of_bypassing_it(self):
        previous = {"eligibleSince": {"JOV-17788": NOW - 3 * 3600}}
        budget = {"codex": {"reason": "over-budget"}}
        text = dv.judge(self.obs(newIssueBudgetByProvider=budget), previous)["eligible-work-unclaimed"]
        self.assertIn("codex: open-pr-budget", text)
        unknown = {"state": "unknown", "reason": "every-account-status-unknown"}
        self.assertIn("account-status-unknown", dv.judge(self.obs(codexAttribution=unknown), previous)["eligible-work-unclaimed"])

    def test_silent_when_recent_claim_short_wait_or_unknown_eligibility(self):
        previous = {"eligibleSince": {"JOV-17788": NOW - 3 * 3600}}
        self.assertEqual(dv.judge(self.obs(lastClaimAt=NOW - 600), previous), {})
        self.assertEqual(dv.judge(self.obs(), {"eligibleSince": {"JOV-17788": NOW - 3600}}), {})
        self.assertEqual(dv.judge(self.obs(linearError="RuntimeError: x"), previous), {})
        self.assertEqual(dv.judge(self.obs(_eligibleIds=None), previous), {})
        self.assertEqual(dv.judge(self.obs(), None), {})


CAP_HELD = {"physical": 1032, "limit": 10, "held": True}


class ExplicitUrgentFirstContractTest(unittest.TestCase):
    """README (Tim, 2026-10-16; JOV-8022/JOV-7073): explicit Linear Urgent ranks before every
    lower-priority eligible candidate, aged or designated; only integer priority 1 is Urgent.
    Pinned at and beyond 72h, where be32e1f5b7 had promoted waiting work into the Urgent band."""

    def order(self, priority, waited_s, created=True, labels=("agent-ready", "dispatch-next", "ws:ci")):
        stamp = datetime.fromtimestamp(NOW - waited_s, tz=timezone.utc).isoformat().replace("+00:00", "Z")
        return lane.admission_order(lane.Issue("id-x", "JOV-X", "Tab indicator collapses x", "body", priority,
                                               stamp if created else "not-a-date", list(labels)), NOW)

    def test_explicit_urgent_stays_first_for_valid_missing_invalid_and_malformed_inputs(self):
        fresh_urgent = self.order(1, 60, labels=())
        for waited in (72 * 3600 - 1, 72 * 3600, 72 * 3600 + 1, 30 * 86400):
            for priority in (2, 3, 4, None, 0, -1, 5, 99, True, False, "1", 1.0):
                for created in (True, False):
                    with self.subTest(waited=waited, priority=priority, created=created):
                        self.assertLess(fresh_urgent, self.order(priority, waited, created))

    def test_age_still_orders_work_below_the_urgent_boundary(self):
        older, newer = self.order(3, 4 * 86400, labels=()), self.order(3, 3600, labels=())
        self.assertLess(older, newer)  # aging: one effective level a day, floor 1, never Urgent
        # Missing priority ages from below Low (5), so it is not starved forever by fresh Low work.
        self.assertLess(self.order(None, 4 * 86400, labels=()), self.order(4, 3600, labels=()))


class GemBlockersTest(unittest.TestCase):
    """Capy's owner evidence through 01:25Z: cap 1,032/10 held, no live claim, updater refusing.
    The alert names those blockers instead of a free seat, and a full cap stops claim churn."""

    def obs(self, **overrides):
        return observation(**{"_eligibleIds": {"JOV-17788": ["codex"]}, "lastClaimAt": None, **overrides})

    def test_full_checkout_cap_is_named_with_counts_and_the_owned_drain(self):
        previous = {"eligibleSince": {"JOV-17788": NOW - 3 * 3600}}
        text = dv.judge(self.obs(checkoutCapacity=CAP_HELD), previous)["eligible-work-unclaimed"]
        self.assertIn("codex: checkout-cap-held:1032/10", text)
        self.assertIn("JOV-16980", text)
        self.assertIn("never delete", text)
        self.assertNotIn("capacity-idle-with-qualified-work", text)
        free = {"physical": 3, "limit": 10, "held": False}
        self.assertIn("capacity-idle-with-qualified-work",
                      dv.judge(self.obs(checkoutCapacity=free), previous)["eligible-work-unclaimed"])
        self.assertIn("capacity-idle-with-qualified-work",
                      dv.judge(self.obs(checkoutCapacity=None), previous)["eligible-work-unclaimed"])

    def test_a_refusing_updater_is_named_as_blocking_fix_delivery(self):
        previous = {"eligibleSince": {"JOV-17788": NOW - 3 * 3600}}
        lag = {"behindS": 7200, "error": "mesh runtime dependency closure failed"}
        text = dv.judge(self.obs(checkoutCapacity=CAP_HELD, installLag=lag), previous)["eligible-work-unclaimed"]
        self.assertIn("fixes cannot reach this host while the updater refuses: mesh runtime dependency closure failed", text)
        self.assertNotIn("updater refuses", dv.judge(self.obs(), previous)["eligible-work-unclaimed"])

    def test_claim_is_held_only_for_local_work_at_a_known_full_cap(self):
        local = SimpleNamespace(identifier="JOV-1", title="Add resolver", description="", labels=["codex"])
        self.assertTrue(checkout_capacity.claim_held(local, CAP_HELD))
        self.assertFalse(checkout_capacity.claim_held(local, {"physical": 9, "limit": 10, "held": False}))
        self.assertFalse(checkout_capacity.claim_held(local, None))  # unknown: reserve() stays the gate


class CloudFallbackAtFullCapTest(unittest.TestCase):
    """Tim 01:42Z: route() can answer gem after the claim (unconfigured, concurrency, daily cap,
    backoff); a cloud-labelled issue must then be held like local work, not claimed and handed back."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.ledger = Path(self.tmp.name) / "cloud.jsonl"
        binary = Path(self.tmp.name) / "codex"
        env = {"LANES_CLOUD_ENABLED": "1", "CLOUD_LANE_LEDGER": str(self.ledger),
               "CODEX_CLOUD_ENV": "env-1", "CODEX_CLOUD_BINARY": str(binary)}
        self.enterContext(mock.patch.dict("os.environ", env))
        import cloud_lane
        self.main_sha = self.enterContext(mock.patch.object(cloud_lane, "ls_remote_main", return_value="b" * 40))
        self.addCleanup(checkout_capacity._SCANNED_BASE.clear)
        import cloud_lane_reservation
        self.addCleanup(cloud_lane_reservation._MINE.clear)
        self.now = time.time()  # real clock: the ledger windows are read against it
        self.issue = SimpleNamespace(identifier="JOV-9", title="Add resolver", description="",
                                     labels=["codex", "cloud-lane"])

    def add(self, issue, stage, at, **extra):
        import cloud_lane_state
        cloud_lane_state.append({"issue": issue, "stage": stage, "at": at, "provider": "codex", **extra}, self.ledger)

    def held(self, issue=None):
        return checkout_capacity.claim_held(issue or self.issue, checkout_capacity.claim_scan(lambda: dict(CAP_HELD)))

    def test_cloud_takes_it_when_configured_and_admitted(self):
        self.assertFalse(self.held())

    def test_unconfigured_provider_falls_back_to_gem_so_it_is_held(self):
        with mock.patch.dict("os.environ", {"CODEX_CLOUD_BINARY": ""}):
            self.assertTrue(self.held())
        with mock.patch.dict("os.environ", {"LANES_CLOUD_ENABLED": ""}):
            self.assertTrue(self.held())

    def test_concurrency_daily_cap_and_backoff_fall_back_to_gem_so_it_is_held(self):
        for n in (1, 2):
            self.add(f"JOV-{n}", "submitted", self.now - 60)
        self.assertTrue(self.held())  # concurrency 2/2
        self.ledger.unlink()
        for n in range(1, 9):
            self.add(f"JOV-{n}", "submitted", self.now - 3600)
            self.add(f"JOV-{n}", "pr_opened", self.now - 1800)
        self.assertTrue(self.held())  # daily cap 8/8, nothing live
        self.ledger.unlink()
        self.add("JOV-1", "limit", self.now - 60)
        self.assertTrue(self.held())  # 15m backoff after a limit hit
        self.ledger.unlink()
        self.add("JOV-1", "limit", self.now - 1000)
        self.assertFalse(self.held())  # backoff over

    def test_runs_that_end_in_the_cloud_still_claim(self):
        self.add("JOV-9", "submitted", self.now - 60)
        self.assertFalse(self.held())  # route() holds an already-submitted issue: no checkout
        self.ledger.unlink()
        self.add("JOV-9", "cloud-pending", self.now - 60, fencingToken="t", branch="cloud/jov-9-abcdef12")
        epic = SimpleNamespace(**{**vars(self.issue), "labels": ["codex", "cloud-lane", "type:epic"]})
        self.assertFalse(self.held(epic))  # live cloud claim returns the retained disposition
        self.ledger.write_text("not json\n")
        self.assertFalse(self.held())  # unreadable ledger: route() holds

    def test_a_network_outage_or_hang_reading_main_holds_the_claim(self):
        """route() answers gem when main's commit is unreadable; the claim scan reads it first."""
        self.main_sha.return_value = None
        self.assertTrue(self.held())  # outage: route() would fall back to a checkout
        self.main_sha.side_effect = subprocess.TimeoutExpired("git", 10)
        self.assertTrue(self.held())  # hang: unknown, so the claim waits
        self.main_sha.side_effect, self.main_sha.return_value = None, "b" * 40
        self.assertFalse(self.held())
        self.assertTrue(checkout_capacity.claim_held(self.issue, dict(CAP_HELD)))  # never read: unknown

    def test_the_claim_check_itself_never_reads_the_network(self):
        """It runs under claim.lock; an outage there blocked every worker's claim for up to 10s."""
        self.assertTrue(checkout_capacity.claim_held(self.issue, dict(CAP_HELD)))  # no read: unknown, held
        self.assertEqual(self.main_sha.call_count, 0)

    def test_main_is_read_once_before_claim_lock_and_never_by_the_claim_check(self):
        scan = checkout_capacity.claim_scan(lambda: dict(CAP_HELD))
        self.assertEqual(self.main_sha.call_count, 1)
        other = SimpleNamespace(**{**vars(self.issue), "identifier": "JOV-10"})
        self.assertFalse(checkout_capacity.claim_held(self.issue, scan))
        self.assertFalse(checkout_capacity.claim_held(other, scan))
        self.assertEqual(self.main_sha.call_count, 1)  # the claim check under claim.lock reads nothing
        checkout_capacity.claim_scan(lambda: {"physical": 3, "limit": 10, "held": False})
        self.assertIsNone(checkout_capacity.claim_scan(lambda: None))
        with mock.patch.dict("os.environ", {"CODEX_CLOUD_BINARY": ""}):
            checkout_capacity.claim_scan(lambda: dict(CAP_HELD))
        self.assertEqual(self.main_sha.call_count, 1)  # free cap, unknown cap or no cloud: no read

    def test_flapping_main_reads_cannot_repeat_claim_and_hand_back(self):
        """Tim 02:20Z hypothesis: the scan's read of main succeeds, route()'s own read fails, so
        route() answers gem and the claimed run needs the checkout the cap refuses; every pass
        that flaps this way would claim and hand back the same issue again."""
        import cloud_lane
        import cloud_lane_dispatch
        runner = SimpleNamespace(render_prompt=lambda *a, **k: "do it", context_pack=lambda *a, **k: "",
                                 prior_attempts_context=lambda *a, **k: "", machine_gate=lambda *a, **k: "")
        submitted = subprocess.CompletedProcess([], 0, "task_abc12345\n", "")
        verdicts = []
        for _ in range(2):  # two claim passes, each flapping the same way
            self.main_sha.side_effect = ["b" * 40, None]  # scan read succeeds, route's read fails
            scan = checkout_capacity.claim_scan(lambda: dict(CAP_HELD))
            if checkout_capacity.claim_held(self.issue, scan):
                verdicts.append("held")
                continue
            with mock.patch.object(cloud_lane, "stream_run", return_value=submitted):
                gate = cloud_lane_dispatch.execution_gate(runner, SimpleNamespace(), self.issue, None, "codex",
                                                          {"fencingToken": "tok"})
            verdicts.append(gate["verdict"] if gate else "local-run-at-full-cap")
        # The first pass is submitted to the cloud on the base the scan read; the second finds that
        # live claim, which execution_gate returns as the retained disposition, never a checkout.
        self.assertEqual(verdicts, ["cloud-pending", "cloud-pending"])
        stages = [e["stage"] for e in cloud_lane.read(self.ledger) if e["issue"] == "JOV-9"]
        self.assertEqual(stages, ["submitted", "cloud-pending"])  # one submission, never two

    def test_the_admitted_base_is_reused_only_while_fresh_and_never_from_a_free_cap_scan(self):
        checkout_capacity.claim_scan(lambda: dict(CAP_HELD))
        self.assertEqual(checkout_capacity.scanned_main_sha(), "b" * 40)
        with mock.patch.object(checkout_capacity.time, "monotonic",
                               return_value=time.monotonic() + checkout_capacity.SCANNED_BASE_MAX_AGE_S + 1):
            self.assertIsNone(checkout_capacity.scanned_main_sha())  # stale: route() reads main itself
        checkout_capacity.claim_scan(lambda: {"physical": 3, "limit": 10, "held": False})
        self.assertIsNone(checkout_capacity.scanned_main_sha())  # a later scan at a free cap clears it
        self.main_sha.return_value = None
        checkout_capacity.claim_scan(lambda: dict(CAP_HELD))
        self.assertIsNone(checkout_capacity.scanned_main_sha())  # an unreadable scan sets nothing

    def test_another_route_between_claim_and_route_cannot_take_the_reserved_last_seat(self):
        """Tim 03:05Z: the scan's admission reserves the seat (cloud_lane_reservation), so another
        worker's route() between this claim and its own route() is refused instead of this claim
        answering gem and being handed back; the race no longer repeats under slot churn."""
        import cloud_lane
        self.add("JOV-1", "submitted", self.now - 60)
        self.assertFalse(self.held())  # one cloud seat free at admission, and now reserved
        def ran(cmd):
            return subprocess.CompletedProcess(cmd, 0, "task_abc", "")
        other = cloud_lane.route("JOV-2", "codex", self.issue.labels, "Add resolver", "do it", run=ran,
                                 main_sha="b" * 40, path=self.ledger, now=lambda: self.now)
        self.assertEqual(other, {"route": "gem", "reason": "concurrency"})
        decision = cloud_lane.route("JOV-9", "codex", self.issue.labels, "Add resolver", "do it", run=ran,
                                    path=self.ledger, now=lambda: self.now, fencing_token="tok")
        self.assertEqual((decision["route"], decision["baseSha"]), ("cloud", "b" * 40))
        self.assertFalse(any(e["issue"] == "JOV-2" for e in cloud_lane.read(self.ledger)))

    def test_epic_without_a_live_cloud_claim_runs_locally_so_it_is_held(self):
        epic = SimpleNamespace(**{**vars(self.issue), "labels": ["codex", "cloud-lane", "type:epic"]})
        self.assertTrue(self.held(epic))


class ClaimLeaseRecoveryTest(unittest.TestCase):
    """Existing lease semantics (linear_sync claims + ownership run leases), pinned as regressions."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.state = Path(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()

    def claim_at(self, at, lane_name="codex", n=1):
        with mock.patch.object(ls.time, "time", return_value=at):
            return ls.claim(self.state, f"id-{n}", f"JOV-{n}", lane_name)

    def reconcile(self, at):
        def git(*_args, **_kwargs):
            return SimpleNamespace(returncode=0, stdout="", stderr="")
        return ownership.reconcile(self.state, self.state, frozenset(), run=git, now=at)

    def test_duplicate_claim_on_an_active_claim_is_refused(self):
        self.assertTrue(self.claim_at(NOW))
        self.assertFalse(self.claim_at(NOW + 1, "devin"))
        self.assertEqual(ls._claims(self.state)["id-1"]["lane"], "codex")

    def test_lost_lease_past_claim_ttl_is_released_and_reclaimable(self):
        self.assertTrue(self.claim_at(NOW - lane.CLAIM_TTL_S - 1))
        ownership.acquire_run_lease(self.state, "id-1", "JOV-1", "codex").close()  # the worker died
        self.assertEqual(self.reconcile(NOW)["claimsReleased"], ["JOV-1"])
        self.assertEqual(ls._claims(self.state)["id-1"]["reason"], "ownership:no-live-lease")
        self.assertTrue(self.claim_at(NOW + 1, "devin"))

    def test_live_lease_keeps_the_claim_and_a_never_leased_claim_waits_the_legacy_window(self):
        self.assertTrue(self.claim_at(NOW - lane.CLAIM_TTL_S - 1))
        held = ownership.acquire_run_lease(self.state, "id-1", "JOV-1", "codex")
        try:
            self.assertEqual(self.reconcile(NOW)["claimsReleased"], [])
            self.assertFalse(self.claim_at(NOW + 1, "devin"))
        finally:
            held.close()
        self.assertTrue(self.claim_at(NOW - lane.CLAIM_TTL_S - 1, n=2))  # never took a run lease
        self.assertEqual(self.reconcile(NOW)["claimsReleased"], ["JOV-1"])
        later = NOW - lane.CLAIM_TTL_S - 1 + ownership.LEGACY_RUN_GRACE_S
        self.assertEqual(self.reconcile(later)["claimsReleased"], ["JOV-2"])

    def test_claims_survive_a_restart_and_are_honored_by_a_fresh_process(self):
        self.assertTrue(self.claim_at(time.time()))
        stored = json.loads((self.state / "linear" / "claims.json").read_text())
        self.assertEqual(stored["claims"]["id-1"]["status"], "active")
        script = ("import sys; from pathlib import Path; sys.path.insert(0, sys.argv[1]); import linear_sync as ls; "
                  "print(ls.claim(Path(sys.argv[2]), 'id-1', 'JOV-1', 'devin'), ls.claim_status(Path(sys.argv[2]), 'id-1'))")
        out = subprocess.run([sys.executable, "-c", script, str(LANES), str(self.state)],
                             capture_output=True, text=True, timeout=60, check=True).stdout.split()
        self.assertEqual(out, ["False", "active"])


if __name__ == "__main__":
    unittest.main()
