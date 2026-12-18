"""Conflict sweep files resolved whole: package.json key merges, lockfile regeneration
against the merged manifests, and main's deletion of a retired generated file."""
import json
import os
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lanes"))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import conflict_sweep as sweep  # noqa: E402
import conflict_sweep_files as sweep_files  # noqa: E402
import test_conflict_sweep as base  # noqa: E402  (the shared real-repo fixture)

_git = base._git


class JsonKeyMergeTest(unittest.TestCase):
    """package.json bumps on adjacent lines conflict in git but not key by key."""

    def test_disjoint_key_changes_merge_in_mains_order(self):
        base = {"devDependencies": {"a": "1", "b": "1", "c": "1"}, "name": "x"}
        main = {"devDependencies": {"a": "2", "b": "1", "c": "1"}, "name": "x"}
        head = {"devDependencies": {"a": "1", "b": "3", "c": "1", "d": "1"}, "name": "x"}
        merged = sweep_files.merge_json_values(base, main, head)
        self.assertEqual(merged, {"devDependencies": {"a": "2", "b": "3", "c": "1", "d": "1"}, "name": "x"})
        self.assertEqual(list(merged["devDependencies"]), ["a", "b", "c", "d"])

    def test_head_only_keys_follow_their_head_predecessor_and_deletions_hold(self):
        base = {"a": 1, "b": 1, "z": 1}
        main = {"a": 1, "b": 2}  # main deletes z
        head = {"a": 1, "new": 1, "b": 1, "z": 1}
        self.assertEqual(list(sweep_files.merge_json_values(base, main, head).items()), [("a", 1), ("new", 1), ("b", 2)])

    def test_same_key_changed_differently_or_lists_stay_unresolved(self):
        with self.assertRaises(ValueError):
            sweep_files.merge_json_values({"a": "1"}, {"a": "2"}, {"a": "3"})
        with self.assertRaises(ValueError):
            sweep_files.merge_json_values({"f": ["a"]}, {"f": ["a", "m"]}, {"f": ["a", "h"]})
        self.assertEqual(sweep_files.merge_json_values({"a": "1"}, {"a": "2"}, {"a": "2"}), {"a": "2"})
        with self.assertRaises(ValueError):  # JSON true is not 1
            sweep_files.merge_json_values({"a": 0}, {"a": True}, {"a": 1})

    def test_only_canonical_two_space_json_is_merged(self):
        self.assertEqual(sweep_files._canonical_json('{\n  "a": 1\n}\n'), {"a": 1})
        self.assertIsNone(sweep_files._canonical_json('{"a": 1}\n'))  # another format would be rewritten
        self.assertIsNone(sweep_files._canonical_json('{\n  "a": 1,\n  "a": 2\n}\n'))  # duplicate key
        self.assertIsNone(sweep_files._canonical_json("[]\n"))


class WholeFileRepairTest(unittest.TestCase):
    """The real repo fixture from test_conflict_sweep; main and each PR edit whole files."""

    setUp, tearDown = base.RepairEndToEndTest.setUp, base.RepairEndToEndTest.tearDown
    _lockfile_conflict = base.RepairEndToEndTest._lockfile_conflict
    _stub_pnpm = base.RepairEndToEndTest._stub_pnpm

    def test_lockfile_regeneration_sees_root_and_nested_patches(self):
        for patch_file in ("patches/a.patch", "apps/x/patches/b.patch"):
            target = self.repo / patch_file
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text("patch\n")
        _git(self.repo, "add", ".")
        _git(self.repo, "commit", "-qm", "patches")
        _git(self.repo, "push", "-q", "origin", "HEAD:main")
        pr = self._lockfile_conflict()
        pnpm = self._stub_pnpm()
        pnpm.write_text(pnpm.read_text().replace(
            'assert not Path("lanes.mjs").exists()',
            'assert not Path("lanes.mjs").exists()\n'
            'assert Path("patches/a.patch").is_file() and Path("apps/x/patches/b.patch").is_file()'))
        with patch.dict(os.environ, {"PATH": f"{pnpm.parent}:{os.environ['PATH']}"}):
            result = sweep.repair(self.repo, pr, sys.stderr, push=False, ladder=False)
        self.assertEqual((result["result"], result["class"]), ("resolved", "lockfile-regen"))

    def _package_json_conflict(self):
        """Main and the PR bump adjacent devDependencies, like Dependabot PRs do."""
        lockfile, manifest = self.repo / "pnpm-lock.yaml", self.repo / "package.json"

        def write(deps):
            manifest.write_text(json.dumps({"packageManager": "pnpm@9.15.9", "devDependencies": deps},
                                           indent=2) + "\n")

        _git(self.repo, "checkout", "-q", "main")
        lockfile.write_text("base lockfile\n")
        write({"a": "1.0.0", "b": "1.0.0", "c": "1.0.0"})
        _git(self.repo, "add", ".")
        _git(self.repo, "commit", "-qm", "base manifest")
        _git(self.repo, "checkout", "-qb", "bump-b")
        write({"a": "1.0.0", "b": "2.0.0", "c": "1.0.0"})
        lockfile.write_text("head lockfile\n")
        _git(self.repo, "commit", "-qam", "bump b")
        head = _git(self.repo, "rev-parse", "HEAD")
        _git(self.repo, "push", "-q", "origin", "bump-b")
        _git(self.repo, "checkout", "-q", "main")
        write({"a": "2.0.0", "b": "1.0.0", "c": "1.0.0"})
        lockfile.write_text("main lockfile\n")
        _git(self.repo, "commit", "-qam", "bump a")
        _git(self.repo, "push", "-q", "origin", "main")
        _git(self.repo, "fetch", "-q", "origin")
        return {**self.pr, "headRefName": "bump-b", "headRefOid": head}

    def test_package_json_and_lockfile_conflict_merges_keys_then_regenerates(self):
        pr = self._package_json_conflict()
        self.assertCountEqual(sweep.conflicted_files(self.repo, pr["headRefOid"]), ["package.json", "pnpm-lock.yaml"])
        pnpm = self._stub_pnpm()
        pnpm.write_text(pnpm.read_text().replace(
            'dependency = json.loads(Path("package.json").read_text())["dependencies"]["dep"]\n'
            'lockfile.write_text(f"regenerated dep@{dependency}\\n")',
            'deps = json.loads(Path("package.json").read_text())["devDependencies"]\n'
            'lockfile.write_text("regenerated " + json.dumps(deps, sort_keys=True) + "\\n")'))
        with patch.dict(os.environ, {"PATH": f"{pnpm.parent}:{os.environ['PATH']}"}):
            result = sweep.repair(self.repo, pr, sys.stderr, push=True, ladder=False)
        self.assertEqual((result["result"], result["class"], result["pushed"]),
                         ("resolved", "json-keys+lockfile-regen", True))
        tip = _git(self.repo, "ls-remote", str(self.origin), "bump-b").split()[0]
        manifest = json.loads(_git(self.repo, "show", f"{tip}:package.json"))
        self.assertEqual(manifest["devDependencies"], {"a": "2.0.0", "b": "2.0.0", "c": "1.0.0"})
        self.assertEqual(_git(self.repo, "show", f"{tip}:pnpm-lock.yaml"),
                         'regenerated {"a": "2.0.0", "b": "2.0.0", "c": "1.0.0"}')
        self.assertEqual(sweep.conflicted_files(self.repo, tip), [])

    def test_package_json_conflict_on_one_key_stays_unresolved(self):
        pr = self._package_json_conflict()
        manifest = self.repo / "package.json"
        _git(self.repo, "checkout", "-q", "main")
        manifest.write_text(manifest.read_text().replace('"b": "1.0.0"', '"b": "3.0.0"'))
        _git(self.repo, "commit", "-qam", "main bumps b too")
        _git(self.repo, "push", "-q", "origin", "main")
        _git(self.repo, "fetch", "-q", "origin")
        result = sweep.repair(self.repo, pr, sys.stderr, push=True, ladder=False)
        self.assertEqual((result["result"], result.get("reason")), ("unresolved", "mixed-lockfile-conflict"))
        self.assertEqual(_git(self.repo, "ls-remote", str(self.origin), "bump-b").split()[0], pr["headRefOid"])

    def test_retired_generated_file_takes_mains_deletion(self):
        path = ".github/workflow-topology.gen.yml"
        target = self.repo / path
        _git(self.repo, "checkout", "-q", "main")
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text("base dag\n")
        _git(self.repo, "add", ".")
        _git(self.repo, "commit", "-qm", "dag")
        _git(self.repo, "checkout", "-qb", "edits-dag")
        target.write_text("head dag\n")
        _git(self.repo, "commit", "-qam", "head regenerates the dag")
        head = _git(self.repo, "rev-parse", "HEAD")
        _git(self.repo, "push", "-q", "origin", "edits-dag")
        _git(self.repo, "checkout", "-q", "main")
        _git(self.repo, "rm", "-q", path)
        _git(self.repo, "commit", "-qm", "main stops committing the dag")
        _git(self.repo, "push", "-q", "origin", "main")
        _git(self.repo, "fetch", "-q", "origin")
        pr = {**self.pr, "headRefName": "edits-dag", "headRefOid": head}
        self.assertEqual(sweep.conflicted_files(self.repo, head), [path])
        result = sweep.repair(self.repo, pr, sys.stderr, push=True, ladder=False)
        self.assertEqual((result["result"], result["class"]), ("resolved", "tree:retired-generated"))
        tip = _git(self.repo, "ls-remote", str(self.origin), "edits-dag").split()[0]
        self.assertNotIn(path, _git(self.repo, "ls-tree", "-r", "--name-only", tip).splitlines())
        self.assertEqual(sweep.conflicted_files(self.repo, tip), [])


if __name__ == "__main__":
    unittest.main()
