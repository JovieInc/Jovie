"""Deny-path: lane bindings maintenance must not enqueue agent PRs without Capy on head."""
from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO_ROOT / "scripts/lanes"))
import bindings as lane_bindings  # noqa: E402


class BindingsCrossFamilyEnqueueTest(unittest.TestCase):
    def test_branch_green_agent_without_capy_never_calls_enqueue_mutation(self):
        host_state = REPO_ROOT / "scripts/tests/fixtures/bindings-cross-family-state"
        host_state.mkdir(parents=True, exist_ok=True)
        binding = lane_bindings.Binding(
            "JOV",
            REPO_ROOT,
            "JovieInc/Jovie",
            (),
            "lane-gate",
        )
        pr = {
            "id": "PR_agent",
            "number": 30333,
            "headRefName": "cursor/capy-enqueue-hold-fc74",
            "headRefOid": "a" * 40,
            "body": "Builder-family: cursor\nBuilder-session: bc-48672e13-51b3-520a-b9cb-a0697171fc74\n",
            "author": "cursor[bot]",
            "gate": "green",
            "mergeStateStatus": "CLEAN",
            "queue": None,
            "labels": [],
            "removals": [],
            "isDraft": False,
        }

        class Host:
            state = host_state

        class Lane:
            def read_json(self, path):
                return {}

            def update_json(self, path, change):
                change({})

            def sh(self, args, **kwargs):
                raise AssertionError(f"unexpected gh call: {args}")

        with patch.object(
            lane_bindings.bindings_enqueue_gate,
            "cross_family_allows_enqueue",
            return_value=False,
        ):
            result = lane_bindings.maintain(Lane(), Host(), binding, [pr], now=time.time())

        self.assertEqual(result, {"enqueue-failed": 1})


class LaneBindingsGateIntegrationTest(unittest.TestCase):
    def test_online_gate_reads_original_head_inline_models(self):
        gate = REPO_ROOT / "scripts/lib/lane-bindings-cross-family-enqueue.mjs"
        head = "a" * 40
        payload = {
            "repo": "JovieInc/Jovie",
            "number": 1,
            "headRefName": "cursor/capy-enqueue-hold-fc74",
            "headRefOid": head,
            "body": "Builder-family: cursor\nBuilder-session: JOVI-42",
            "authorLogin": "cursor[bot]",
        }
        for conflict in (False, True):
            with self.subTest(conflict=conflict), tempfile.TemporaryDirectory() as temp:
                fake_gh = Path(temp) / "gh"
                fake_gh.write_text(
                    f"#!{sys.executable}\n"
                    "import json, sys\n"
                    "argv = sys.argv[1:]\n"
                    "assert argv[0] == 'api'\n"
                    "endpoint = next(arg for arg in argv[1:] if not arg.startswith('-'))\n"
                    f"head = {head!r}\n"
                    "user = {'login': 'capy-ai[bot]'}\n"
                    "if endpoint == 'graphql':\n"
                    "    rows = {'data': {'repository': {'pullRequest': {'reviewThreads': {'nodes': []}}}}}\n"
                    "elif endpoint.endswith('/reviews'):\n"
                    "    rows = [[{'user': user, 'state': 'COMMENTED', 'commit_id': head,\n"
                    "              'body': 'Capy found no issues.\\nReviewer-model: anthropic/claude-opus-5-6'}]]\n"
                    "elif '/issues/' in endpoint:\n"
                    "    rows = [[]]\n"
                    "else:\n"
                    "    assert endpoint.endswith('/pulls/1/comments?per_page=100&page=1'), endpoint\n"
                    f"    rows = [{{'user': user, 'original_commit_id': head, 'body': 'Reviewer-model: cursor/composer'}}] if {conflict!r} else []\n"
                    "if '--include' in argv: print('HTTP/2.0 200 OK\\n')\n"
                    "print(json.dumps(rows))\n",
                    encoding="utf8",
                )
                fake_gh.chmod(0o700)
                completed = subprocess.run(
                    ["node", str(gate)],
                    input=json.dumps(payload),
                    cwd=str(REPO_ROOT),
                    capture_output=True,
                    text=True,
                    check=False,
                    env={"HOME": temp, "PATH": f"{temp}{os.pathsep}{os.environ['PATH']}"},
                )
                self.assertEqual(completed.returncode, int(conflict), completed.stderr)
                admission = json.loads(completed.stdout)
                self.assertEqual(admission["allowed"], not conflict)
                self.assertEqual(
                    admission["reason"],
                    "same-family" if conflict else "cross-family-capy-native-review",
                )

    def test_gate_script_denies_agent_pr_without_exact_head_capy_review(self):
        gate = REPO_ROOT / "scripts/lib/lane-bindings-cross-family-enqueue.mjs"
        payload = {
            "headRefName": "cursor/capy-enqueue-hold-fc74",
            "headRefOid": "a" * 40,
            "body": "Builder-family: cursor\nBuilder-session: bc-48672e13-51b3-520a-b9cb-a0697171fc74\n",
            "authorLogin": "cursor[bot]",
            "comments": [],
            "reviews": [],
            "reviewThreadNodes": [],
        }
        import subprocess

        completed = subprocess.run(
            ["node", str(gate)],
            input=json.dumps(payload),
            cwd=str(REPO_ROOT),
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertNotEqual(completed.returncode, 0)
        admission = json.loads(completed.stdout)
        self.assertFalse(admission["allowed"])
        self.assertIn(
            admission["reason"],
            ("no-valid-cross-family-review", "cross-family-review-in-flight"),
        )

    def test_gate_script_skips_github_reads_for_non_agent_pr(self):
        gate = REPO_ROOT / "scripts/lib/lane-bindings-cross-family-enqueue.mjs"
        import subprocess

        completed = subprocess.run(
            ["node", str(gate)],
            input=json.dumps(
                {
                    "repo": "JovieInc/Jovie",
                    "number": 1,
                    "headRefName": "fix/thing-1",
                    "headRefOid": "a" * 40,
                    "body": "",
                    "authorLogin": "itstimwhite",
                }
            ),
            cwd=str(REPO_ROOT),
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(completed.returncode, 0)
        admission = json.loads(completed.stdout)
        self.assertTrue(admission["allowed"])
        self.assertEqual(admission["reason"], "non-agent-pr")


if __name__ == "__main__":
    unittest.main()
