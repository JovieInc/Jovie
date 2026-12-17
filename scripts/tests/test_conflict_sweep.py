import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lanes"))
import conflict_sweep as sweep  # noqa: E402

PRESS_BASELINE = "scripts/invariants/art-direction/press-state.baseline.json"
PRESS_SCHEMA = "jovie.art-direction-press-state/v1"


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
        self._environ = dict(os.environ)
        self._lane_runner = sys.modules.get("lane_runner")
        self._lane_sh = getattr(self._lane_runner, "sh", None)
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
        os.environ.clear()
        os.environ.update(self._environ)
        self.tmp.cleanup()
        # The worktree ladder points lane_runner.sh at git_only for the sweep process; restore
        # it so a later test module that drives lane_runner (test_generated_conflicts) is not
        # left running git-only.
        if self._lane_runner is not None:
            self._lane_runner.sh = self._lane_sh
        else:
            sys.modules.pop("lane_runner", None)

    def _press_state_conflict(self, head_rows):
        path = self.repo / PRESS_BASELINE
        path.parent.mkdir(parents=True)

        def write(rows):
            ids = [f"raw-clickable:apps/web/components/{row}.tsx#1" for row in rows]
            path.write_text(json.dumps({"schema": PRESS_SCHEMA, "ids": ids}, indent=2) + "\n")

        write("ABCDEF")
        _git(self.repo, "add", PRESS_BASELINE)
        _git(self.repo, "commit", "-qm", "record baseline")
        _git(self.repo, "checkout", "-qb", "press")
        write(head_rows)
        _git(self.repo, "commit", "-qam", "feature resolves adjacent ids")
        head = _git(self.repo, "rev-parse", "HEAD")
        _git(self.repo, "checkout", "-q", "main")
        write("ADEF")
        _git(self.repo, "commit", "-qam", "main resolves adjacent ids")
        main = _git(self.repo, "rev-parse", "HEAD")
        merged = sweep.tree_merge(self.repo, head, main)
        self.assertIsNotNone(merged)
        self.assertEqual(merged[1], [PRESS_BASELINE])
        return head, main, merged

    def test_press_state_conflict_keeps_both_parents_deletions(self):
        head, main, merged = self._press_state_conflict("ABEF")
        resolution = sweep.resolve_tree(self.repo, head, main, "merge", merged)
        self.assertIsNotNone(resolution)
        commit, _ = resolution
        self.assertEqual(_git(self.repo, "rev-list", "--parents", "-n1", commit).split()[1:], [head, main])
        baseline = json.loads(_git(self.repo, "show", f"{commit}:{PRESS_BASELINE}"))
        self.assertEqual(baseline, {
            "schema": PRESS_SCHEMA,
            "ids": [f"raw-clickable:apps/web/components/{row}.tsx#1" for row in "AEF"],
        })

    def test_press_state_conflict_with_added_id_needs_review(self):
        head, main, merged = self._press_state_conflict("ABXEF")
        self.assertIsNone(sweep.resolve_tree(self.repo, head, main, "merge", merged))

    def test_press_state_worktree_repair_uses_the_same_deletion_rule(self):
        head, main, _ = self._press_state_conflict("ABEF")
        _git(self.repo, "update-ref", "refs/remotes/origin/main", main)
        _git(self.repo, "checkout", "-q", "press")
        with patch.object(sweep, "resolve_hunks_text", side_effect=AssertionError("used additive resolver")) as additive:
            self.assertTrue(sweep.fix_red_source_edits.resolve_additive_list_conflict(
                self.repo, "press", sys.stderr, sh=sweep.git_only, merge_entries=additive, push=False))
        self.assertEqual(_git(self.repo, "rev-list", "--parents", "-n1", "HEAD").split()[1:], [head, main])
        baseline = json.loads(_git(self.repo, "show", f"HEAD:{PRESS_BASELINE}"))
        self.assertEqual(baseline["ids"], [f"raw-clickable:apps/web/components/{row}.tsx#1" for row in "AEF"])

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

    def _lockfile_conflict(self, *, source_conflict=False):
        lockfile = self.repo / "pnpm-lock.yaml"
        manifest = self.repo / "package.json"
        source = self.repo / "lanes.mjs"
        _git(self.repo, "checkout", "-q", "main")
        lockfile.write_text("base lockfile\n")
        manifest.write_text('{"packageManager":"pnpm@9.15.9"}\n')
        _git(self.repo, "add", ".")
        _git(self.repo, "commit", "-qm", "base lockfile")
        _git(self.repo, "checkout", "-qb", "deps")
        lockfile.write_text("head lockfile\n")
        manifest.write_text('{"packageManager":"pnpm@9.15.9","dependencies":{"dep":"2.0.0"}}\n')
        if source_conflict:
            source.write_text(source.read_text().replace("main.test.mjs", "head-deps.test.mjs"))
        _git(self.repo, "commit", "-qam", "head updates a dependency")
        head = _git(self.repo, "rev-parse", "HEAD")
        _git(self.repo, "push", "-q", "origin", "deps")
        _git(self.repo, "checkout", "-q", "main")
        lockfile.write_text("main lockfile\n")
        if source_conflict:
            source.write_text(source.read_text().replace("main.test.mjs", "main-deps.test.mjs"))
        _git(self.repo, "commit", "-qam", "main updates the lockfile")
        _git(self.repo, "push", "-q", "origin", "main")
        _git(self.repo, "fetch", "-q", "origin")
        return {**self.pr, "headRefName": "deps", "headRefOid": head}

    def _stub_pnpm(self):
        pnpm = Path(self.tmp.name) / "pnpm"
        pnpm.write_text(f"#!{sys.executable}\n" + """
import json
import os
import sys
from pathlib import Path
if sys.argv[1:] == ["--version"]:
    print("9.15.9")
    raise SystemExit(0)
assert sys.argv[1] == "install"
assert {"--lockfile-only", "--ignore-scripts", "--ignore-pnpmfile"} <= set(sys.argv)
assert "GH_TOKEN" not in os.environ
assert not Path("lanes.mjs").exists()
lockfile = Path("pnpm-lock.yaml")
assert lockfile.read_text() == "main lockfile\\n"
dependency = json.loads(Path("package.json").read_text())["dependencies"]["dep"]
lockfile.write_text(f"regenerated dep@{dependency}\\n")
""")
        pnpm.chmod(0o755)
        return pnpm

    def test_tree_only_regenerates_lockfile_from_merged_manifest_and_pushes(self):
        pr = self._lockfile_conflict()
        pnpm = self._stub_pnpm()
        with patch.dict(os.environ, {"PATH": f"{pnpm.parent}:{os.environ['PATH']}", "GH_TOKEN": "fixture"}):
            result = sweep.repair(self.repo, pr, sys.stderr, push=True, ladder=False)
        self.assertEqual((result["result"], result.get("class"), result.get("pushed")),
                         ("resolved", "lockfile-regen", True))
        expected = Path(self.tmp.name) / "expected"
        expected.mkdir()
        (expected / "pnpm-lock.yaml").write_text("main lockfile\n")
        (expected / "package.json").write_text(_git(self.repo, "show", f"{pr['headRefOid']}:package.json"))
        subprocess.run([str(pnpm), "install", "--lockfile-only", "--ignore-scripts", "--ignore-pnpmfile"],
                       cwd=expected, env={}, check=True)
        tip = _git(self.repo, "ls-remote", str(self.origin), "deps").split()[0]
        self.assertEqual(_git(self.repo, "show", f"{tip}:pnpm-lock.yaml") + "\n",
                         (expected / "pnpm-lock.yaml").read_text())
        self.assertEqual(_git(self.repo, "rev-list", "--parents", "-n1", tip).split()[1:],
                         [pr["headRefOid"], _git(self.repo, "rev-parse", "origin/main")])

    def test_lockfile_and_source_conflicts_stay_unresolved(self):
        pr = self._lockfile_conflict(source_conflict=True)
        result = sweep.repair(self.repo, pr, sys.stderr, push=True)
        self.assertEqual(result["result"], "unresolved")
        self.assertCountEqual(result["files"], ["lanes.mjs", "pnpm-lock.yaml"])
        self.assertEqual(_git(self.repo, "ls-remote", str(self.origin), "deps").split()[0], pr["headRefOid"])

    def test_failed_lockfile_regeneration_leaves_branch_unchanged(self):
        pr = self._lockfile_conflict()
        pnpm = self._stub_pnpm()
        pnpm.write_text(pnpm.read_text().replace('dependency =', 'raise SystemExit(1)\ndependency ='))
        with patch.dict(os.environ, {"PATH": f"{pnpm.parent}:{os.environ['PATH']}"}):
            result = sweep.repair(self.repo, pr, sys.stderr, push=True, ladder=False)
        self.assertEqual((result["result"], result.get("reason")), ("unresolved", "lockfile-regen-failed"))
        self.assertEqual(_git(self.repo, "ls-remote", str(self.origin), "deps").split()[0], pr["headRefOid"])

    def test_main_reports_rows_and_receipt(self):
        prs = Path(self.tmp.name) / "prs.json"
        receipt = Path(self.tmp.name) / "receipt.json"
        prs.write_text(json.dumps([self.pr, {**self.pr, "number": 8, "isDraft": True}]))
        self.assertEqual(sweep.main(["--repo", str(self.repo), "--prs", str(prs), "--receipt", str(receipt)]), 0)
        rows = json.loads(receipt.read_text())
        self.assertEqual([(r["pr"], r["result"]) for r in rows], [(7, "resolved")])


SHARD = Path(__file__).resolve().parent / "fixtures" / "conflict-sweep" / "registry-shard-28912"
SHARD_PATH = ".github/scripts/pr-visual-non-rendering-auth.mjs"


class RegistryShardConflictTest(unittest.TestCase):
    """JovieInc/Jovie#28912: main grew a registry shard's header while the PR appended entries.

    The fixtures are the exact bytes of origin/main, the PR head and the tree the
    sweep pushed for that PR (`0b6d0bea33`), so this pins the shape that the tree
    tier's insert-union has to keep resolving with no model.
    """

    def side(self, name):
        return (SHARD / name).read_text()

    def conflicted(self, head=None):
        main = self.side("main.mjs.txt").splitlines(keepends=True)
        head = (head or self.side("head.mjs.txt")).splitlines(keepends=True)
        return "".join(main[:20]) + _diff3("".join(main[20:23]), "", "".join(head[11:16])) + main[23]

    def test_the_real_shard_conflict_resolves_to_the_tree_the_sweep_pushed(self):
        self.assertEqual(sweep.resolve_file_text(SHARD_PATH, self.conflicted()),
                         (self.side("merged.mjs.txt"), {"insert-union"}))

    def test_a_shard_whose_sides_add_the_same_entry_stays_unresolved(self):
        head = self.side("head.mjs.txt").replace(
            "  'apps/web/lib/auth/ba-secret-columns.ts',\n",
            "  'apps/web/lib/auth/ba-secret-columns.ts',\n  'apps/web/lib/auth/final-response.ts',\n")
        self.assertIsNone(sweep.resolve_file_text(SHARD_PATH, self.conflicted(head)))

    def test_the_entry_union_alone_does_not_cover_the_shard_header(self):
        # The header (import, spread row, opener) only resolves through the tree tier's
        # insert-union; the entry-only union refuses a side that carries it.
        self.assertIsNone(sweep.merge_additive_quoted_entries(self.side("head.mjs.txt"),
                                                              self.side("main.mjs.txt")))


if __name__ == "__main__":
    unittest.main()
