import json
import os
import subprocess
import sys
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lanes"))
import serialized_land as land  # noqa: E402


def _git(cwd, *args):
    return subprocess.run(
        ["git", "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", *args],
        cwd=cwd, check=True, text=True, capture_output=True,
    ).stdout.strip()


def _pr(number, **fields):
    base = {"number": number, "headRefName": f"b{number}", "headRefOid": f"{number:040x}", "isDraft": False,
            "isCrossRepository": False, "baseRefName": "main", "mergeStateStatus": "DIRTY",
            "reviewDecision": None, "queued": False, "labels": [], "headline": "work", "rollup": "SUCCESS"}
    return {**base, **fields}


def _done(stdout="", code=0):
    return subprocess.CompletedProcess([], code, stdout, "")


class RosterTest(unittest.TestCase):
    def test_normalizes_graphql_nodes(self):
        node = {"number": 5, "headRefName": "x", "headRefOid": "abc", "isDraft": False, "isCrossRepository": False,
                "baseRefName": "main", "mergeStateStatus": "BEHIND", "reviewDecision": "APPROVED",
                "mergeQueueEntry": None, "labels": {"nodes": [{"name": "land-next"}]},
                "commits": {"nodes": [{"commit": {"messageHeadline": land.MARKER + "x",
                                                  "statusCheckRollup": {"state": "PENDING"}}}]}}
        calls = []

        def sh(args, timeout=180):
            calls.append(args)
            return _done(json.dumps(node) + "\n")

        [pr] = land.read_roster(sh, "JovieInc/Jovie")
        self.assertEqual(calls[0][:2], ["api", "graphql"])
        self.assertEqual((pr["number"], pr["rollup"], pr["queued"], pr["mergeStateStatus"]), (5, "PENDING", False, "BEHIND"))
        self.assertTrue(land.worker_head(pr))
        self.assertEqual(land.label_names(pr), {"land-next"})

    def test_roster_read_fits_github_limits_and_emits_compact_lines(self):
        # 2026-12-18 first live run: 100 PRs with rollups timed out GraphQL (HTML 502), and the
        # shared client pretty-prints jq objects, so each node must be one tojson line.
        calls = []
        land.read_roster(lambda args, timeout=180: calls.append(args) or _done(""), "JovieInc/Jovie")
        self.assertIn("first: 40,", land.ROSTER_QUERY)
        self.assertTrue(calls[0][-1].endswith("| tojson"))

    def test_workflow_checks_out_the_python_client(self):
        workflow = (Path(__file__).resolve().parents[2] / ".github/workflows/serialized-land.yml").read_text()
        self.assertEqual(workflow.count("            scripts/apiclient\n"), 2)
        self.assertNotIn("permission-issues", workflow)

    def test_failed_read_raises(self):
        with self.assertRaises(RuntimeError):
            land.read_roster(lambda *_a, **_k: _done("", 1))


class SelectionTest(unittest.TestCase):
    def test_in_flight_counts_only_pending_worker_heads(self):
        prs = [_pr(1, headline=land.MARKER + "b1", rollup="PENDING"),
               _pr(2, headline=land.MARKER + "b2", rollup=None),
               _pr(3, headline=land.MARKER + "b3", rollup="SUCCESS"),
               _pr(4, headline=land.MARKER + "b4", rollup="PENDING", queued=True),
               _pr(5, rollup="PENDING")]
        self.assertEqual([pr["number"] for pr in land.in_flight(prs)], [1, 2])

    def test_priority_is_land_next_then_green_then_oldest(self):
        prs = [_pr(30), _pr(10, rollup=None), _pr(20), _pr(40, rollup=None, labels=[{"name": "land-next"}])]
        self.assertEqual([pr["number"] for pr in land.candidates(prs)], [40, 20, 30, 10])

    def test_excludes_what_a_rebase_cannot_land(self):
        prs = [_pr(1, isDraft=True), _pr(2, isCrossRepository=True), _pr(3, labels=[{"name": "do-not-ready"}]),
               _pr(4, queued=True), _pr(5, rollup="FAILURE"), _pr(6, reviewDecision="CHANGES_REQUESTED"),
               _pr(7, baseRefName="other"), _pr(8, headline=land.MARKER + "b8", rollup="PENDING"), _pr(9)]
        self.assertEqual([pr["number"] for pr in land.candidates(prs)], [9])


class LandLoopTest(unittest.TestCase):
    def test_full_slots_push_nothing_and_record_the_wait(self):
        prs = [_pr(1, headline=land.MARKER + "b1", rollup="PENDING"),
               _pr(2, headline=land.MARKER + "b2", rollup="PENDING"), _pr(3), _pr(4, mergeStateStatus="CLEAN")]
        with patch.object(land, "land_one", side_effect=AssertionError("pushed past the cap")), \
                patch.object(land, "fetch", side_effect=AssertionError("fetched past the cap")):
            rows = land.land(Path("."), prs, cap=2, push=True, claimed=lambda _pr: False)
        self.assertEqual([(row["pr"], row["result"]) for row in rows],
                         [(1, "in-flight"), (2, "in-flight"), (3, "waiting-for-slot")])

    def test_one_slot_lands_one_pr_and_hands_unresolved_to_repair(self):
        prs = [_pr(1, headline=land.MARKER + "b1", rollup="PENDING"), _pr(2), _pr(3), _pr(4), _pr(5)]
        results = {2: {"pr": 2, "result": "clean"}, 3: {"pr": 3, "result": "unresolved", "files": ["a"]},
                   4: {"pr": 4, "result": "resolved", "pushed": True}}
        labeled = []

        def sh(args, timeout=120):
            labeled.append(args)
            return _done()

        with patch.object(land, "fetch", return_value=True), \
                patch.object(land, "land_one", side_effect=lambda _r, pr, **_k: results[pr["number"]]):
            rows = land.land(Path("."), prs, cap=2, push=True, claimed=lambda _pr: False, sh=sh)
        self.assertEqual([(row["pr"], row["result"]) for row in rows],
                         [(1, "in-flight"), (3, "unresolved"), (4, "resolved"), (5, "waiting-for-slot")])
        self.assertEqual(rows[1]["repair"], "labeled")
        self.assertIn("labels[]=lane-fix-conflict", labeled[0])

    def test_already_labeled_conflict_writes_nothing(self):
        pr = _pr(3, labels=[{"name": "lane-fix-conflict"}])
        row = land.hand_to_repair(pr, {"pr": 3, "result": "unresolved"}, push=True,
                                  sh=lambda *_a, **_k: self.fail("label written twice"))
        self.assertEqual(row["repair"], "already-labeled")


class LandOneEndToEndTest(unittest.TestCase):
    """A real repo: main and a PR each add a test path to the same packed line."""

    def setUp(self):
        self._environ = dict(os.environ)
        os.environ.update({"GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@t",
                           "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@t"})
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        self.origin, self.repo = root / "origin.git", root / "repo"
        _git(root, "init", "-q", "--bare", "-b", "main", str(self.origin))
        _git(root, "clone", "-q", str(self.origin), str(self.repo))
        self.lanes = self.repo / "lanes.mjs"
        self.lanes.write_text("export const T = [\n  'a.test.mjs b.test.mjs',\n];\n")
        (self.repo / "other.txt").write_text("one\n")
        _git(self.repo, "add", ".")
        _git(self.repo, "commit", "-qm", "base")
        _git(self.repo, "push", "-q", "origin", "HEAD:main")

    def tearDown(self):
        os.environ.clear()
        os.environ.update(self._environ)
        self.tmp.cleanup()

    def _branch(self, name, path, text):
        _git(self.repo, "checkout", "-qb", name, "origin/main")
        path.write_text(text)
        _git(self.repo, "commit", "-qam", f"{name} change")
        _git(self.repo, "push", "-q", "origin", name)
        head = _git(self.repo, "rev-parse", "HEAD")
        _git(self.repo, "checkout", "-q", "--detach", "origin/main")
        return head

    def _advance_main(self, text):
        _git(self.repo, "checkout", "-q", "--detach", "origin/main")
        self.lanes.write_text(text)
        _git(self.repo, "commit", "-qam", "main moves")
        _git(self.repo, "push", "-q", "origin", "HEAD:main")
        _git(self.repo, "fetch", "-q", "origin")

    def _tip(self, branch):
        return _git(self.repo, "ls-remote", str(self.origin), branch).split()[0]

    def test_conflicted_pr_gets_one_marked_merge_commit(self):
        head = self._branch("feature", self.lanes, "export const T = [\n  'a.test.mjs b.test.mjs head.test.mjs',\n];\n")
        self._advance_main("export const T = [\n  'a.test.mjs b.test.mjs main.test.mjs',\n];\n")
        pr = _pr(7, headRefName="feature", headRefOid=head)
        row = land.land_one(self.repo, pr, push=True, claimed=lambda _pr: False)
        self.assertEqual((row["result"], row["pushed"]), ("resolved", True))
        tip = self._tip("feature")
        self.assertTrue(_git(self.repo, "log", "-1", "--format=%s", tip).startswith(land.MARKER + "feature"))
        self.assertEqual(_git(self.repo, "rev-list", "--parents", "-n1", tip).split()[1:],
                         [head, _git(self.repo, "rev-parse", "origin/main")])

    def test_clean_pr_is_left_alone_unless_github_reads_it_behind(self):
        head = self._branch("clean", self.repo / "other.txt", "two\n")
        self._advance_main("export const T = [\n  'a.test.mjs b.test.mjs main.test.mjs',\n];\n")
        pr = _pr(8, headRefName="clean", headRefOid=head, mergeStateStatus="CLEAN")
        self.assertEqual(land.land_one(self.repo, pr, push=True, claimed=lambda _pr: False)["result"], "clean")
        self.assertEqual(self._tip("clean"), head)
        behind = land.land_one(self.repo, {**pr, "mergeStateStatus": "BEHIND"}, push=True, claimed=lambda _pr: False)
        self.assertEqual((behind["result"], behind["class"], behind["pushed"]), ("resolved", "behind", True))
        self.assertEqual(_git(self.repo, "rev-list", "--parents", "-n1", self._tip("clean")).split()[1:],
                         [head, _git(self.repo, "rev-parse", "origin/main")])

    def test_unresolvable_conflict_leaves_the_branch_untouched(self):
        head = self._branch("prose", self.lanes, "head rewrites\n")
        self._advance_main("main rewrites\n")
        pr = _pr(9, headRefName="prose", headRefOid=head)
        self.assertEqual(land.land_one(self.repo, pr, push=True, claimed=lambda _pr: False)["result"], "unresolved")
        self.assertEqual(self._tip("prose"), head)


class MetricTest(unittest.TestCase):
    NOW = datetime(2026, 12, 18, 12, 0, tzinfo=timezone.utc)

    def _sh(self, runs, merged, fleet_runs=400, fleet_merged=80):
        def sh(args, timeout=180):
            joined = " ".join(args)
            if "--paginate" in args:
                return _done("".join(json.dumps(row) + "\n" for row in runs))
            if "graphql" in args:
                return _done(str(merged))
            if "search/issues" in joined:
                return _done(str(fleet_merged))
            return _done(str(fleet_runs))
        return sh

    def test_ratio_near_one_passes(self):
        runs = [{"message": land.MARKER + "a", "prs": [1]}, {"message": land.MARKER + "b", "prs": [2]},
                {"message": "Merge origin/main into c", "prs": [3]}]
        out = land.ci_runs_per_merge("jovie-bot[bot]", self._sh(runs, 2), self.NOW)
        self.assertEqual((out["workerCiRuns"], out["workerMergedPrs"], out["workerCiRunsPerMergedPr"]), (2, 2, 1.0))
        self.assertEqual(out["fleetCiRunsPerMergedPr"], 5.0)
        self.assertFalse(out["breach"])

    def test_cascade_above_two_per_merge_breaches(self):
        runs = [{"message": land.MARKER + "a", "prs": [1]} for _ in range(5)]
        out = land.ci_runs_per_merge("jovie-bot[bot]", self._sh(runs, 2), self.NOW)
        self.assertEqual(out["workerCiRunsPerMergedPr"], 2.5)
        self.assertTrue(out["breach"])

    def test_cap_sized_start_with_no_merge_yet_does_not_breach(self):
        runs = [{"message": land.MARKER + "a", "prs": [1]}, {"message": land.MARKER + "b", "prs": [2]}]
        out = land.ci_runs_per_merge("jovie-bot[bot]", self._sh(runs, 0), self.NOW)
        self.assertIsNone(out["workerCiRunsPerMergedPr"])
        self.assertFalse(out["breach"])

    def test_read_failure_raises_instead_of_reporting_zero(self):
        with self.assertRaises(RuntimeError):
            land.ci_runs_per_merge("b", lambda *_a, **_k: _done("", 1), self.NOW)


if __name__ == "__main__":
    unittest.main()
