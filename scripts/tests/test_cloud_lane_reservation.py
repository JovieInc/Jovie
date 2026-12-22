"""JOV-17787: the fenced cloud-slot reservation between the claim scan and route().

Offline: the pinned CLI is an injected fake and owner processes are real child processes, so
liveness, crashes and fencing run against /proc exactly as on Gem.

Run with:
    python3 -m pytest scripts/tests/test_cloud_lane_reservation.py -v
"""
import json
import os
import subprocess
import sys
import tempfile
import textwrap
import time
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
LANES = ROOT / "scripts/lanes"
sys.path.insert(0, str(LANES))
import checkout_capacity
import cloud_lane as c
import cloud_lane_reservation as r
import cloud_lane_state as s

BASE = "b" * 40
CAP = s.LIMITS["codex"]["concurrent"]


def done(task="task_abc"):
    return lambda cmd: subprocess.CompletedProcess(cmd, 0, task, "")


class Issue:
    def __init__(self, identifier, labels=("cloud-lane",), title="fix typo", description=""):
        self.identifier, self.labels, self.title, self.description = identifier, list(labels), title, description


# A child that routes through the real module under the real ledger lock.
CHILD = textwrap.dedent("""
    import json, os, subprocess, sys, time
    sys.path.insert(0, sys.argv[1])
    import cloud_lane as c, cloud_lane_reservation as r
    path, mode, args = sys.argv[2], sys.argv[3], json.loads(sys.argv[4])
    if args.get("per_day"):  # churn rounds lift only the daily cap; concurrency stays the real one
        c.LIMITS_REF = __import__("cloud_lane_state").LIMITS
        c.LIMITS_REF["codex"]["per_day"] = args["per_day"]
    run = lambda cmd: subprocess.CompletedProcess(cmd, 0, "task_" + args.get("tag", "x"), "")
    if mode == "reserve-then-exit":
        print(r.reserve(args["issue"], "codex", "b" * 40, time.time(), path), flush=True)
        os._exit(0)  # a crash: no release, no route
    if mode == "reserve-wait-route":
        print(r.reserve(args["issue"], "codex", "b" * 40, time.time(), path), flush=True)
        while not os.path.exists(args["go"]):
            time.sleep(0.01)
        out = c.route(args["issue"], "codex", ["cloud-lane"], "typo", "do it", run=run, path=path,
                      fencing_token="tok")
        print(json.dumps(out), flush=True)
    if mode == "churn":
        # Fill every free slot with fresh issues and free them again, as fast as possible.
        stop, n, wins = args["stop"], 0, 0
        while not os.path.exists(stop):
            n += 1
            issue = f"{args['tag']}-{n}"
            out = c.route(issue, "codex", ["cloud-lane"], "typo", "do it", run=run, path=path,
                          fencing_token="tok", main_sha="b" * 40)
            if out["route"] == "cloud":
                wins += 1
                time.sleep(0.002)
                with r.ledger_lock(path):
                    c.append({"issue": issue, "provider": "codex", "stage": "pr_opened",
                              "repo": c.REPO, "at": time.time()}, path)
        print(json.dumps({"tries": n, "wins": wins}), flush=True)
""")


class ReservationFixture(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.p = Path(self.tmp.name) / "cloud-lane.jsonl"
        env = patch.dict(os.environ, {"CODEX_CLOUD_ENV": "env_test", "CODEX_CLOUD_BINARY": "/real/codex",
                                      "CLOUD_LANE_LEDGER": str(self.p), "LANES_CLOUD_ENABLED": "1"})
        env.start()
        self.addCleanup(env.stop)
        r._MINE.clear()
        self.addCleanup(r._MINE.clear)
        self.addCleanup(checkout_capacity._SCANNED_BASE.clear)

    def live_task(self, issue, at=1.0):
        c.append({"issue": issue, "task": issue, "provider": "codex", "stage": "submitted",
                  "repo": c.REPO, "env": "env_test", "baseSha": BASE, "attempt": 1, "at": at}, self.p)

    def finish(self, issue, at=2.0):
        c.append({"issue": issue, "provider": "codex", "stage": "pr_opened", "repo": c.REPO, "at": at}, self.p)

    def route(self, issue, t, main_sha=BASE, run=None):
        return c.route(issue, "codex", ["cloud-lane"], "fix typo", "do it", run=run or done(),
                       now=lambda: t, main_sha=main_sha, path=self.p, fencing_token="tok")

    def sidecar(self):
        return json.loads(r.sidecar(self.p).read_text()) if r.sidecar(self.p).exists() else {}

    def child(self, mode, **args):
        return subprocess.Popen([sys.executable, "-c", CHILD, str(LANES), str(self.p), mode, json.dumps(args)],
                                stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)


class LastSlotRaceTest(ReservationFixture):
    def test_a_reserved_last_slot_cannot_be_taken_by_another_route(self):
        self.live_task("J-LIVE")  # one of the two slots is busy
        self.assertEqual(r.reserve("J-X", "codex", BASE, 100.0, self.p), "ok")
        # Another worker's claim reaches route() first: the reserved slot is not free to it.
        self.assertEqual(self.route("J-Y", 101.0), {"route": "gem", "reason": "concurrency"})
        out = self.route("J-X", 102.0)
        self.assertEqual(out["route"], "cloud")
        self.assertEqual(self.sidecar(), {})  # consumed
        self.assertEqual([e["issue"] for e in c.read(self.p) if e["stage"] == "submitted"], ["J-LIVE", "J-X"])

    def test_a_second_reservation_is_refused_while_every_slot_is_charged(self):
        self.live_task("J-LIVE")
        self.assertEqual(r.reserve("J-X", "codex", BASE, 100.0, self.p), "ok")
        r._MINE.pop("J-X")  # a different process image: it does not hold J-X's token
        self.assertEqual(r.reserve("J-Z", "codex", BASE, 100.5, self.p), "concurrency")
        self.assertEqual(r.reserve("J-X", "codex", BASE, 100.5, self.p), "reserved-elsewhere")

    def test_the_held_cap_claim_scan_reserves_and_a_second_scanner_then_holds(self):
        self.live_task("J-LIVE")
        held = {"held": True, "_cloudMainSha": BASE}
        self.assertFalse(checkout_capacity.claim_held(Issue("J-X"), dict(held)))  # claims, slot reserved
        self.assertIn("J-X", self.sidecar())
        self.assertTrue(checkout_capacity.claim_held(Issue("J-Y"), dict(held)))  # waits: no hand-back
        # The claimed run routes on its admission's base even when the scan's base expired.
        checkout_capacity._SCANNED_BASE.clear()
        with patch.object(c, "ls_remote_main", side_effect=AssertionError("no second read")):
            out = c.route("J-X", "codex", ["cloud-lane"], "fix typo", "do it", run=done(),
                          path=self.p, fencing_token="tok")
        self.assertEqual((out["route"], out["baseSha"]), ("cloud", BASE))

    def test_an_unclaimed_reservation_is_given_back_after_the_scan(self):
        held = {"held": True, "_cloudMainSha": BASE}
        self.assertFalse(checkout_capacity.claim_held(Issue("J-X"), dict(held)))
        self.assertFalse(checkout_capacity.claim_held(Issue("J-W"), dict(held)))
        checkout_capacity.keep_reservation("J-W")  # the scan claimed J-W only
        self.assertEqual(set(self.sidecar()), {"J-W"})
        checkout_capacity.keep_reservation(None)  # e.g. linear_sync.claim refused J-W
        self.assertEqual(self.sidecar(), {})

    def test_every_route_outcome_after_a_reservation_frees_or_consumes_it(self):
        r.reserve("J-X", "codex", BASE, 100.0, self.p)
        out = c.route("J-X", "codex", ["cloud-lane", "security"], "fix", "do it", run=done(),
                      now=lambda: 101.0, path=self.p)
        self.assertEqual(out["route"], "gem")  # a gate refused before the lock: execute_claimed_issue releases
        import cloud_lane_dispatch
        runner = type("R", (), {"epics": type("E", (), {"is_epic": staticmethod(lambda i: False)}),
                                "run_issue": staticmethod(lambda *a: {"verdict": "failed"}),
                                "file_overlap": type("F", (), {"release_task": staticmethod(lambda *a: None)})})
        cloud_lane_dispatch.execute_claimed_issue(runner, type("H", (), {"state": None, "repo": None}),
                                                  "n", {}, None, Issue("J-X"))
        self.assertEqual(self.sidecar(), {})
        # Refused under the lock (here a daily cap reached by others): dropped in the same lock.
        for n in range(s.LIMITS["codex"]["per_day"]):
            self.live_task(f"D-{n}", at=200.0)
            self.finish(f"D-{n}", at=201.0)
        r._MINE["J-Q"] = "0" * 32
        r._write(self.p, {"J-Q": {"token": "0" * 32, "provider": "codex", "at": 300.0, "expiresAt": 900.0,
                                  "baseSha": BASE, **r.owner()}})
        self.assertEqual(self.route("J-Q", 301.0)["reason"], "daily-cap")
        self.assertEqual(self.sidecar(), {})


class SchemaAndReadersTest(ReservationFixture):
    def readers(self):
        events = c.read(self.p)
        return {"read": events, "live_claim": [c.live_claim(i, self.p) for i in ("J-1", "J-X")],
                "evidence": c.read_evidence(self.p),
                "origin": [c.is_cloud_origin({"headRefName": b}, c.read_evidence(self.p))
                           for b in ("cloud/j-1-task_abc", "feature", "jov-x")],
                "stats": c.stats(events), "admit": c.admit("codex", 500.0, events),
                "remote": c._remote_for("J-1", self.p), "bytes": self.p.read_bytes()}

    def test_the_ledger_and_every_ledger_reader_are_unchanged_by_a_reservation(self):
        c._disposition("J-1", "codex", "cloud-pending", "submitted", self.p, 1.0, task="task_abc",
                       branch="cloud/j-1-task_abc", fencing_token="tok")
        before = self.readers()
        self.assertEqual(r.reserve("J-X", "codex", BASE, 400.0, self.p), "ok")
        self.assertEqual(self.readers(), before)
        self.assertTrue(r.sidecar(self.p).exists())
        self.assertNotIn("reserved", s.STAGES)  # no new ledger stage: old readers never meet one

    def test_the_sidecar_schema_is_strict(self):
        r.reserve("J-X", "codex", BASE, 400.0, self.p)
        good = self.sidecar()["J-X"]
        bad = [dict(good, token="X" * 32), dict(good, token="a" * 31), dict(good, pid=True),
               dict(good, pid=0), dict(good, expiresAt=good["at"]), dict(good, baseSha="b" * 39),
               dict(good, extra=1), {k: v for k, v in good.items() if k != "boot"}, dict(good, host="")]
        for row in bad:
            with self.subTest(row=row):
                r.sidecar(self.p).write_text(json.dumps({"J-X": row}))
                with self.assertRaises(ValueError):
                    r.load(self.p)
        r.sidecar(self.p).write_text("[]")
        with self.assertRaises(ValueError):
            r.load(self.p)

    def test_a_corrupt_sidecar_is_set_aside_and_admission_stays_on_the_ledger(self):
        for issue in ("J-A", "J-B"):
            self.live_task(issue)
        r.sidecar(self.p).write_text("{not json")
        self.assertEqual(r.reserve("J-X", "codex", BASE, 400.0, self.p), "concurrency")  # no overfill
        self.assertEqual(self.route("J-Y", 401.0), {"route": "gem", "reason": "concurrency"})
        self.assertTrue(any(p.name.startswith("cloud-lane.jsonl.reservations.corrupt-")
                            for p in self.p.parent.iterdir()))

    def test_an_unreadable_ledger_or_a_submitted_issue_needs_no_slot(self):
        self.live_task("J-X")
        self.assertEqual(r.reserve("J-X", "codex", BASE, 400.0, self.p), "held")
        self.assertEqual(r.reserve("J-Z", "codex", "nope", 400.0, self.p), "base-unreadable")
        self.p.write_text(self.p.read_text() + "{}\n")
        self.assertEqual(r.reserve("J-Y", "codex", BASE, 400.0, self.p), "held")

    def test_a_reservation_never_bypasses_duplicate_protection(self):
        r.reserve("J-X", "codex", BASE, 400.0, self.p)
        self.live_task("J-X", at=401.0)  # another path already submitted it
        self.assertEqual(self.route("J-X", 402.0), {"route": "held", "reason": "already-submitted"})
        self.assertEqual(r.live(r.load(self.p), c.read(self.p), 402.0), {})  # consumed, charges nothing


class CrashRestartExpiryTest(ReservationFixture):
    def test_an_owner_that_crashes_frees_its_slot(self):
        self.live_task("J-LIVE")
        child = self.child("reserve-then-exit", issue="J-X")
        out, err = child.communicate(timeout=60)
        self.assertEqual(out.strip(), "ok", err)
        self.assertIn("J-X", self.sidecar())
        self.assertEqual(self.route("J-Y", time.time())["route"], "cloud")  # the dead owner's slot is free
        self.assertNotIn("J-X", self.sidecar())  # and its row is cleaned up under the lock

    def test_a_crash_between_the_submit_row_and_the_sidecar_write_reads_as_consumed(self):
        r.reserve("J-X", "codex", BASE, 400.0, self.p)
        self.live_task("J-X", at=400.5)  # the submit row landed; the sidecar drop did not
        self.assertEqual(self.route("J-Y", 401.0)["route"], "cloud")  # J-X counted once, not twice

    def test_a_reboot_or_a_reused_pid_does_not_keep_a_slot(self):
        row = {"token": "a" * 32, "provider": "codex", "at": 400.0, "expiresAt": 900.0, "baseSha": BASE,
               **r.owner()}
        self.assertTrue(r._owner_alive(row, 401.0))
        self.assertFalse(r._owner_alive(dict(row, boot="other-boot"), 401.0))
        self.assertFalse(r._owner_alive(dict(row, start="1"), 401.0))  # same pid, another process
        self.assertFalse(r._owner_alive(dict(row, pid=2 ** 22 + 7), 401.0))  # no such process
        self.assertTrue(r._owner_alive(dict(row, host="capy"), 401.0))  # another host: until expiry
        self.assertFalse(r._owner_alive(dict(row, host="capy"), 900.0))

    def test_slow_work_before_route_never_frees_a_live_owners_seat(self):
        """Audit gap 2: a conflict pass or fetch between the scan and route() can outlast any clock."""
        self.live_task("J-LIVE")
        r.reserve("J-X", "codex", BASE, 100.0, self.p)
        late = 100.0 + 10 * r.TTL_S
        self.assertEqual(self.route("J-Y", late), {"route": "gem", "reason": "concurrency"})
        fresh = "c" * 40
        with patch.object(c, "ls_remote_main", return_value=fresh):  # past TTL_S: main is read again
            out = c.route("J-X", "codex", ["cloud-lane"], "fix typo", "do it", run=done(), now=lambda: late + 1,
                          path=self.p, fencing_token="tok")
        self.assertEqual((out["route"], out["baseSha"]), ("cloud", fresh))

    def test_a_reserved_seat_routes_on_its_admitted_base_when_main_cannot_be_read_again(self):
        self.live_task("J-LIVE")
        r.reserve("J-X", "codex", BASE, 100.0, self.p)
        with patch.object(c, "ls_remote_main", return_value=None):  # a flap after TTL_S
            out = c.route("J-X", "codex", ["cloud-lane"], "fix typo", "do it", run=done(),
                          now=lambda: 100.0 + 2 * r.TTL_S, path=self.p, fencing_token="tok")
        self.assertEqual((out["route"], out["baseSha"]), ("cloud", BASE))

    def test_a_failed_release_keeps_the_token_and_a_re_exec_gives_every_seat_back(self):
        self.live_task("J-LIVE")
        r.reserve("J-X", "codex", BASE, 100.0, self.p)
        with patch.object(r, "_write", side_effect=OSError("disk full")):
            self.assertFalse(r.release("J-X", self.p))
        self.assertIn("J-X", r._MINE)
        checkout_capacity.keep_reservation(None)  # what lane_runner.reexec() runs before os.execv
        self.assertEqual((r._MINE, self.sidecar()), ({}, {}))


class SlotChurnTest(ReservationFixture):
    def test_adversarial_churn_never_takes_the_reserved_slot_or_overfills(self):
        rounds, lifted = 5, 10 ** 6
        patcher = patch.dict(s.LIMITS["codex"], {"per_day": lifted})
        patcher.start()
        self.addCleanup(patcher.stop)
        for n in range(rounds):
            with self.subTest(round=n):
                go, stop = Path(self.tmp.name) / f"go{n}", Path(self.tmp.name) / f"stop{n}"
                owner = self.child("reserve-wait-route", issue=f"J-X{n}", go=str(go), tag=f"x{n}", per_day=lifted)
                self.assertEqual(owner.stdout.readline().strip(), "ok")
                churn = [self.child("churn", tag=f"C{n}{k}", stop=str(stop), per_day=lifted) for k in range(4)]
                time.sleep(0.4)  # churners fill and free every slot they can while the owner waits
                go.touch()
                out, err = owner.communicate(timeout=120)
                stop.touch()
                stats = [json.loads(p.communicate(timeout=120)[0]) for p in churn]
                self.assertEqual(json.loads(out)["route"], "cloud", err)
                with r.ledger_lock(self.p):
                    self.finish(f"J-X{n}", at=time.time())  # the reserved task finishes before the next round
                self.assertGreater(sum(row["wins"] for row in stats), 10)  # real churn on the free slot
        self.assert_never_overfilled()

    def assert_never_overfilled(self):
        live = set()
        for event in c.read(self.p):
            if event["stage"] == "submitted":
                live.add(event["issue"])
                self.assertLessEqual(len(live), CAP, event)
            elif event["stage"] in ("pr_opened", "limit"):
                live.discard(event["issue"])


if __name__ == "__main__":
    unittest.main()
