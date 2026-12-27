"""Regression tests for scripts/lanes/queue_breaker.py (per-PR merge-group failure breaker).

Run with:
    python3 -m pytest scripts/tests/test_queue_breaker.py -v

Breaker-only cases; the sentinel-level wiring lives in test_throughput_sentinel.py.
"""
from __future__ import annotations

import importlib.util
import json
import sys
import tempfile
import unittest
from unittest.mock import patch
from pathlib import Path
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts/lanes"))
NOW = 1_800_000_000.0


def iso(epoch):
    import datetime
    return datetime.datetime.fromtimestamp(epoch, datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def load_breaker():
    lanes = ROOT / "scripts/lanes"
    if str(lanes) not in sys.path:
        sys.path.insert(0, str(lanes))
    spec = importlib.util.spec_from_file_location("queue_breaker", lanes / "queue_breaker.py")
    qb = importlib.util.module_from_spec(spec)
    sys.modules["queue_breaker"] = qb
    spec.loader.exec_module(qb)
    return qb


def queued_world(calls, *, number, head="a" * 40, green_at=None, failures=(), head_since=NOW - 4000, structural=False,
                 failed_jobs=None):
    """Fake gh: two window failures + one green run for `number`, PR queued on head."""
    def run(args, **kwargs):
        calls.append(args)
        flat = " ".join(args)
        if "branch=main" in flat:
            return SimpleNamespace(returncode=0, stderr="", stdout=json.dumps({"workflow_runs": []}))
        if "workflows/ci.yml/runs" in flat:
            if "status=success" in flat:
                rows = [{"id": 31, "head_branch": f"gh-readonly-queue/main/pr-{number}-abc",
                         "conclusion": "success", "updated_at": iso(green_at)}] if green_at else []
            else:
                rows = [{"id": 10 + i, "head_branch": f"gh-readonly-queue/main/pr-{number}-{kind}",
                         "conclusion": "failure", "updated_at": iso(at), "head_sha": f"s{i}"}
                        for i, (at, kind) in enumerate(failures)]
            return SimpleNamespace(returncode=0, stderr="", stdout=json.dumps({"workflow_runs": rows}))
        if "mergeQueue" in flat:
            node = {"state": "AWAITING_CHECKS", "pullRequest": {"id": "PR_X", "number": number, "headRefOid": head}}
            return SimpleNamespace(returncode=0, stderr="", stdout=json.dumps(
                {"data": {"repository": {"mergeQueue": {"entries": {"nodes": [node]}}}}}))
        if "/commits/" in flat:
            return SimpleNamespace(returncode=0, stderr="", stdout=json.dumps(
                {"commit": {"committer": {"date": iso(head_since)}}}))
        if "/pulls/" in flat:
            return SimpleNamespace(returncode=0, stderr="", stdout=json.dumps(
                {"state": "open", "head": {"sha": head}, "labels": [{"name": "lane-fix-red"}]}))
        if "/jobs?per_page=100" in flat:
            jobs = [{"id": 9, "name": "Unit Tests (3/10)", "conclusion": "failure", "steps": []}]
            if failed_jobs:
                jobs = [{"id": 9 + i, "name": name, "conclusion": "failure", "steps": []}
                        for i, name in enumerate(failed_jobs(flat))]
            if structural:
                jobs.append({"name": "ci-fast (remaining shard 3/3)", "conclusion": "failure",
                             "steps": [{"name": "Run structural ci-fast lane", "conclusion": "failure"}]})
            return SimpleNamespace(returncode=0, stderr="", stdout=json.dumps({"jobs": jobs}))
        if "/logs" in flat:
            return SimpleNamespace(returncode=0, stderr="", stdout="x\n##[error]FAIL tests/unit/a.test.ts > x\n")
        return SimpleNamespace(returncode=0, stderr="", stdout="{}")
    return run


class QueueBreakerSupersessionTest(unittest.TestCase):
    """JOV-8492: a failure a later green merge-group run superseded is no evidence (that tree
    already passed); it neither trips the breaker nor sustains a re-block. A genuinely red head
    keeps failing after its latest green and is still tripped and held."""

    def test_two_failures_do_not_dequeue_a_structural_victim(self):
        qb = load_breaker()
        calls = []
        run = queued_world(calls, number=28560, failures=((NOW - 100, "abc"), (NOW - 200, "def")), structural=True)
        with tempfile.TemporaryDirectory() as raw:
            result = qb.sweep(Path(raw), run, now=NOW)
        self.assertEqual(result["delegated-structural"], [28560])
        self.assertEqual(result["tripped"], [])
        self.assertFalse(any("dequeuePullRequest" in " ".join(args) for args in calls))

    def test_advisory_failures_never_dequeue_a_pr(self):
        """2026-12-27: one advisory Storybook lane made every merge-group run red."""
        storybook = "Storybook Surface Matrix (combined) (1)"
        cases = (
            ("advisory only", lambda flat: [storybook, "Product Lane Receipt"], []),
            ("one required failure", lambda flat: ["Unit Tests (3/10)"] if "/11/" in flat else [storybook], []),
            ("advisory beside required", lambda flat: [storybook, "Unit Tests (3/10)"], [30033]),
        )
        for name, failed_jobs, tripped in cases:
            with self.subTest(name), tempfile.TemporaryDirectory() as raw:
                qb = load_breaker()
                calls = []
                run = queued_world(calls, number=30033, failed_jobs=failed_jobs,
                                   failures=((NOW - 100, "abc"), (NOW - 200, "def")))
                out = qb.sweep(Path(raw), run, now=NOW)
                self.assertEqual((out["tripped"], out["errors"]), (tripped, []))
                self.assertEqual(out.get("skipped-advisory", []), [] if tripped else [30033])
                self.assertEqual(any("dequeuePullRequest" in " ".join(args) for args in calls), bool(tripped))

    def test_advisory_jobs_match_the_queue_proof(self):
        load_breaker()
        from queue_breaker_evidence import ADVISORY_JOBS
        proof = (ROOT / ".github/scripts/merge-group-proof.mjs").read_text()
        listed = proof.split("const ADVISORY_QUEUE_JOBS = [", 1)[1].split("];", 1)[0]
        patterns = [line.strip().strip(",").strip("/") for line in listed.splitlines() if line.strip().startswith("/^")]
        self.assertEqual(patterns, [ADVISORY_JOBS.pattern])

    def test_failures_a_later_green_run_superseded_never_trip_or_reblock(self):
        qb = load_breaker()
        calls = []
        run = queued_world(calls, number=24694, green_at=NOW - 120,
                           failures=((NOW - 600, "abc"), (NOW - 900, "def")))
        with tempfile.TemporaryDirectory() as raw:
            out = qb.sweep(Path(raw), run, NOW)
            self.assertEqual((out["tripped"], out["reblocked"], out["errors"]), ([], [], []))
            flat = "\n".join(" ".join(c) for c in calls)
            self.assertNotIn("dequeuePullRequest", flat)
            self.assertNotIn("labels[]=", flat, "a superseded red never re-applies the hold")
            # A saved trip record from before that green is released, not re-blocked: the label
            # it applied is taken back and never re-applied, and the PR is forgotten.
            (Path(raw) / qb.STATE_FILE).write_text(json.dumps(
                {"24694": {"head": "a" * 40, "at": NOW - 200, "check": {"job": "CI"}}}))
            calls.clear()
            again = qb.sweep(Path(raw), run, NOW)
            self.assertEqual(again.get("released-superseded"), [24694])
            self.assertEqual(again["reblocked"], [])
            flat = "\n".join(" ".join(c) for c in calls)
            self.assertTrue(any("issues/24694/labels/lane-fix-red" in " ".join(c)
                                and "DELETE" in c for c in calls), "the breaker takes its own label back")
            self.assertNotIn("labels[]=", flat)
            self.assertEqual(json.loads((Path(raw) / qb.STATE_FILE).read_text()), {})

    def test_failures_after_the_latest_green_still_trip(self):
        qb = load_breaker()
        calls = []
        run = queued_world(calls, number=23471, green_at=NOW - 2000,
                           failures=((NOW - 600, "abc"), (NOW - 900, "def")))
        with tempfile.TemporaryDirectory() as raw:
            out = qb.sweep(Path(raw), run, NOW)
            self.assertEqual(out["tripped"], [23471])
            flat = "\n".join(" ".join(c) for c in calls)
            self.assertIn("dequeuePullRequest", flat)
            self.assertIn("lane-fix-red", flat)


def poisoned_world(calls, prs, *, test="lib/__tests__/production-release-supersession.test.mjs", at=NOW - 600, greens=()):
    """Fake gh: one failed merge group per PR in `prs`, every one failing on the same top test; nothing queued.
    Each PR in `greens` also has a SUCCESSFUL merge-group run that ended a minute after its failure."""
    def run(args, **kwargs):
        calls.append(args)
        flat = " ".join(args)
        if "workflows/ci.yml/runs" in flat:
            rows = [{"id": 500 + i, "head_branch": f"gh-readonly-queue/main/pr-{pr}-def", "conclusion": "success",
                     "updated_at": iso(at + 60), "head_sha": f"g{i}"} for i, pr in enumerate(greens)] if "status=success" in flat else [
                {"id": 100 + i, "head_branch": f"gh-readonly-queue/main/pr-{pr}-abc", "conclusion": "failure",
                 "updated_at": iso(at), "head_sha": f"s{i}"} for i, pr in enumerate(prs)]
            return SimpleNamespace(returncode=0, stderr="", stdout=json.dumps({"workflow_runs": rows}))
        if "mergeQueue" in flat:
            return SimpleNamespace(returncode=0, stderr="", stdout=json.dumps(
                {"data": {"repository": {"mergeQueue": {"entries": {"nodes": []}}}}}))
        if "/jobs?per_page=100" in flat:
            jobs = [{"id": 9, "name": "ci-fast (remaining)", "conclusion": "failure", "steps": []}]
            return SimpleNamespace(returncode=0, stderr="", stdout=json.dumps({"jobs": jobs}))
        if "/logs" in flat:
            return SimpleNamespace(returncode=0, stderr="", stdout=(
                f"##[error]Structural command 41/60 failed (exit 1)\nFAIL   workspace-scripts  {test} > deadline\n"))
        return SimpleNamespace(returncode=0, stderr="", stdout="{}")
    return run


class FoldedSummariesTest(unittest.TestCase):
    """JOV-18258: a merge group runs its summaries as PR Ready steps. The coverage floors stay a leaf signal."""

    FLOORS = "Combine lanes coverage and enforce all module floors"
    FAST = "Require every ci-fast lane group to pass"
    EVALUATE = "Evaluate combined-head checks"

    def check(self, *red, extra=()):
        from queue_breaker_evidence import failing_check
        steps = [{"name": name, "conclusion": "failure" if name in red else "success"}
                 for name in ("Set up job", self.FLOORS, self.FAST, self.EVALUATE)]
        jobs = [{"id": 1, "name": "PR Ready", "conclusion": "failure", "steps": steps}, *extra]

        def run(args, **_kwargs):
            out = json.dumps({"jobs": jobs}) if "/jobs?per_page=100" in " ".join(args) else ""
            return SimpleNamespace(returncode=0, stderr="", stdout=out)
        found = failing_check(run, "JovieInc/Jovie", 5)
        return found["job"], found["step"]

    def test_the_coverage_floors_keep_their_own_name(self):
        self.assertEqual(self.check(self.FLOORS, self.FAST, self.EVALUATE), ("ci-fast (structural lanes)", self.FLOORS))

    def test_a_failed_test_job_is_named_before_the_summaries(self):
        unit = {"id": 2, "name": "Unit Tests (1/14)", "conclusion": "failure",
                "steps": [{"name": "Run tests", "conclusion": "failure"}]}
        self.assertEqual(self.check(self.FAST, self.EVALUATE, extra=[unit]), ("Unit Tests (1/14)", "Run tests"))

    def test_a_runner_setup_failure_stays_with_pr_ready(self):
        self.assertEqual(self.check("Set up job"), ("PR Ready", "Set up job"))


class MainPoisonTest(unittest.TestCase):
    """2026-11-11: one test failing every group (an expired review deadline on an unchanged main) stalled merges 8h
    because shared evidence only released victims and remediation waits on main-red. The breaker now files one
    remediation intake per shared signal so a fix lane repairs main."""

    def setUp(self):
        sys.path.insert(0, str(ROOT / "scripts/lanes"))

    def tearDown(self):
        sys.path.remove(str(ROOT / "scripts/lanes"))

    def test_one_signal_across_three_prs_files_one_intake_once(self):
        qb, calls, filed = load_breaker(), [], []
        run = poisoned_world(calls, [24767, 24826, 24803])
        with tempfile.TemporaryDirectory() as raw:
            out = qb.sweep(Path(raw), run, NOW, file_intake=lambda _run, event: filed.append(event) or 4242)
            self.assertEqual(len(filed), 1)
            event = filed[0]
            self.assertEqual(event["source"], "merge-group-shared")
            self.assertRegex(event["fingerprint"], r"^[0-9a-f]{16}$")
            self.assertEqual(event["subject"]["prs"], [24767, 24803, 24826])
            self.assertIn("production-release-supersession.test.mjs", event["evidence"]["excerpt"])
            self.assertIn("Never skip, weaken or quarantine", event["evidence"]["excerpt"])
            self.assertEqual(out["main-poison"][0]["issue"], 4242)
            self.assertNotIn("dequeuePullRequest", "\n".join(" ".join(c) for c in calls), "victims are never dequeued")
            again = qb.sweep(Path(raw), run, NOW + 60, file_intake=lambda _run, event: filed.append(event) or 1)
            self.assertEqual(len(filed), 1, "one filing per signal per window")
            self.assertNotIn("main-poison", again)

    def test_two_prs_are_not_poison(self):
        qb, filed = load_breaker(), []
        with tempfile.TemporaryDirectory() as raw:
            out = qb.sweep(Path(raw), poisoned_world([], [1, 2]), NOW, file_intake=lambda _r, e: filed.append(e))
        self.assertEqual((filed, out.get("main-poison")), ([], None))

    def test_remediation_routes_the_intake_to_a_fix_lane_not_wait(self):
        import remediation
        qb, filed = load_breaker(), []
        with tempfile.TemporaryDirectory() as raw:
            qb.sweep(Path(raw), poisoned_world([], [1, 2, 3]), NOW, file_intake=lambda _r, e: filed.append(e))
        classified = remediation.classify_event(filed[0])
        self.assertEqual(classified["cls"], "fixable-by-model")
        self.assertNotEqual(classified["next_action"], "wait")

    def test_a_filing_failure_never_breaks_the_sweep(self):
        qb = load_breaker()
        def boom(_run, _event):
            raise RuntimeError("gh down")
        with tempfile.TemporaryDirectory() as raw:
            out = qb.sweep(Path(raw), poisoned_world([], [1, 2, 3]), NOW, file_intake=boom)
        self.assertIn("gh down", out["main-poison"][0]["error"])
        self.assertEqual(out["tripped"], [])

    def test_real_filing_path_files_linear_and_never_uses_github(self):
        """The fakes above bypass pr_events; this drives the real _file_intake -> upsert_intake.
        JOV-13077: the intake files Linear directly — there is no `gh issue` argv to mis-route —
        and convert-style fingerprints stay pure hex."""
        import re
        from scripts.tests.test_pr_events_red_repair import FakeIntakeLinear
        import intake_linear as filing
        qb, world_calls = load_breaker(), []
        world = poisoned_world(world_calls, [1, 2, 3])
        linear = FakeIntakeLinear()
        with tempfile.TemporaryDirectory() as raw:
            with patch.object(filing, "relay_linear_client", return_value=linear):
                out = qb.sweep(Path(raw), world, NOW)
        self.assertEqual(len(linear.creates), 1)
        self.assertTrue(all(c[0] != "gh" for c in world_calls), "the lanes runner never sees a leading gh")
        filed = out["main-poison"][0]
        self.assertRegex(filed["fingerprint"], r"^[0-9a-f]+$")
        self.assertEqual(filed["issue"], linear.destination(filed["fingerprint"]))

    def test_an_unfiled_signal_is_retried_next_sweep(self):
        qb, filed = load_breaker(), []
        run = poisoned_world([], [1, 2, 3])
        with tempfile.TemporaryDirectory() as raw:
            qb.sweep(Path(raw), run, NOW, file_intake=lambda _r, e: filed.append(e))  # returns None: not filed
            qb.sweep(Path(raw), run, NOW + 60, file_intake=lambda _r, e: filed.append(e) or 7)
        self.assertEqual(len(filed), 2)

    def test_a_failure_a_later_green_superseded_is_not_poison_evidence(self):
        """Sentry on #24838: a PR whose failed group a later green group superseded (JOV-8492) must not count toward
        three unrelated PRs failing, or a fixed main still files an intake."""
        qb, filed = load_breaker(), []
        with tempfile.TemporaryDirectory() as raw:
            out = qb.sweep(Path(raw), poisoned_world([], [1, 2, 3], greens=[3]), NOW, file_intake=lambda _r, e: filed.append(e) or 1)
        self.assertEqual((filed, out.get("main-poison")), ([], None))

    def test_a_recurrence_after_main_was_fixed_files_a_new_episode(self):
        """Sentry on #24838: the fingerprint picks the Linear issue id, so a later poisoning of the same test must get
        its own fingerprint instead of landing on the completed issue of the earlier episode."""
        qb, filed = load_breaker(), []
        later = NOW + 8 * 3600  # more than SHARED_WINDOW_S after the first episode's last failure
        with tempfile.TemporaryDirectory() as raw:
            qb.sweep(Path(raw), poisoned_world([], [1, 2, 3]), NOW, file_intake=lambda _r, e: filed.append(e) or 1)
            qb.sweep(Path(raw), poisoned_world([], [4, 5, 6], at=later - 600), later,
                     file_intake=lambda _r, e: filed.append(e) or 2)
        self.assertEqual(len(filed), 2)
        first, second = (e["fingerprint"] for e in filed)
        self.assertRegex(second, r"^[0-9a-f]{16}$")
        self.assertNotEqual(first, second)

    def test_one_episode_keeps_its_fingerprint_and_refiles_only_after_a_full_window(self):
        qb, filed = load_breaker(), []
        with tempfile.TemporaryDirectory() as raw:
            for moment, prs, issue in ((NOW, [1, 2, 3], 1), (NOW + 3 * 3600, [4, 5, 6], 2), (NOW + 6.5 * 3600, [7, 8, 9], 3)):
                qb.sweep(Path(raw), poisoned_world([], prs, at=moment - 600), moment,
                         file_intake=lambda _r, e, n=issue: filed.append(e) or n)
        self.assertEqual(len(filed), 2, "still failing 3h after filing is the same episode, not a new intake")
        self.assertEqual(filed[0]["fingerprint"], filed[1]["fingerprint"])


if __name__ == "__main__":
    unittest.main()
