"""Real-Git regression tests for deterministic generated-conflict repair."""
from __future__ import annotations

import hashlib
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts/lanes"))
os.environ["LANES_EXECUTION_BACKEND"] = "local-test"
import git_housekeeping  # noqa: E402

git_housekeeping.install_process_fixture_env()
git_housekeeping.install_isolated_tempdirs()
import lane_runner as lane  # noqa: E402

GENERATED = "canon/SOURCES_OF_TRUTH.md"
GENERATED_COMMAND = ("node", "scripts/sources-of-truth.mjs", "--write")
REGISTRY_HEADER = '{"schema": "jovie-automation-registry/v1"}\n'


class LockfileConflictTest(unittest.TestCase):
    """JOV-6837/JOV-7594: a generated-file-only conflict is resolved without a model; anything else is not."""

    def test_rechecks_target_immediately_before_runner_owned_install_and_push(self):
        for conflict in (True, False):
            calls = []
            def shell(args, **kwargs):
                calls.append(args)
                return SimpleNamespace(returncode=1 if args[:2] == ["git", "merge"] and conflict else 0,
                                       stdout="pnpm-lock.yaml\n" if args[:2] == ["git", "diff"] else "", stderr="")
            guard = Mock(side_effect=[None, lane.RepairStopped("target-pr-merged", {"state": "MERGED"}, "command")])
            with self.subTest(conflict=conflict), patch.object(lane, "sh", side_effect=shell):
                with self.assertRaises(lane.RepairStopped):
                    lane.resolve_generated_conflict(Path("/not-used"), "branch", None, guard=guard)
            self.assertFalse(any(cmd[:2] == ["pnpm", "install"] or cmd[:2] == ["git", "push"] for cmd in calls))

    def git(self, *args, cwd):
        return subprocess.run(["git", "-c", "user.email=t@t", "-c", "user.name=t", *args], cwd=cwd,
                              check=True, capture_output=True, text=True).stdout.strip()

    def repo(self, tmp: Path, pr_changes: dict, main_changes: dict | None = None, base_extra: dict | None = None):
        origin, work = tmp / "origin.git", tmp / "work"
        self.git("init", "-q", "--bare", "-b", "main", str(origin), cwd=tmp)
        self.git("clone", "-q", str(origin), str(work), cwd=tmp)
        for name, text in {"package.json": "{}\n", "pnpm-lock.yaml": "base\n", "a.ts": "a\n",
                           **(base_extra or {})}.items():
            (work / name).parent.mkdir(parents=True, exist_ok=True)
            (work / name).write_text(text)
        self.git("add", "-A", cwd=work)
        self.git("commit", "-qm", "base", cwd=work)
        self.git("push", "-q", "origin", "HEAD:main", cwd=work)
        self.git("checkout", "-q", "-b", "devin/jov-1-20260927", cwd=work)
        for name, text in pr_changes.items():
            (work / name).parent.mkdir(parents=True, exist_ok=True)
            (work / name).write_text(text)
        self.git("add", "-A", cwd=work)
        self.git("commit", "-qm", "pr", cwd=work)
        self.git("push", "-q", "origin", "HEAD:devin/jov-1-20260927", cwd=work)
        self.git("checkout", "-q", "main", cwd=work)
        for name, text in (main_changes or {"pnpm-lock.yaml": "main\n", "a.ts": "main\n"}).items():
            if text is None:
                (work / name).unlink()
                continue
            (work / name).parent.mkdir(parents=True, exist_ok=True)
            (work / name).write_text(text)
        self.git("add", "-A", cwd=work)
        self.git("commit", "-qm", "main moves", cwd=work)
        self.git("push", "-q", "origin", "HEAD:main", cwd=work)
        self.git("checkout", "-q", "devin/jov-1-20260927", cwd=work)
        self.git("fetch", "-q", "origin", cwd=work)
        return origin, work

    def run_resolve(self, work: Path, *, timed_out=False):
        real, calls = lane.sh, []
        self.timeouts = {}

        def sh(args, cwd=None, timeout=600, env=None, log=None, stream=False):
            calls.append(args)
            self.timeouts[tuple(args)] = timeout
            if timed_out and args == list(lane.fix_red_source_edits.SHIPPING_SNAPSHOT_COMMAND):
                (Path(cwd) / "docs/metrics/blog-publish-latency-latest.json").write_text("partial\n")
                raise subprocess.TimeoutExpired(args, timeout)
            if args[:2] == ["pnpm", "install"]:
                (Path(cwd) / "pnpm-lock.yaml").write_text("regenerated\n")
                return SimpleNamespace(returncode=0, stdout="", stderr="")
            # Fake the generator unless the fixture commits the real one.
            if args == list(GENERATED_COMMAND) and not (Path(cwd) / args[1]).exists():
                target = Path(cwd) / GENERATED
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_text("regenerated\n")
                return SimpleNamespace(returncode=0, stdout="", stderr="")
            return real(args, cwd=cwd, timeout=timeout, env=env)
        lane.sh = sh
        try:
            with open(os.devnull, "w") as log:
                env = {**os.environ, "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@t",
                       "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@t"}
                saved = dict(os.environ)
                os.environ.update(env)
                try:
                    return lane.resolve_generated_conflict(work, "devin/jov-1-20260927", log), calls
                finally:
                    os.environ.clear()
                    os.environ.update(saved)
        finally:
            lane.sh = real

    def test_lockfile_only_conflict_is_regenerated_and_pushed(self):
        with tempfile.TemporaryDirectory() as tmp:
            origin, work = self.repo(Path(tmp), {"pnpm-lock.yaml": "pr\n"})
            ok, calls = self.run_resolve(work)
            self.assertTrue(ok)
            self.assertIn(["pnpm", "install", "--lockfile-only", "--ignore-scripts"], calls)
            pushed = self.git("show", "devin/jov-1-20260927:pnpm-lock.yaml", cwd=origin)
            self.assertEqual(pushed, "regenerated")
            self.assertEqual(self.git("show", "devin/jov-1-20260927:a.ts", cwd=origin), "main")

    def test_generated_file_conflict_is_regenerated_and_pushed(self):
        """JOV-7594: a generated-file conflict regenerates instead of hand-merging."""
        path = GENERATED
        with tempfile.TemporaryDirectory() as tmp:
            origin, work = self.repo(Path(tmp), {path: "pr\n"},
                                     main_changes={path: "main\n", "a.ts": "main\n"})
            ok, calls = self.run_resolve(work)
            self.assertTrue(ok)
            self.assertIn(list(GENERATED_COMMAND), calls)
            self.assertNotIn(["pnpm", "install", "--lockfile-only", "--ignore-scripts"], calls)
            self.assertEqual(self.git("show", f"devin/jov-1-20260927:{path}", cwd=origin), "regenerated")
            self.assertEqual(self.git("show", "devin/jov-1-20260927:a.ts", cwd=origin), "main")

    def test_retired_generated_file_takes_mains_deletion(self):
        """Main stopped committing derived files; a branch that edited one takes the deletion."""
        for path in sorted(lane.fix_red_source_edits.RETIRED_GENERATED):
            with self.subTest(path=path), tempfile.TemporaryDirectory() as tmp:
                origin, work = self.repo(Path(tmp), {path: "pr\n", "pnpm-lock.yaml": "pr\n"},
                                         main_changes={path: None, "pnpm-lock.yaml": "main\n"},
                                         base_extra={path: "base\n"})
                ok, _ = self.run_resolve(work)
                self.assertTrue(ok)
                tree = self.git("ls-tree", "-r", "--name-only", "devin/jov-1-20260927", cwd=origin)
                self.assertNotIn(path, tree.splitlines())
                self.assertEqual(self.git("show", "devin/jov-1-20260927:pnpm-lock.yaml", cwd=origin),
                                 "regenerated")

    def test_shipping_snapshots_regenerate_once_from_main_and_fast_forward(self):
        paths = [f"docs/metrics/{name}-latest.json" for name in
                 ("blog-publish-latency", "review-escapes", "shipping-slo", "stage-timings")]
        generator = "scripts/shipping-slo-report.mjs"
        script = (
            "import {readFileSync,writeFileSync} from 'node:fs';\n"
            f"const paths = {json.dumps(paths)};\n"
            "if(process.argv[2] !== 'refresh-latest') throw Error('wrong command');\n"
            "for(const p of paths) {\n"
            "  if(readFileSync(p,'utf8') !== 'main\\n') throw Error('must restore main');\n"
            "  writeFileSync(p,'regenerated\\n');\n"
            "}\n"
        )
        for conflicts, fails, timed_out in ((1, False, False), (4, False, False), (1, True, False), (4, True, False), (1, True, True)):
            with self.subTest(conflicts=conflicts, fails=fails, timed_out=timed_out), tempfile.TemporaryDirectory() as tmp:
                changes = {p: "pr\n" if i < conflicts else "main\n" for i, p in enumerate(paths)}
                workflow = ".github/workflows/shipping-slo.yml"
                changes[workflow] = "jobs:\n  measure:\n    timeout-minutes: 35\n"
                changes[generator] = (
                    "import {writeFileSync} from 'node:fs';\n"
                    f"writeFileSync({json.dumps(paths[0])}, 'partial\\n'); process.exit(1);\n"
                ) if fails else script
                origin, work = self.repo(Path(tmp), changes,
                                         main_changes={**{p: "main\n" for p in paths}, "a.ts": "main\n",
                                                       workflow: "jobs:\n  measure:\n    timeout-minutes: 35\n"})
                before = self.git("rev-parse", "HEAD", cwd=work)
                ok, calls = self.run_resolve(work, timed_out=timed_out)
                self.assertEqual(ok, not fails)
                self.assertEqual(calls.count(["node", generator, "refresh-latest"]), 1)
                self.assertEqual(self.timeouts[("node", generator, "refresh-latest")], 35 * 60)
                for path in paths:
                    self.assertEqual(self.git("show", f"devin/jov-1-20260927:{path}", cwd=origin),
                                     changes[path].strip() if fails else "regenerated")
                if fails:
                    self.assertFalse(any(cmd[:2] == ["git", "push"] for cmd in calls))
                    self.assertEqual(self.git("rev-parse", "HEAD", cwd=work), before)
                    self.assertEqual(self.git("status", "--porcelain", cwd=work), "")
                else:
                    self.git("merge-base", "--is-ancestor", before, "HEAD", cwd=work)
                    self.git("merge-base", "--is-ancestor", "origin/main", "HEAD", cwd=work)

    def test_append_only_registry_conflict_keeps_both_sides_without_a_model(self):
        """2026-10-29: canon/automation-registry.jsonl conflicted on 4 PRs; both sides' lines are the merge."""
        path = "canon/automation-registry.jsonl"
        header = REGISTRY_HEADER
        with tempfile.TemporaryDirectory() as tmp:
            origin, work = self.repo(Path(tmp), {path: header + '{"id":"base"}\n{"id":"pr"}\n'},
                                     main_changes={path: header + '{"id":"base"}\n{"id":"main"}\n', "a.ts": "main\n"})
            ok, calls = self.run_resolve(work)
            self.assertTrue(ok)
            merged = self.git("show", f"devin/jov-1-20260927:{path}", cwd=origin)
            self.assertIn('"id":"pr"', merged)
            self.assertIn('"id":"main"', merged)
            self.assertNotIn("<<<<<<<", merged)

    def test_repository_source_map_conflict_regenerates_from_both_sources(self):
        path = "docs/REPOSITORY_SOURCES.md"
        generator = "scripts/repository_docs.py"
        registry = json.dumps({
            "schemaVersion": 1, "repository": "JovieInc/fixture", "output": path,
            "entrypoints": ["package.json"], "imports": [],
            "sources": [{"path": name, "purpose": "fixture source"}
                        for name in ("a.ts", "package.json")],
        })
        with tempfile.TemporaryDirectory() as tmp:
            origin, work = self.repo(Path(tmp), {
                path: "pr\n", generator: (ROOT / generator).read_text(),
                "repository-docs.json": registry, "package.json": '{"name":"branch"}\n',
            }, main_changes={path: "main\n", "a.ts": "main\n"})
            ok, calls = self.run_resolve(work)
            self.assertTrue(ok)
            command = ["python3", generator, "--write"]
            self.assertEqual(calls.count(command), 1)
            restored = ["git", "checkout", "origin/main", "--", path]
            self.assertLess(calls.index(restored), calls.index(command))
            pushed = self.git("show", f"devin/jov-1-20260927:{path}", cwd=origin)
            self.assertEqual(pushed, (work / path).read_text().strip())
            for source in (b"main\n", b'{"name":"branch"}\n'):
                self.assertIn(hashlib.sha256(source).hexdigest(), pushed)
            self.assertNotIn("<<<<<<<", pushed)
            checked = subprocess.run(["python3", generator], cwd=work, capture_output=True, text=True)
            self.assertEqual(checked.returncode, 0, checked.stdout + checked.stderr)

    def test_scoped_rules_have_no_generated_record(self):
        # Rule scopes are derived from each rule's own frontmatter; no shared record to regenerate.
        self.assertFalse(any("agent-context" in path for path in lane.remediation.GENERATED_RESOLVERS))
        self.assertIn("canon/automation-registry.jsonl", lane.remediation.RESOLVABLE_CONFLICT_FILES)

    def test_registry_edits_to_the_same_id_stay_unresolved(self):
        path = "canon/automation-registry.jsonl"
        header = REGISTRY_HEADER
        with tempfile.TemporaryDirectory() as tmp:
            _, work = self.repo(Path(tmp), {path: header + '{"id":"base","value":"pr"}\n'},
                                main_changes={path: header + '{"id":"base","value":"main"}\n'})
            ok, _ = self.run_resolve(work)
            self.assertFalse(ok)
            self.assertEqual((work / path).read_text(), header + '{"id":"base","value":"pr"}\n')
    def test_sources_of_truth_conflict_regenerates_from_merged_source(self):
        path = "canon/SOURCES_OF_TRUTH.md"
        generator = "scripts/sources-of-truth.mjs"
        source = "canon/sources-of-truth.json"
        script = (
            "import {readFileSync,writeFileSync} from 'node:fs';\n"
            f"if(readFileSync('{path}','utf8') !== 'main\\n') throw Error('must restore main');\n"
            f"writeFileSync('{path}',JSON.parse(readFileSync('{source}','utf8')).domains.join('\\n'));\n"
        )
        with tempfile.TemporaryDirectory() as tmp:
            origin, work = self.repo(Path(tmp), {path: "pr\n", generator: script,
                                     source: '{"domains":["engineering-wins","proof-stats"]}'},
                                     main_changes={path: "main\n", "a.ts": "main\n"})
            ok, calls = self.run_resolve(work)
            self.assertTrue(ok)
            self.assertEqual(calls.count(["node", generator, "--write"]), 1)
            self.assertEqual(self.git("show", f"devin/jov-1-20260927:{path}", cwd=origin),
                             "engineering-wins\nproof-stats")
            self.assertEqual(self.git("show", "devin/jov-1-20260927:a.ts", cwd=origin), "main")

    def test_mixed_generated_conflicts_run_each_resolver_once(self):
        with tempfile.TemporaryDirectory() as tmp:
            origin, work = self.repo(Path(tmp), {"pnpm-lock.yaml": "pr\n", GENERATED: "pr\n"},
                                     main_changes={"pnpm-lock.yaml": "main\n", GENERATED: "main\n"})
            ok, calls = self.run_resolve(work)
            self.assertTrue(ok)
            self.assertEqual(calls.count(["pnpm", "install", "--lockfile-only", "--ignore-scripts"]), 1)
            self.assertEqual(calls.count(list(GENERATED_COMMAND)), 1)

    def test_cleanly_merged_generated_file_is_also_regenerated(self):
        with tempfile.TemporaryDirectory() as tmp:
            origin, work = self.repo(Path(tmp), {"pnpm-lock.yaml": "pr\n"},
                                     main_changes={"pnpm-lock.yaml": "main\n", GENERATED: "main scopes\n"})
            ok, calls = self.run_resolve(work)
            self.assertTrue(ok)
            self.assertEqual(calls.count(list(GENERATED_COMMAND)), 1)
            self.assertEqual(self.git("show", f"devin/jov-1-20260927:{GENERATED}", cwd=origin), "regenerated")

    def test_a_source_conflict_is_left_to_the_agent_untouched(self):
        with tempfile.TemporaryDirectory() as tmp:
            origin, work = self.repo(Path(tmp), {"pnpm-lock.yaml": "pr\n", "a.ts": "pr\n"})
            before = self.git("rev-parse", "devin/jov-1-20260927", cwd=origin)
            ok, calls = self.run_resolve(work)
            self.assertFalse(ok)
            self.assertNotIn(["pnpm", "install", "--lockfile-only", "--ignore-scripts"], calls)
            self.assertFalse((work / ".git" / "MERGE_HEAD").exists(), "merge aborted")
            self.assertEqual(self.git("rev-parse", "devin/jov-1-20260927", cwd=origin), before)

    def test_failed_generated_restore_or_generator_stops_before_staging(self):
        for failure in ("checkout", "generator"):
            calls = []
            def shell(args, **kwargs):
                calls.append(args)
                failed = (failure == "checkout" and args[:2] == ["git", "checkout"]
                          or failure == "generator" and args[0] == "node")
                return SimpleNamespace(returncode=int(failed), stdout="", stderr="")
            with self.subTest(failure=failure), patch.object(lane, "sh", side_effect=shell):
                self.assertFalse(lane.regenerate_merged_generated(
                    Path("/not-used"), [GENERATED], None))
            self.assertFalse(any(cmd[:2] == ["git", "add"] for cmd in calls))
