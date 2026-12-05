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


class LockfileSweepTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.repo = self.root / "repo"
        self.origin = self.root / "origin.git"
        _git(self.root, "init", "-q", "--bare", "-b", "main", str(self.origin))
        _git(self.root, "clone", "-q", str(self.origin), str(self.repo))
        self.bin = self.root / "bin"
        self.bin.mkdir()
        self.pnpm = self.bin / "pnpm"
        self.env = {**os.environ, "PATH": f"{self.bin}{os.pathsep}{os.environ['PATH']}",
                    "GIT_AUTHOR_NAME": "fixture", "GIT_AUTHOR_EMAIL": "fixture@example.test",
                    "GIT_COMMITTER_NAME": "fixture", "GIT_COMMITTER_EMAIL": "fixture@example.test",
                    "GH_TOKEN": "synthetic-token"}
        self.marker = self.root / "pnpm-ran"
        self.output = b"lockfileVersion: '9.0'\nfixture: 2.0.0\n"
        self.stub()

    def stub(self, *, fail=False, changed=True):
        self.pnpm.write_text(
            f"#!{sys.executable}\n"
            "import json, os, sys\n"
            "from pathlib import Path\n"
            f"Path({str(self.marker)!r}).touch()\n"
            "assert 'GH_TOKEN' not in os.environ\n"
            "assert Path.cwd() != Path(os.environ['HOME'])\n"
            "if sys.argv[1:] == ['--version']:\n"
            "    print('9.15.9')\n"
            "    sys.exit(0)\n"
            "assert set(sys.argv[1:]) >= {'install', '--lockfile-only', '--ignore-scripts', "
            "'--ignore-pnpmfile', '--no-frozen-lockfile'}\n"
            "assert not (Path.cwd() / '.git').exists()\n"
            "assert not Path('.pnpmfile.cjs').exists()\n"
            "assert json.loads(Path('package.json').read_text())['dependencies']['fixture'] == '2.0.0'\n"
            "lockfile = Path('pnpm-lock.yaml')\n"
            "assert 'fixture: main' in lockfile.read_text()\n"
            f"if {fail!r}:\n"
            "    sys.exit(11)\n"
            f"if {changed!r}:\n"
            f"    lockfile.write_bytes({self.output!r})\n"
        )
        self.pnpm.chmod(0o755)

    def write(self, path, text):
        file = self.repo / path
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(text)

    def fixture(self, *, overlap=None, pin="pnpm@9.15.9", spec="2.0.0", paths=("pnpm-lock.yaml",)):
        def write_side(side, dependency, package_manager):
            for path in paths:
                self.write(path, f"lockfileVersion: '9.0'\nfixture: {side}\n")
                self.write(Path(path).with_name("package.json"), json.dumps({
                    "name": "fixture", "packageManager": package_manager, "dependencies": {"fixture": dependency},
                }))
            if overlap and overlap.endswith(".py"):
                self.write(overlap, f"# {side}\n")
            elif overlap:
                extra = f'  "{side}": 1,\n' if side != "base" else ""
                self.write(overlap, '{\n' + extra + '  "shared": true\n}\n')

        write_side("base", "1.0.0", "pnpm@9.15.9")
        _git(self.repo, "add", ".")
        _git(self.repo, "commit", "-qm", "base")
        _git(self.repo, "push", "-q", "origin", "HEAD:main")
        _git(self.repo, "switch", "-qc", "feature")
        write_side("feature", spec, pin)
        _git(self.repo, "commit", "-qam", "feature changes")
        self.head = _git(self.repo, "rev-parse", "HEAD")
        _git(self.repo, "push", "-q", "origin", "feature")
        _git(self.repo, "switch", "-q", "main")
        write_side("main", "1.0.0", "pnpm@9.15.9")
        _git(self.repo, "commit", "-qam", "main changes")
        _git(self.repo, "push", "-q", "origin", "main")
        self.pr = {"number": 7, "headRefName": "feature", "headRefOid": self.head,
                   "isDraft": False, "isCrossRepository": False, "baseRefName": "main", "labels": []}

    def run_cli(self, *extra):
        prs, receipt = self.root / "prs.json", self.root / "receipt.json"
        prs.write_text(json.dumps([self.pr]))
        done = subprocess.run(
            [sys.executable, sweep.__file__, "--repo", str(self.repo), "--prs", str(prs),
             "--receipt", str(receipt), *extra],
            env=self.env, check=True, text=True, capture_output=True,
        )
        row, = json.loads(receipt.read_text())
        self.assertEqual([json.loads(line) for line in done.stdout.splitlines()], [row])
        return row

    def test_hosted_entry_point_regenerates_lockfiles_from_main_and_merged_manifests(self):
        paths = ("pnpm-lock.yaml", "apps/eve-pilot/pnpm-lock.yaml")
        self.fixture(paths=paths)
        self.assertEqual(set(sweep.conflicted_files(self.repo, self.head)), set(paths))
        row = self.run_cli("--tree-only")
        self.assertEqual((row["result"], row.get("class"), row.get("pushed")),
                         ("resolved", "pnpm-lockfile-regen", False))
        main = _git(self.repo, "rev-parse", "origin/main")
        self.assertEqual(_git(self.repo, "rev-list", "--parents", "-n1", row["commit"]).split()[1:], [self.head, main])
        for path in paths:
            commit_bytes = subprocess.check_output(["git", "show", f"{row['commit']}:{path}"], cwd=self.repo)
            self.assertEqual(commit_bytes, self.output)
        self.assertEqual(_git(self.repo, "ls-remote", "origin", "feature").split()[0], self.head)

    def test_source_plus_lockfile_never_reaches_a_resolver(self):
        self.fixture(overlap="source.py")
        for args in ([], ["--tree-only"]):
            row = self.run_cli(*args)
            self.assertEqual(row["result"], "unresolved")
            self.assertEqual(set(row["files"]), {"source.py", "pnpm-lock.yaml"})
        self.assertFalse(self.marker.exists())

    def test_generated_registry_requiring_a_build_stays_unresolved(self):
        budget = "apps/web/scripts/route-js-budgets.json"
        self.fixture(overlap=budget, paths=())
        row = self.run_cli("--tree-only")
        self.assertEqual((row["result"], row["files"]), ("unresolved", [budget]))
        self.assertFalse(self.marker.exists())

    def test_install_failure_and_no_op_stay_unresolved(self):
        self.fixture()
        for fail, changed in ((True, True), (False, False)):
            with self.subTest(fail=fail):
                self.stub(fail=fail, changed=changed)
                row = self.run_cli("--tree-only")
                self.assertEqual((row["result"], row["reason"]), ("unresolved", "lockfile-regen-failed"))
                self.assertNotIn("commit", row)

    def test_candidate_cannot_select_another_pnpm_version(self):
        self.fixture(pin="pnpm@10.0.0")
        row = self.run_cli("--tree-only")
        self.assertEqual((row["result"], row["reason"]), ("unresolved", "lockfile-regen-failed"))
        self.assertFalse(self.marker.exists())

    def test_candidate_cannot_introduce_an_external_dependency_source(self):
        self.fixture(spec="https://example.test/fixture.tgz")
        row = self.run_cli("--tree-only")
        self.assertEqual((row["result"], row["reason"]), ("unresolved", "lockfile-regen-failed"))
        self.assertFalse(self.marker.exists())

    def test_local_push_preserves_claim_and_fast_forward_fences(self):
        self.fixture()
        with patch.dict(os.environ, self.env, clear=True):
            blocked = sweep.repair(self.repo, self.pr, sys.stderr, push=True, claimed=lambda _: True)
            self.assertEqual((blocked["result"], blocked["pushed"]), ("claimed", False))
            self.assertEqual(_git(self.repo, "ls-remote", "origin", "feature").split()[0], self.head)
            delivered = sweep.repair(self.repo, self.pr, sys.stderr, push=True)
            self.assertEqual((delivered["result"], delivered["pushed"]), ("resolved", True))
            self.assertEqual(_git(self.repo, "ls-remote", "origin", "feature").split()[0], delivered["commit"])
            _git(self.repo, "switch", "-qc", "advanced", delivered["commit"])
            _git(self.repo, "commit", "--allow-empty", "-qm", "remote branch advanced")
            _git(self.repo, "push", "-q", "origin", "HEAD:feature")
            self.assertEqual(sweep.repair(self.repo, self.pr, sys.stderr, push=True)["result"], "push-rejected")


if __name__ == "__main__":
    unittest.main()
