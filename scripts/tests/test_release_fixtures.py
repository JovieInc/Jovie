#!/usr/bin/env python3
"""Every fixture a release test reads ships in the release.

A release runs LANE_TESTS inside a tree staged from scripts/lanes plus RELEASE_EXTRAS only, so a
fixture a test reads must be in RELEASE_EXTRAS too. #24855 read the pool-feed idle-stretch fixture
at import without adding it, and its merge group failed: the staged self-test raised
FileNotFoundError, the update was refused, and the structural ci-fast lane went red.
"""
from __future__ import annotations

import ast
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts" / "lanes"))
import release_closure  # noqa: E402  (release runtime closure; JOV-18537)


def release_lists(path=ROOT / "scripts/lanes/lane_runner.py"):
    """LANE_TESTS and RELEASE_EXTRAS as lane_runner.py declares them (literals, read without importing)."""
    found = {}
    for node in ast.parse(Path(path).read_text()).body:
        if isinstance(node, ast.Assign) and len(node.targets) == 1 and isinstance(node.targets[0], ast.Name) \
                and node.targets[0].id in ("LANE_TESTS", "RELEASE_EXTRAS"):
            found[node.targets[0].id] = ast.literal_eval(node.value)
    return found["LANE_TESTS"], found["RELEASE_EXTRAS"]

# A quoted repo path under the fixtures directory, or the directory itself.
FIXTURE_PATH = re.compile(r"""['"](scripts/tests/fixtures(?:/[\w.-]+)*)['"]""")


def unshipped_fixtures(extras, tests, root=ROOT):
    root = Path(root)
    shipped = set(extras)
    missing = []
    for rel in tests:
        for path in sorted(set(FIXTURE_PATH.findall((root / rel).read_text()))):
            if (root / path).is_dir():
                # A directory join can't be checked file by file; name each file it reads.
                missing.append(f"{rel} reads the fixtures directory {path}; name each file it reads")
            elif path not in shipped:
                missing.append(f"{rel} reads {path}")
    return missing


class ReleaseFixtureClosureTest(unittest.TestCase):
    def test_every_shipped_python_test_imports_from_only_declared_release_files(self):
        # Import every self-test from the installed tree, including its helpers.
        tests, extras = release_lists()
        with tempfile.TemporaryDirectory() as tmp:
            bundle = Path(tmp).resolve()
            shutil.copytree(ROOT / "scripts/lanes", bundle / "scripts/lanes",
                            ignore=shutil.ignore_patterns("__pycache__", ".mesh-runtime"))
            for name in [*extras, *tests]:
                destination = bundle / name
                destination.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(ROOT / name, destination)
            driver = r"""
import importlib
import json
import sys
from pathlib import Path
bundle = Path(sys.argv[1])
sys.path[:0] = [str(bundle), str(bundle / "scripts/lanes")]
paths = json.loads(sys.argv[2])
for relative in paths:
    importlib.import_module(relative[:-3].replace("/", "."))
print(json.dumps({"imported": len(paths)}))
"""
            result = subprocess.run(
                [sys.executable, "-I", "-B", "-c", driver, str(bundle), json.dumps(tests)],
                cwd=bundle, capture_output=True, text=True, timeout=30)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(json.loads(result.stdout), {"imported": len(tests)})

    def test_every_fixture_a_lane_test_reads_is_shipped(self):
        tests, extras = release_lists()
        self.assertIn("scripts/tests/test_release_fixtures.py", tests)
        self.assertEqual(unshipped_fixtures(extras, tests), [],
                         "add the fixture to RELEASE_EXTRAS in scripts/lanes/lane_runner.py")

    def test_lane_runtime_files_ship_in_the_release(self):
        # JOV-18537: the merge-group release omitted ci-pr-class.mjs, so Cap B
        # fail-closed and the heartbeat fixture still counted against the cap.
        _tests, extras = release_lists()
        self.assertEqual(
            release_closure.unstaged_runtime_files(ROOT, extras),
            [],
            "stage every runtime file the lanes sources load",
        )
        for name in (
            "scripts/lib/ci-pr-class.mjs",
            "scripts/lib/pr-lanes.mjs",
            "scripts/lib/marketing-fast-track.mjs",
        ):
            self.assertIn(name, extras)

    def test_constant_runtime_paths_read_by_shipped_scripts_are_in_the_release(self):
        # Capy #30333: dropping inventory.gen.json / rate-limit-headroom.mjs left
        # credentials_spend reading paths the installed tree did not contain.
        _tests, extras = release_lists()
        self.assertEqual(
            release_closure.unstaged_constant_runtime_files(ROOT, extras),
            [],
            "stage every constant path shipped scripts read at runtime",
        )
        for name in (
            "ops/registry/inventory.gen.json",
            "scripts/rate-limit-headroom.mjs",
            "ops/registry/credentials.json",
            "scripts/credentials-spend-check.mjs",
        ):
            self.assertIn(name, extras)

    def test_the_check_names_a_constant_runtime_file_the_release_left_out(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            lanes = root / "scripts" / "lanes"
            lanes.mkdir(parents=True)
            (lanes / "credentials_spend.py").write_text(
                'HEADROOM_SCRIPT = "scripts/rate-limit-headroom.mjs"\n'
                'SCRIPT = "scripts/credentials-spend-check.mjs"\n'
            )
            check = root / "scripts" / "credentials-spend-check.mjs"
            check.parent.mkdir(parents=True, exist_ok=True)
            check.write_text(
                "export const INVENTORY_PATH = resolve(\n"
                "  REPO_ROOT,\n"
                "  'ops/registry/inventory.gen.json'\n"
                ");\n"
            )
            (root / "scripts" / "rate-limit-headroom.mjs").write_text("export {}\n")
            inventory = root / "ops" / "registry" / "inventory.gen.json"
            inventory.parent.mkdir(parents=True)
            inventory.write_text("{}\n")
            extras = ["scripts/credentials-spend-check.mjs"]
            self.assertEqual(
                release_closure.unstaged_constant_runtime_files(root, extras),
                [
                    "ops/registry/inventory.gen.json",
                    "scripts/rate-limit-headroom.mjs",
                ],
            )
            self.assertEqual(
                release_closure.unstaged_constant_runtime_files(
                    root,
                    [
                        *extras,
                        "ops/registry/inventory.gen.json",
                        "scripts/rate-limit-headroom.mjs",
                    ],
                ),
                [],
            )

    def test_the_check_names_a_runtime_file_the_release_left_out(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            lanes = root / "scripts" / "lanes"
            lanes.mkdir(parents=True)
            (lanes / "ci_pr_class.py").write_text(
                'CLASSIFIER = Path(__file__).resolve().parents[1] / "lib" / "ci-pr-class.mjs"\n'
            )
            lib = root / "scripts" / "lib"
            lib.mkdir(parents=True)
            (lib / "ci-pr-class.mjs").write_text("import './pr-lanes.mjs';\n")
            (lib / "pr-lanes.mjs").write_text("export const LANES = {};\n")
            self.assertEqual(
                release_closure.unstaged_runtime_files(root, []),
                ["scripts/lib/ci-pr-class.mjs", "scripts/lib/pr-lanes.mjs"],
            )
            self.assertEqual(
                release_closure.unstaged_runtime_files(
                    root, ["scripts/lib/ci-pr-class.mjs", "scripts/lib/pr-lanes.mjs"]
                ),
                [],
            )

    def test_a_stale_working_tree_cannot_drop_a_file_that_exists_at_the_revision(self):
        # Capy 6577371899: release_paths must read the release revision. A host
        # checkout that lags origin/main must still stage a new Path load.
        with tempfile.TemporaryDirectory() as tmp:
            repo = Path(tmp).resolve()
            lanes = repo / "scripts" / "lanes"
            lib = repo / "scripts" / "lib"
            lanes.mkdir(parents=True)
            lib.mkdir(parents=True)
            (lanes / "ci_pr_class.py").write_text(
                'CLASSIFIER = Path(__file__).resolve().parents[1] / "lib" / "ci-pr-class.mjs"\n'
            )
            (lib / "ci-pr-class.mjs").write_text("import './pr-lanes.mjs';\n")
            (lib / "pr-lanes.mjs").write_text("export const LANES = {};\n")
            env = {key: value for key, value in os.environ.items() if not key.startswith("GIT_")}
            for command in (
                ["init", "-q", "-b", "main"],
                ["add", "-A"],
                ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "release"],
            ):
                subprocess.run(["git", *command], cwd=repo, check=True, env=env, capture_output=True)
            revision = subprocess.run(
                ["git", "rev-parse", "HEAD"], cwd=repo, check=True, env=env, capture_output=True, text=True
            ).stdout.strip()
            (lanes / "ci_pr_class.py").write_text("# stale checkout dropped the classifier load\n")
            (lib / "ci-pr-class.mjs").unlink()
            (lib / "pr-lanes.mjs").unlink()
            self.assertEqual(release_closure.referenced_runtime_files(repo), set())
            self.assertEqual(
                release_closure.referenced_runtime_files(repo, revision),
                {"scripts/lib/ci-pr-class.mjs", "scripts/lib/pr-lanes.mjs"},
            )
            import lane_runner as lane
            with patch.object(lane, "RELEASE_EXTRAS", []), patch.object(lane, "LANE_TESTS", []):
                self.assertEqual(
                    lane.release_paths(repo, revision),
                    ["scripts/lanes", "scripts/lib/ci-pr-class.mjs", "scripts/lib/pr-lanes.mjs"],
                )

    def test_the_check_names_an_unshipped_fixture_and_a_bare_directory(self):
        fixtures = "scripts/tests/" "fixtures"  # split so this file doesn't match its own check
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            (root / fixtures).mkdir(parents=True)
            (root / fixtures / "a.json").write_text("{}\n")
            (root / "scripts/tests/test_a.py").write_text(
                f'A = ROOT / "{fixtures}/a.json"\nD = ROOT / "{fixtures}"\n')
            self.assertEqual(unshipped_fixtures([], ["scripts/tests/test_a.py"], root=root), [
                f"scripts/tests/test_a.py reads the fixtures directory {fixtures}; name each file it reads",
                f"scripts/tests/test_a.py reads {fixtures}/a.json"])
            self.assertEqual(unshipped_fixtures([f"{fixtures}/a.json"], ["scripts/tests/test_a.py"], root=root),
                             [f"scripts/tests/test_a.py reads the fixtures directory {fixtures}; name each file it reads"])


if __name__ == "__main__":
    unittest.main()
