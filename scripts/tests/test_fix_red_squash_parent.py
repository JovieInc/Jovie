"""Real Git fixtures for the fix-red squash-parent repair."""
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lanes"))
import fix_red_squash_parent as squash  # noqa: E402
import lane_runner as lane  # noqa: E402


class SquashParentMergeTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.repo = Path(temp.name)
        self.git("init", "-b", "main")
        self.git("config", "user.name", "Lane Test")
        self.git("config", "user.email", "lane@example.test")
        self.write("keep.txt", "keep\n")
        self.commit("root")
        self.git("switch", "-c", "parent")
        self.write("shared.txt", "parent top\ncontext 1\ncontext 2\ncontext 3\nparent bottom\n")
        self.parent = self.commit("parent")
        self.git("switch", "-c", "child")
        self.write("child.txt", "child only\n")
        self.write("shared.txt", "parent top\ncontext 1\ncontext 2\ncontext 3\nchild bottom\n")
        self.source = self.commit("child")
        self.git("switch", "parent")
        self.write("parent-follow-up.txt", "the parent advanced after the child branched\n")
        self.parent_head = self.commit("advance parent")
        self.git("switch", "main")
        self.git("merge", "--squash", "parent")
        self.squash = self.commit("squashed parent")
        self.write("shared.txt", "main top\ncontext 1\ncontext 2\ncontext 3\nparent bottom\n")
        self.write("main.txt", "main only\n")
        self.base = self.commit("advance main")
        self.git("switch", "child")

    def git(self, *args):
        return subprocess.run(["git", *args], cwd=self.repo, check=True,
                              capture_output=True, text=True).stdout.strip()

    def write(self, path, content):
        (self.repo / path).write_text(content)

    def commit(self, message):
        self.git("add", ".")
        self.git("commit", "-m", message)
        return self.git("rev-parse", "HEAD")

    def proof(self):
        return squash.squash_parent_merge(lane, self.repo, self.source, self.base, self.parent_head, self.squash, None)

    def test_counts_actual_merge_and_preserves_both_sides(self):
        old_size = lane.reviewable_lines(lane.parse_numstat(self.git("diff", "--numstat", "main...HEAD")))
        proof = self.proof()
        self.assertEqual(proof["reviewableLines"], 3)
        self.assertEqual(proof["parent"], self.parent)
        self.assertEqual(proof["parentHead"], self.parent_head)
        self.assertGreater(old_size, proof["reviewableLines"])
        self.assertEqual(self.git("status", "--porcelain"), "")
        self.assertEqual(self.git("rev-parse", "HEAD"), self.source)

        merge = subprocess.run(["git", "merge", "--no-ff", "--no-commit", self.base], cwd=self.repo,
                               capture_output=True, text=True)
        self.assertEqual(merge.returncode, 1, merge.stdout + merge.stderr)
        self.git("read-tree", "--reset", "-u", proof["tree"])
        self.assertEqual(self.git("write-tree"), proof["tree"])
        self.git("commit", "--no-edit")
        self.assertEqual(self.git("rev-list", "--parents", "-1", "HEAD").split()[1:], [self.source, self.base])
        self.assertEqual(self.git("show", "HEAD:main.txt"), "main only")
        self.assertEqual(self.git("show", "HEAD:parent-follow-up.txt"),
                         "the parent advanced after the child branched")
        self.assertEqual(self.git("show", "HEAD:child.txt"), "child only")
        self.assertEqual(self.git("show", "HEAD:shared.txt").splitlines()[::4], ["main top", "child bottom"])
        actual = lane.parse_numstat(self.git("diff", "--numstat", "main...HEAD"))
        self.assertEqual(lane.reviewable_lines(actual), proof["reviewableLines"])
        self.assertIn("diff-too-large:3", lane.gate_rules(actual, max_reviewable_lines=2))

    def test_rejects_non_equivalent_squash_and_stale_source(self):
        self.assertIsNone(squash.squash_parent_merge(lane,
            self.repo, self.source, self.base, self.parent_head, self.base, None))
        self.assertIsNone(squash.squash_parent_merge(lane,
            self.repo, self.parent, self.base, self.parent_head, self.squash, None))

    def test_unknown_hunks_have_no_tree_or_size_and_remain_untouched(self):
        self.write("shared.txt", "child top\ncontext 1\ncontext 2\ncontext 3\nchild bottom\n")
        self.source = self.commit("overlap with main")
        proof = self.proof()
        self.assertIsNone(proof["tree"])
        self.assertIsNone(proof["reviewableLines"])
        self.assertEqual(self.git("status", "--porcelain"), "")
        self.assertEqual(self.git("rev-parse", "HEAD"), self.source)
        pr = {"number": 2, "headRefName": "child", "mergeStateStatus": "DIRTY",
              "gateEvidence": ["diff-too-large:3191"]}
        prompt = lane.render_fix_prompt(pr, "", squash_parent={**proof, "pr": 1})
        self.assertIn("leave unknown hunks unresolved", prompt)
        self.assertNotIn("git read-tree", prompt)
        self.assertNotIn("Split this PR", prompt)
        self.assertIn("Split this PR", lane.render_fix_prompt(pr, ""))

    def test_discovery_requires_same_repository_and_exact_parent(self):
        pr = {"number": 2, "headRefOid": self.source, "baseRefName": "main",
              "body": f"Stacked on [#1](https://github.com/{lane.REPO_SLUG}/pull/1)."}
        metadata = {"number": 1, "merged": True, "merge_commit_sha": self.squash,
                    "head": {"repo": {"full_name": lane.REPO_SLUG}, "sha": self.parent_head},
                    "base": {"ref": "main", "repo": {"full_name": lane.REPO_SLUG}}}
        self.git("update-ref", "refs/remotes/origin/main", self.base)
        with patch.object(lane.pr_events, "api_gh") as api:
            api.return_value = SimpleNamespace(returncode=0, stdout=json.dumps(metadata))
            result = squash.find_squash_parent(lane, pr, self.repo, None)
            self.assertEqual(result["pr"], 1)
            self.assertEqual(result["base"], self.base)
            self.assertEqual(result["reviewableLines"], 3)
            api.assert_called_once()
            self.assertIsNone(squash.find_squash_parent(lane, {**pr, "baseRefName": "elsewhere"}, self.repo, None))
            metadata["head"]["repo"]["full_name"] = "other/repo"
            api.return_value.stdout = json.dumps(metadata)
            self.assertIsNone(squash.find_squash_parent(lane, pr, self.repo, None))
