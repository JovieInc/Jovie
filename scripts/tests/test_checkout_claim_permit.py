"""JOV-17787: the claim permit that charges a checkout seat from the claim scan to reserve().

Without it a claim admitted at a free checkout cap can find the cap full when its run reserves a
checkout (another worker took the seat in between), end disk-held and go back to Todo, and that
repeats under churn. Offline: a temporary inventory and real child processes stand in for Gem.

Run with:
    python3 -m pytest scripts/tests/test_checkout_claim_permit.py -v
"""
import json
import os
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
LANES = ROOT / "scripts/lanes"
sys.path.insert(0, str(LANES))
import checkout_capacity as cc

TOKEN_A, TOKEN_B = "a" * 32, "b" * 32

# The churn harness, inline so the release bundle needs no extra file: WORKERS processes loop
# scan -> claim -> prepare -> reserve a checkout -> work -> release over a temporary inventory.
CHURN = r"""
# JOV-17787 checkout-cap churn harness (test_checkout_claim_permit), same scenario on any commit.
# Real checkout_capacity (claim_scan, claim_held, reserve, release) over a temporary inventory:
# LEGACY directories stay put, LIMIT is the real 10, WORKERS processes loop scan -> claim ->
# prepare -> reserve a checkout -> work -> remove -> release. A capacity refusal at reserve() is
# the run's disk-held hand-back. argv: <lanes dir> <seconds> [workers] [legacy]
import json
import subprocess
import sys
import tempfile
import textwrap
import time
from pathlib import Path

lanes, seconds = sys.argv[1], float(sys.argv[2])
workers = int(sys.argv[3]) if len(sys.argv) > 3 else 6
legacy = int(sys.argv[4]) if len(sys.argv) > 4 else 7
root = Path(tempfile.mkdtemp()); inv = root / "inventory"; inv.mkdir()
for n in range(legacy):
    (inv / f"legacy-{n}").mkdir()
WORKER = textwrap.dedent('''
    import json, os, random, sys, time
    from pathlib import Path
    from types import SimpleNamespace
    sys.path.insert(0, sys.argv[1])
    import checkout_capacity as cc
    root, tag, stop = Path(sys.argv[2]), sys.argv[3], Path(sys.argv[4])
    inv = root / "inventory"
    cc.HOST = "gem"
    os.environ.pop("LANES_SELFTEST", None); os.environ.pop("LANES_EXECUTION_BACKEND", None)
    cc.state_root = lambda: root / "state"
    cc._gem_inventory = lambda: {str(p.resolve()) for p in inv.iterdir()}
    cc.Capacity.__init__.__defaults__ = (cc._process_identity, lambda repo: set())
    random.seed(tag)
    out = dict(claims=0, handbacks=0, ran=0, held_scans=0, peak=0)
    n = 0
    while not stop.exists():
        n += 1
        issue = SimpleNamespace(identifier=f"{tag}-{n}", labels=["agent-ready"], title="t", description="")
        scan = cc.claim_scan()
        held = cc.claim_held(issue, scan)
        cc.keep_reservation(None if held else issue.identifier)
        if held:
            out["held_scans"] += 1; time.sleep(0.01); continue
        out["claims"] += 1
        time.sleep(random.uniform(0.02, 0.08))  # claim -> run_issue -> add_worktree
        checkout = inv / issue.identifier
        try:
            cc.reserve(root / "repo", checkout, claim=issue.identifier)
        except cc.CheckoutCapacityError:
            out["handbacks"] += 1  # verdict disk-held: back to Todo
            getattr(cc, "release_claim", lambda *a: None)(issue.identifier)
            continue
        checkout.mkdir()
        out["peak"] = max(out["peak"], len(list(inv.iterdir())))
        time.sleep(random.uniform(0.05, 0.15))  # the agent works in the checkout
        checkout.rmdir()
        cc.release(root / "repo", checkout)
        getattr(cc, "release_claim", lambda *a: None)(issue.identifier)
        out["ran"] += 1
    print(json.dumps(out), flush=True)
''')
(root / "repo").mkdir()
stop = root / "stop"
procs = [subprocess.Popen([sys.executable, "-I", "-c", WORKER, lanes, str(root), f"W{k}", str(stop)],
                          stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True) for k in range(workers)]
time.sleep(seconds); stop.touch()
rows = []
for p in procs:
    out, err = p.communicate(timeout=120)
    if p.returncode or not out.strip():
        print("worker failed:", err[-2000:]); sys.exit(1)
    rows.append(json.loads(out))
total = {k: sum(r[k] for r in rows) for k in rows[0]}
total["peak"] = max(r["peak"] for r in rows)
print(f"workers={workers} legacy={legacy} limit=10 seconds={seconds}")
for k, r in enumerate(rows):
    print(f"  W{k}: {r}")
print(f"claims={total['claims']} ran={total['ran']} capacity hand-backs={total['handbacks']} "
      f"held scans={total['held_scans']} peak directories={total['peak']} (limit 10)")
print(json.dumps(total))
"""


class ClaimPermitFixture(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.base = Path(self.tmp.name)
        self.inv = self.base / "inventory"
        self.inv.mkdir()
        self.repo = self.base / "repo"
        self.repo.mkdir()
        self.starts = {101: "s101", 102: "s102", 103: "s103"}
        cc._CLAIMS.clear()
        self.addCleanup(cc._CLAIMS.clear)

    def capacity(self):
        return cc.Capacity(self.base / "state", lambda: {str(p.resolve()) for p in self.inv.iterdir()},
                           identity=lambda pid: self.starts.get(pid), registered=lambda repo: set())

    def legacy(self, n):
        for k in range(n):
            (self.inv / f"legacy-{k}").mkdir()

    def claims_file(self):
        path = self.base / "state" / cc.CLAIMS_FILE
        return json.loads(path.read_text()) if path.exists() else {}

    def module_on_gem(self):
        """Point the module's real entry points at this inventory, as on Gem."""
        patches = [patch.object(cc, "HOST", "gem"), patch.object(cc, "state_root", lambda: self.base / "state"),
                   patch.object(cc, "_gem_inventory", lambda: {str(p.resolve()) for p in self.inv.iterdir()}),
                   patch.object(cc.Capacity.__init__, "__defaults__", (cc._process_identity, lambda repo: set())),
                   patch.dict(os.environ, {"LANES_SELFTEST": "", "LANES_EXECUTION_BACKEND": ""})]
        for item in patches:
            item.start()
            self.addCleanup(item.stop)


class FlipRaceTest(ClaimPermitFixture):
    def test_a_claim_permit_keeps_the_last_seat_from_another_workers_reserve(self):
        self.legacy(9)
        cap = self.capacity()
        self.assertTrue(cap.hold_claim("JOV-A", 101, TOKEN_A, time.time()))
        with self.assertRaisesRegex(cc.CheckoutCapacityError, "ten permits occupied"):
            cap.reserve(self.repo, self.inv / "other", 102)  # another worker's run, no claim permit
        cap.reserve(self.repo, self.inv / "jov-a", 101, own=TOKEN_A)  # the claimed run gets its seat
        self.assertEqual(self.claims_file(), {})  # consumed by the permit
        self.assertEqual(len(list((self.base / "state").glob("*.json"))), 1)

    def test_admission_counts_directories_permits_and_claim_permits(self):
        self.legacy(7)
        cap = self.capacity()
        cap.reserve(self.repo, self.inv / "run-1", 103)  # permit whose directory does not exist yet
        self.assertTrue(cap.hold_claim("JOV-A", 101, TOKEN_A, 100.0))
        self.assertEqual(cap.occupancy(100.0), 9)
        self.assertTrue(cap.hold_claim("JOV-B", 102, TOKEN_B, 100.0))
        self.assertEqual(cap.occupancy(100.0), 10)
        self.assertFalse(cap.hold_claim("JOV-C", 103, "c" * 32, 100.0))  # waits: no hand-back later

    def test_one_issue_has_at_most_one_live_claim_permit(self):
        cap = self.capacity()
        self.assertTrue(cap.hold_claim("JOV-A", 101, TOKEN_A, 100.0))
        self.assertFalse(cap.hold_claim("JOV-A", 102, TOKEN_B, 100.0))
        self.assertTrue(cap.hold_claim("JOV-A", 101, TOKEN_A, 101.0))  # the owner renews its own
        self.assertEqual(list(self.claims_file()), [TOKEN_A])

    def test_a_foreign_token_cannot_spend_another_claims_seat(self):
        self.legacy(9)
        cap = self.capacity()
        cap.hold_claim("JOV-A", 101, TOKEN_A, time.time())
        with self.assertRaises(cc.CheckoutCapacityError):
            cap.reserve(self.repo, self.inv / "x", 102, own=TOKEN_B)
        self.assertEqual(list(self.claims_file()), [TOKEN_A])


class CrashRestartExpiryTest(ClaimPermitFixture):
    def test_a_dead_owner_rebooted_host_or_reused_pid_frees_the_seat(self):
        self.legacy(9)
        cap = self.capacity()
        cap.hold_claim("JOV-A", 101, TOKEN_A, time.time())
        for change in ({"pid": 101, "start": None}, {"pid": 101, "start": "reused"}):
            with self.subTest(change=change):
                self.starts[101] = change["start"]
                self.assertEqual(cap.occupancy(time.time()), 9)
                self.starts[101] = "s101"
        claims = self.claims_file()
        if claims:
            row = next(iter(claims.values()))
            (self.base / "state" / cc.CLAIMS_FILE).write_text(json.dumps({TOKEN_A: dict(row, boot="old-boot")}))
        self.assertEqual(cap.occupancy(time.time()), 9)  # a claim from before a reboot never counts

    def test_slow_work_before_the_run_never_expires_a_live_owners_seat(self):
        """Audit gap 2: a conflict pass or fetch can outlast any clock; the seat is the owner's."""
        self.legacy(9)
        cap = self.capacity()
        cap.hold_claim("JOV-A", 101, TOKEN_A, 100.0)  # admitted long ago
        self.assertEqual(cap.occupancy(), 10)
        self.assertFalse(cap.hold_claim("JOV-B", 102, TOKEN_B, time.time()))
        self.assertTrue(cap.reserve(self.repo, self.inv / "jov-a", 101, own=TOKEN_A))  # still its seat

    def test_a_crash_between_the_permit_and_the_claim_drop_cannot_overfill(self):
        self.legacy(8)
        cap = self.capacity()
        cap.hold_claim("JOV-A", 101, TOKEN_A, time.time())
        saved = (self.base / "state" / cc.CLAIMS_FILE).read_text()
        self.assertTrue(cap.reserve(self.repo, self.inv / "jov-a", 101, own=TOKEN_A))
        (self.base / "state" / cc.CLAIMS_FILE).write_text(saved)  # the drop never landed
        self.assertEqual(cap.occupancy(time.time()), 10)  # counted twice while the owner lives: never under
        self.starts[101] = None  # the crash: the owner is gone before git made the directory
        self.assertEqual(cap.occupancy(time.time()), 8)  # its claim and its unused permit both lapse

    def test_a_failed_drop_after_the_permit_never_hands_the_run_back(self):
        """Audit gap 6: the permit stands, the run goes on, and the owner drops the claim later."""
        self.legacy(8)
        self.module_on_gem()
        cc.hold_claim("JOV-A")
        real = cc.claim_permits.write
        def fail_drop(cap, rows, loaded):
            if not rows and loaded:
                raise OSError("disk full")
            return real(cap, rows, loaded)
        with patch.object(cc.claim_permits, "write", side_effect=fail_drop):
            cc.reserve(self.repo, self.inv / "jov-a", claim="JOV-A")  # no CheckoutCapacityError
        self.assertIn("JOV-A", cc._CLAIMS)  # token kept, so the run's end retries the drop
        self.assertTrue(cc.release_claim("JOV-A"))
        self.assertEqual(self.claims_file(), {})

    def test_a_failed_release_keeps_the_token_for_the_next_try(self):
        self.legacy(1)
        self.module_on_gem()
        cc.hold_claim("JOV-A")
        with patch.object(cc.Capacity, "drop_claim", side_effect=OSError("disk full")):
            self.assertFalse(cc.release_claim("JOV-A"))
        self.assertIn("JOV-A", cc._CLAIMS)
        self.assertTrue(cc.release_claim("JOV-A"))
        self.assertEqual(self.claims_file(), {})

    def test_a_worker_gives_every_seat_back_before_it_re_execs(self):
        """A re-exec keeps the pid and start time but loses the token, so lane_runner.reexec()
        releases first; the new image never inherits a seat it cannot use or release."""
        self.legacy(9)
        self.module_on_gem()
        self.assertTrue(cc.hold_claim("JOV-A"))
        import lane_runner
        with patch.object(lane_runner.os, "execv") as execv, patch.object(lane_runner.lifecycle, "prepare_reexec"), \
                patch.object(lane_runner.lifecycle, "draining", return_value=False):
            lane_runner.reexec(SimpleNamespace(state=self.base / "lane-state"), "codex")
        execv.assert_called_once()
        self.assertEqual((cc._CLAIMS, self.claims_file()), ({}, {}))


class RealOwnerProcessTest(ClaimPermitFixture):
    CHILD = """
import os, sys
from pathlib import Path
sys.path.insert(0, sys.argv[1])
import checkout_capacity as cc
root, inv = Path(sys.argv[2]), Path(sys.argv[3])
cc.HOST = "gem"
cc.state_root = lambda: root / "state"
cc._gem_inventory = lambda: {str(p.resolve()) for p in inv.iterdir()}
print(cc.hold_claim("JOV-DEAD"), flush=True)
os._exit(0)  # a crash: no release, no reserve
"""

    def test_a_real_owner_process_that_dies_frees_its_seat(self):
        self.legacy(9)
        self.module_on_gem()
        out = subprocess.run([sys.executable, "-I", "-c", self.CHILD, str(LANES), str(self.base), str(self.inv)],
                             capture_output=True, text=True, timeout=60, check=False,
                             env={**os.environ, "LANES_SELFTEST": "", "LANES_EXECUTION_BACKEND": ""})
        self.assertEqual(out.stdout.strip(), "True", out.stderr)
        self.assertEqual([row["issue"] for row in self.claims_file().values()], ["JOV-DEAD"])
        self.assertTrue(cc.hold_claim("JOV-LIVE"))  # the dead owner's seat is free again
        self.assertEqual([row["issue"] for row in self.claims_file().values()], ["JOV-LIVE"])


class SeatTheftTest(ClaimPermitFixture):
    def test_another_checkout_in_the_claiming_process_cannot_spend_the_claims_seat(self):
        """Audit gap 1: worker_with_slot's conflict pass reserves a checkout between the claim scan
        and run_issue. Only the run's own checkout, named by its issue, spends the claim's seat."""
        self.legacy(9)
        self.module_on_gem()
        self.assertTrue(cc.hold_claim("JOV-X"))
        with self.assertRaises(cc.CheckoutCapacityError):  # the conflict pass waits instead
            cc.reserve(self.repo, self.inv / "detconflict-pr1")
        self.assertIn("JOV-X", cc._CLAIMS)
        cc.reserve(self.repo, self.inv / "jov-x-run", claim="JOV-X")  # the claimed run gets its seat
        self.assertEqual((cc._CLAIMS, self.claims_file()), ({}, {}))

    def test_a_label_event_or_binding_claim_takes_a_seat_or_waits(self):
        """Audit gaps 3 and 5: these claims always need a local checkout."""
        self.legacy(9)
        self.module_on_gem()
        self.assertFalse(cc.local_claim_held("JOV-EV"))  # the last seat, now this claim's
        self.assertTrue(cc.local_claim_held("JOV-BIND"))  # none left: the claim waits
        self.assertEqual([row["issue"] for row in self.claims_file().values()], ["JOV-EV"])


class SchemaAndReadersTest(ClaimPermitFixture):
    def test_permit_readers_never_see_a_claim_permit(self):
        self.legacy(2)
        cap = self.capacity()
        cap.reserve(self.repo, self.inv / "run-1", 103)
        cap.hold_claim("JOV-A", 101, TOKEN_A, time.time())
        self.assertEqual([p.name for p in (self.base / "state").glob("*.json")],
                         [cap._record_path(str((self.inv / "run-1").resolve())).name])
        self.assertTrue(cap.release(self.repo, self.inv / "run-1"))  # release reads permits only
        cap.reserve(self.repo, self.inv / "run-2", 103)
        self.starts[103] = None  # that permit's owner died; adoption reads permits only
        self.assertIsNone(cap.adopt_interrupted(102))
        self.assertEqual(list((self.base / "state").glob("*.json")), [])
        self.assertEqual(list(self.claims_file()), [TOKEN_A])  # the claim permit is untouched

    def test_a_malformed_claims_file_is_set_aside_and_permits_still_count(self):
        self.legacy(9)
        cap = self.capacity()
        state = self.base / "state"
        state.mkdir(mode=0o700)
        for bad in ("{not json", json.dumps({TOKEN_A: {"issue": "JOV-A"}}), json.dumps([1]),
                    json.dumps({"short": {"issue": "x", "pid": 1, "start": "s", "boot": "", "at": 1, "expiresAt": 2}})):
            with self.subTest(bad=bad):
                (state / cc.CLAIMS_FILE).write_text(bad)
                self.assertEqual(cap.occupancy(time.time()), 9)
        self.assertTrue(any(p.name.startswith(cc.CLAIMS_FILE + ".corrupt-") for p in state.iterdir()))
        cap.reserve(self.repo, self.inv / "x", 101)
        with self.assertRaises(cc.CheckoutCapacityError):
            cap.reserve(self.repo, self.inv / "y", 102)  # never past the cap


class ClaimScanTest(ClaimPermitFixture):
    def issue(self, identifier):
        return SimpleNamespace(identifier=identifier, labels=["agent-ready"], title="t", description="")

    def test_the_scan_charges_the_seat_and_gives_back_one_it_did_not_claim(self):
        self.legacy(8)
        self.module_on_gem()
        scan = cc.claim_scan()
        self.assertEqual((scan["held"], scan["occupied"]), (False, 8))
        self.assertFalse(cc.claim_held(self.issue("JOV-A"), scan))
        self.assertFalse(cc.claim_held(self.issue("JOV-B"), scan))
        self.assertTrue(cc.claim_held(self.issue("JOV-C"), scan))  # no seat left: waits, no hand-back
        cc.keep_reservation("JOV-B")  # the scan claimed JOV-B only
        self.assertEqual([row["issue"] for row in self.claims_file().values()], ["JOV-B"])
        self.assertTrue(cc.claim_scan()["held"] is False)
        cc.reserve(self.repo, self.inv / "jov-b", claim="JOV-B")  # the claimed run uses its own seat
        self.assertEqual(self.claims_file(), {})
        cc.keep_reservation(None)
        cc.release_claim("JOV-B")  # idempotent

    def test_claim_permits_make_the_scan_see_a_full_cap(self):
        self.legacy(8)
        self.module_on_gem()
        cc.hold_claim("JOV-A")
        cc.hold_claim("JOV-B")
        self.assertEqual((cc.claim_scan()["held"], cc.observe()["held"]), (True, False))

    def test_an_explicit_owner_pid_never_spends_this_processes_claim(self):
        self.legacy(9)
        self.module_on_gem()
        cc.hold_claim("JOV-A")
        with self.assertRaises(cc.CheckoutCapacityError):
            cc.reserve(self.repo, self.inv / "preflight", os.getpid())  # the CLI's --pid path
        self.assertIn("JOV-A", cc._CLAIMS)


class ConcurrentCapChurnTest(unittest.TestCase):
    def test_concurrent_workers_never_hand_back_for_capacity_or_overfill(self):
        out = subprocess.run([sys.executable, "-I", "-c", CHURN, str(LANES), "4", "6", "7"],
                             capture_output=True, text=True, timeout=240, check=False)
        self.assertEqual(out.returncode, 0, out.stderr[-3000:] + out.stdout[-3000:])
        total = json.loads(out.stdout.strip().splitlines()[-1])
        self.assertGreater(total["claims"], 20)
        self.assertEqual(total["handbacks"], 0, total)
        self.assertEqual(total["ran"], total["claims"])
        self.assertLessEqual(total["peak"], cc.LIMIT)


if __name__ == "__main__":
    unittest.main()
