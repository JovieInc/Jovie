import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lanes"))
import conflict_sweep as sweep  # noqa: E402


def _git(cwd, *args):
    return subprocess.run(
        ["git", "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", *args],
        cwd=cwd, check=True, text=True, capture_output=True,
    ).stdout.strip()


class SpaceJoinedPathsTest(unittest.TestCase):
    def test_unions_catalog_row_in_main_order(self):
        ours = "  'a.test.mjs b.test.mjs head.test.mjs',\n"
        theirs = "  'a.test.mjs b.test.mjs main.test.mjs',\n"
        self.assertEqual(
            sweep.merge_space_joined_paths(ours, theirs),
            "  'a.test.mjs b.test.mjs main.test.mjs head.test.mjs',\n",
        )

    def test_unions_command_line_and_keeps_flags(self):
        ours = "  'pnpm exec vitest run x/a.test.ts x/head.test.tsx --reporter=dot',\n"
        theirs = "  'pnpm exec vitest run x/a.test.ts x/main.spec.ts --reporter=dot',\n"
        self.assertEqual(
            sweep.merge_space_joined_paths(ours, theirs),
            "  'pnpm exec vitest run x/a.test.ts x/main.spec.ts x/head.test.tsx --reporter=dot',\n",
        )

    def test_keeps_identical_lines_around_the_change(self):
        ours = "const A = [\n  'a.test.mjs head.test.mjs',\n];\n"
        theirs = "const A = [\n  'a.test.mjs main.test.mjs',\n];\n"
        self.assertEqual(
            sweep.merge_space_joined_paths(ours, theirs),
            "const A = [\n  'a.test.mjs main.test.mjs head.test.mjs',\n];\n",
        )

    def test_rejects_shapes_that_need_review(self):
        cases = [
            ("'a.test.mjs b.test.mjs',\n", "'b.test.mjs a.test.mjs',\n"),  # reorder
            ("'a.test.mjs a.test.mjs',\n", "'a.test.mjs',\n"),  # duplicate
            ("'a.test.mjs --x',\n", "'a.test.mjs --y',\n"),  # flag change
            ("one line\n", "other line\n"),  # prose
            ("'a.test.mjs',\n'b.test.mjs',\n", "'a.test.mjs',\n"),  # line count
            ("'a.test.mjs'", "'b.test.mjs'"),  # no trailing newline
            ("'a.test.mjs',\n", "'a.test.mjs',\n"),  # nothing to merge
        ]
        for ours, theirs in cases:
            with self.subTest(ours=ours):
                self.assertIsNone(sweep.merge_space_joined_paths(ours, theirs))


class ResolveHunksTextTest(unittest.TestCase):
    def test_resolves_every_hunk_or_nothing(self):
        text = (
            "head\n"
            "<<<<<<< HEAD\n  'a.test.mjs h.test.mjs',\n=======\n  'a.test.mjs m.test.mjs',\n>>>>>>> origin/main\n"
            "mid\n"
            '<<<<<<< HEAD\nLANE_TESTS = ["scripts/x.py", "scripts/h.py",\n=======\n'
            'LANE_TESTS = ["scripts/x.py", "scripts/m.py",\n>>>>>>> origin/main\n'
            '              "scripts/z.py"]\n'
            "tail\n"
        )
        resolved = sweep.resolve_hunks_text(text)
        self.assertIsNotNone(resolved)
        self.assertNotIn("<<<<<<<", resolved)
        self.assertIn("  'a.test.mjs m.test.mjs h.test.mjs',\n", resolved)
        self.assertIn('LANE_TESTS = ["scripts/x.py", "scripts/m.py", "scripts/h.py",\n', resolved)
        prose = text + "<<<<<<< HEAD\nkeep mine\n=======\nkeep main\n>>>>>>> origin/main\n"
        self.assertIsNone(sweep.resolve_hunks_text(prose))
        self.assertIsNone(sweep.resolve_hunks_text("no markers\n"))


def _diff3(main, base, head):
    return f"<<<<<<< origin/main\n{main}||||||| base\n{base}=======\n{head}>>>>>>> pr\n"


class TreeTierHunkTest(unittest.TestCase):
    def test_unions_two_insertions_main_first(self):
        main = "    if (A.has(file)) {\n      routes.add(A_ROUTE);\n      continue;\n    }\n"
        head = "    if (B.has(file)) {\n      routes.add(B_ROUTE);\n      continue;\n    }\n"
        self.assertEqual(sweep.resolve_diff3_hunk(main, "", head, "x.mjs"), (main + head, "insert-union"))
        self.assertEqual(sweep.resolve_diff3_hunk(main, "", main, "x.mjs"), (main, "same-insert"))

    def test_refuses_insertions_that_need_review(self):
        self.assertIsNone(sweep.resolve_diff3_hunk("  'a.ts',\n", "", "  'a.ts',\n  'b.ts',\n", "x.mjs"))  # shared entry
        self.assertIsNone(sweep.resolve_diff3_hunk("  if (a) {\n", "", "  b();\n", "x.mjs"))  # half a block
        self.assertIsNone(sweep.resolve_diff3_hunk("a();", "", "b();", "x.mjs"))  # no newline

    def test_comment_only_takes_main_and_code_does_not(self):
        self.assertEqual(sweep.resolve_diff3_hunk("  // main words\n", "  // old words\n", "  // pr words\n"),
                         ("  // main words\n", "comment-only"))
        self.assertIsNone(sweep.resolve_diff3_hunk("  x = 1;\n", "  x = 0;\n", "  x = 2;\n"))

    def test_changed_line_goes_to_the_lane_text_resolvers(self):
        out = sweep.resolve_diff3_hunk("  'a.test.mjs m.test.mjs',\n", "  'a.test.mjs',\n",
                                       "  'a.test.mjs h.test.mjs',\n")
        self.assertEqual(out, ("  'a.test.mjs m.test.mjs h.test.mjs',\n", "merge_space_joined_paths"))

    def test_file_level_gates(self):
        union = _diff3('  "a": 1,\n', "", '  "b": 2,\n')
        bad = "{\n" + _diff3('  "a": 1\n', "", '  "b": 2\n') + "}\n"  # union drops a comma
        self.assertIsNone(sweep.resolve_file_text("x.json", bad))
        good = "{\n" + union + '  "z": 0\n}\n'
        self.assertEqual(json.loads(sweep.resolve_file_text("x.json", good)[0]), {"a": 1, "b": 2, "z": 0})
        self.assertIsNone(sweep.resolve_file_text("apps/x/package.json", good))  # manifests never union
        self.assertIsNone(sweep.resolve_file_text("drizzle/meta/_journal.json", good))
        self.assertIsNone(sweep.resolve_file_text("x.yml", _diff3("a: 1\n", "", "b: 2\n")))
        prose = "# T\n" + _diff3("It's main.\n", "", "Don't skip.\n")
        self.assertEqual(sweep.resolve_file_text("doc.md", prose)[0], "# T\nIt's main.\nDon't skip.\n")
        broken = _diff3("def a():\n    pass\n", "", "def b(:\n")
        self.assertIsNone(sweep.resolve_file_text("x.py", broken))


class RunnerAndEligibilityTest(unittest.TestCase):
    def test_runner_refuses_anything_but_git_and_push(self):
        self.assertEqual(sweep.git_only(["pnpm", "install"]).returncode, 1)
        self.assertEqual(sweep.git_only(["git", "push", "origin", "HEAD"]).returncode, 1)
        self.assertEqual(sweep.git_only(["git", "--version"]).returncode, 0)

    def test_eligible_skips_drafts_forks_holds_and_other_bases(self):
        base = {"isDraft": False, "isCrossRepository": False, "baseRefName": "main", "labels": []}
        self.assertTrue(sweep.eligible(base))
        self.assertFalse(sweep.eligible({**base, "isDraft": True}))
        self.assertFalse(sweep.eligible({**base, "isCrossRepository": True}))
        self.assertFalse(sweep.eligible({**base, "baseRefName": "release"}))
        self.assertFalse(sweep.eligible({**base, "labels": [{"name": "do-not-ready"}]}))


class RepairEndToEndTest(unittest.TestCase):
    """A real repo: main and a PR each add a test path to the same packed line."""

    def setUp(self):
        import os
        self._environ = dict(os.environ)
        os.environ.update({"GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@t",
                           "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@t"})
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        self.origin, self.repo = root / "origin.git", root / "repo"
        _git(root, "init", "-q", "--bare", "-b", "main", str(self.origin))
        _git(root, "clone", "-q", str(self.origin), str(self.repo))
        lanes = self.repo / "lanes.mjs"
        lanes.write_text("export const T = [\n  'a.test.mjs b.test.mjs',\n];\n")
        _git(self.repo, "add", ".")
        _git(self.repo, "commit", "-qm", "base")
        _git(self.repo, "push", "-q", "origin", "HEAD:main")
        _git(self.repo, "checkout", "-qb", "feature")
        lanes.write_text("export const T = [\n  'a.test.mjs b.test.mjs head.test.mjs',\n];\n")
        _git(self.repo, "commit", "-qam", "head adds a test")
        _git(self.repo, "push", "-q", "origin", "feature")
        self.head = _git(self.repo, "rev-parse", "HEAD")
        _git(self.repo, "checkout", "-q", "main")
        lanes.write_text("export const T = [\n  'a.test.mjs b.test.mjs main.test.mjs',\n];\n")
        _git(self.repo, "commit", "-qam", "main adds a test")
        _git(self.repo, "push", "-q", "origin", "HEAD:main")
        _git(self.repo, "fetch", "-q", "origin")
        self.pr = {"number": 7, "headRefName": "feature", "headRefOid": self.head,
                   "isDraft": False, "isCrossRepository": False, "baseRefName": "main", "labels": []}

    def tearDown(self):
        import os
        os.environ.clear()
        os.environ.update(self._environ)
        self.tmp.cleanup()

    def test_dry_run_resolves_and_push_fast_forwards_the_branch(self):
        self.assertEqual(sweep.conflicted_files(self.repo, self.head), ["lanes.mjs"])
        dry = sweep.repair(self.repo, self.pr, sys.stderr, push=False)
        self.assertEqual((dry["result"], dry["pushed"]), ("resolved", False))
        self.assertEqual(_git(self.repo, "ls-remote", str(self.origin), "feature").split()[0], self.head)
        done = sweep.repair(self.repo, self.pr, sys.stderr, push=True)
        self.assertEqual((done["result"], done["pushed"]), ("resolved", True))
        _git(self.repo, "fetch", "-q", "origin")
        tip = _git(self.repo, "rev-parse", "origin/feature")
        self.assertEqual(_git(self.repo, "rev-list", "--parents", "-n1", tip).split()[1:],
                         [self.head, _git(self.repo, "rev-parse", "origin/main")])
        self.assertEqual(
            _git(self.repo, "show", f"{tip}:lanes.mjs"),
            "export const T = [\n  'a.test.mjs b.test.mjs main.test.mjs head.test.mjs',\n];",
        )
        self.assertEqual(sweep.conflicted_files(self.repo, tip), [])

    def test_prose_conflict_stays_unresolved_and_branch_is_untouched(self):
        lanes = self.repo / "lanes.mjs"
        _git(self.repo, "checkout", "-q", "main")
        lanes.write_text("rewritten by main\n")
        _git(self.repo, "commit", "-qam", "main rewrites")
        _git(self.repo, "push", "-q", "origin", "HEAD:main")
        _git(self.repo, "fetch", "-q", "origin")
        result = sweep.repair(self.repo, self.pr, sys.stderr, push=True)
        self.assertEqual(result["result"], "unresolved")
        self.assertEqual(_git(self.repo, "ls-remote", str(self.origin), "feature").split()[0], self.head)

    def test_claimed_head_is_never_pushed(self):
        result = sweep.repair(self.repo, self.pr, sys.stderr, push=True, claimed=lambda _pr: True)
        self.assertEqual((result["result"], result["pushed"]), ("claimed", False))
        self.assertEqual(_git(self.repo, "ls-remote", str(self.origin), "feature").split()[0], self.head)

    def test_two_inserted_blocks_merge_without_a_checkout(self):
        routes = self.repo / "routes.mjs"
        body = "export function r(file) {\n  const out = [];\n  return out;\n}\n"
        block = lambda name: f"  if (file === '{name}') {{\n    out.push('/{name}');\n  }}\n"
        _git(self.repo, "checkout", "-q", "main")
        routes.write_text(body)
        _git(self.repo, "add", ".")
        _git(self.repo, "commit", "-qm", "routes")
        _git(self.repo, "push", "-q", "origin", "HEAD:main")
        _git(self.repo, "checkout", "-qb", "blocks")
        routes.write_text(body.replace("  return out;", block("head") + "  return out;"))
        _git(self.repo, "commit", "-qam", "head block")
        head = _git(self.repo, "rev-parse", "HEAD")
        _git(self.repo, "checkout", "-q", "main")
        routes.write_text(body.replace("  return out;", block("main") + "  return out;"))
        _git(self.repo, "commit", "-qam", "main block")
        _git(self.repo, "push", "-q", "origin", "HEAD:main")
        _git(self.repo, "fetch", "-q", "origin")
        main = _git(self.repo, "rev-parse", "origin/main")
        out = sweep.resolve_tree(self.repo, head, main, "merge")
        self.assertIsNotNone(out)
        commit, classes = out
        self.assertEqual(classes, ["insert-union"])
        self.assertEqual(_git(self.repo, "show", f"{commit}:routes.mjs") + "\n",
                         body.replace("  return out;", block("main") + block("head") + "  return out;"))
        self.assertEqual(_git(self.repo, "rev-list", "--parents", "-n1", commit).split()[1:], [head, main])

    def test_main_reports_rows_and_receipt(self):
        prs = Path(self.tmp.name) / "prs.json"
        receipt = Path(self.tmp.name) / "receipt.json"
        prs.write_text(json.dumps([self.pr, {**self.pr, "number": 8, "isDraft": True}]))
        self.assertEqual(sweep.main(["--repo", str(self.repo), "--prs", str(prs), "--receipt", str(receipt)]), 0)
        rows = json.loads(receipt.read_text())
        self.assertEqual([(r["pr"], r["result"]) for r in rows], [(7, "resolved")])


FAKE_PNPM = r"""
import json, pathlib, sys
args = sys.argv[1:]
if args == ["--version"]:
    print("9.15.9")
    sys.exit(0)
if "fail" in pathlib.Path("pnpm-workspace.yaml").read_text():
    sys.exit(1)
assert {"install", "--lockfile-only", "--ignore-scripts", "--ignore-pnpmfile", "--no-frozen-lockfile"} <= set(args)
assert "<<<<<<<" not in pathlib.Path("pnpm-lock.yaml").read_text()
deps = {}
for manifest in sorted(pathlib.Path(".").rglob("package.json")):
    deps.update(json.loads(manifest.read_text()).get("dependencies", {}))
pathlib.Path("pnpm-lock.yaml").write_text("lockfileVersion: '9.0'\n" + "".join(f"{k}: {v}\n" for k, v in sorted(deps.items())))
"""


class LockfileRegenTest(unittest.TestCase):
    """main and a PR each add a dependency; only pnpm-lock.yaml conflicts."""

    def setUp(self):
        import os
        self._environ = dict(os.environ)
        os.environ.update({"GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@t",
                           "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@t"})
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        fake = root / "bin" / "pnpm"
        fake.parent.mkdir()
        fake.write_text(f"#!{sys.executable}\n{FAKE_PNPM}")
        fake.chmod(0o755)
        os.environ["CONFLICT_SWEEP_PNPM"] = str(fake)
        self.origin, self.repo = root / "origin.git", root / "repo"
        _git(root, "init", "-q", "--bare", "-b", "main", str(self.origin))
        _git(root, "clone", "-q", str(self.origin), str(self.repo))
        self._write({"package.json": {"packageManager": "pnpm@9.15.9", "dependencies": {"a": "1"}},
                     "apps/x/package.json": {"name": "x"}},
                    lock="a: 1\n", extra={"pnpm-workspace.yaml": "packages:\n  - 'apps/*'\n", ".npmrc": "engine-strict=false\n"})
        _git(self.repo, "add", ".")
        _git(self.repo, "commit", "-qm", "base")
        _git(self.repo, "push", "-q", "origin", "HEAD:main")
        _git(self.repo, "checkout", "-qb", "feature")
        self._write({"apps/x/package.json": {"name": "x", "dependencies": {"b": "2"}}}, lock="a: 1\nb: 2\n")
        _git(self.repo, "commit", "-qam", "head adds b")
        _git(self.repo, "push", "-q", "origin", "feature")
        self.head = _git(self.repo, "rev-parse", "HEAD")
        _git(self.repo, "checkout", "-q", "main")
        self._write({"package.json": {"packageManager": "pnpm@9.15.9", "dependencies": {"a": "1", "c": "3"}}},
                    lock="a: 1\nc: 3\n")
        _git(self.repo, "commit", "-qam", "main adds c")
        _git(self.repo, "push", "-q", "origin", "HEAD:main")
        _git(self.repo, "fetch", "-q", "origin")
        self.pr = {"number": 9, "headRefName": "feature", "headRefOid": self.head,
                   "isDraft": False, "isCrossRepository": False, "baseRefName": "main", "labels": []}

    def tearDown(self):
        import os
        os.environ.clear()
        os.environ.update(self._environ)
        self.tmp.cleanup()

    def _write(self, manifests, lock, extra=None):
        for path, data in {**{k: json.dumps(v) + "\n" for k, v in manifests.items()}, **(extra or {}),
                           "pnpm-lock.yaml": "lockfileVersion: '9.0'\n" + lock}.items():
            (self.repo / path).parent.mkdir(parents=True, exist_ok=True)
            (self.repo / path).write_text(data)

    def _remote_head(self):
        return _git(self.repo, "ls-remote", str(self.origin), "feature").split()[0]

    def _commit_on(self, branch, path, text):
        _git(self.repo, "checkout", "-q", branch)
        (self.repo / path).parent.mkdir(parents=True, exist_ok=True)
        (self.repo / path).write_text(text)
        _git(self.repo, "add", ".")
        _git(self.repo, "commit", "-qm", f"{branch} edits {path}")

    def test_lockfile_only_conflict_is_regenerated_and_pushed(self):
        self.assertEqual(sweep.conflicted_files(self.repo, self.head), ["pnpm-lock.yaml"])
        skipped = sweep.repair(self.repo, self.pr, sys.stderr, push=True, regen=False)
        self.assertEqual(skipped["result"], "unresolved")
        done = sweep.repair(self.repo, self.pr, sys.stderr, push=True, ladder=False)
        self.assertEqual((done["result"], done["class"], done["pushed"]), ("resolved", "regen:pnpm-lock.yaml", True))
        _git(self.repo, "fetch", "-q", "origin")
        tip = _git(self.repo, "rev-parse", "origin/feature")
        self.assertEqual(_git(self.repo, "rev-list", "--parents", "-n1", tip).split()[1:],
                         [self.head, _git(self.repo, "rev-parse", "origin/main")])
        self.assertEqual(_git(self.repo, "show", f"{tip}:pnpm-lock.yaml"), "lockfileVersion: '9.0'\na: 1\nb: 2\nc: 3")
        self.assertEqual(sweep.conflicted_files(self.repo, tip), [])

    def test_hosted_tree_only_run_regenerates_the_lockfile(self):
        prs = Path(self.tmp.name) / "prs.json"
        receipt = Path(self.tmp.name) / "receipt.json"
        prs.write_text(json.dumps([self.pr]))
        self.assertEqual(sweep.main(["--repo", str(self.repo), "--prs", str(prs), "--tree-only",
                                     "--receipt", str(receipt)]), 0)
        rows = json.loads(receipt.read_text())
        self.assertEqual([(r["pr"], r["result"], r["class"]) for r in rows], [(9, "resolved", "regen:pnpm-lock.yaml")])

    def test_lockfile_plus_source_conflict_stays_unresolved(self):
        self._commit_on("main", "src/a.ts", "export const a = 'main';\n")
        _git(self.repo, "push", "-q", "origin", "HEAD:main")
        self._commit_on("feature", "src/a.ts", "export const a = 'head';\n")
        _git(self.repo, "push", "-q", "origin", "feature")
        head = _git(self.repo, "rev-parse", "HEAD")
        _git(self.repo, "fetch", "-q", "origin")
        result = sweep.repair(self.repo, {**self.pr, "headRefOid": head}, sys.stderr, push=True, ladder=False)
        self.assertEqual(result["result"], "unresolved")
        self.assertNotIn("reason", result)
        self.assertEqual(self._remote_head(), head)

    def test_failed_regen_leaves_the_branch_with_a_reason(self):
        self._commit_on("main", "pnpm-workspace.yaml", "packages:\n  - 'apps/*'\n# fail\n")
        _git(self.repo, "push", "-q", "origin", "HEAD:main")
        _git(self.repo, "fetch", "-q", "origin")
        result = sweep.repair(self.repo, self.pr, sys.stderr, push=True, ladder=False)
        self.assertEqual((result["result"], result["reason"]), ("unresolved", "lockfile-regen-failed"))
        self.assertEqual(self._remote_head(), self.head)

    def test_pr_that_changes_npmrc_is_not_regenerated(self):
        self._commit_on("feature", ".npmrc", "registry=https://example.invalid/\n")
        _git(self.repo, "push", "-q", "origin", "feature")
        head = _git(self.repo, "rev-parse", "HEAD")
        result = sweep.repair(self.repo, {**self.pr, "headRefOid": head}, sys.stderr, push=True, ladder=False)
        self.assertEqual((result["result"], result["detail"]), ("unresolved", ".npmrc differs from main"))
        self.assertEqual(self._remote_head(), head)

    def test_wrong_pnpm_version_is_refused(self):
        import os
        Path(os.environ["CONFLICT_SWEEP_PNPM"]).write_text(f"#!{sys.executable}\nprint('8.0.0')\n")
        result = sweep.repair(self.repo, self.pr, sys.stderr, push=True, ladder=False)
        self.assertEqual(result["reason"], "lockfile-regen-failed")
        self.assertIn("not the pinned 9.15.9", result["detail"])
        self.assertEqual(self._remote_head(), self.head)


if __name__ == "__main__":
    unittest.main()
