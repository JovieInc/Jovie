"""Exercise the production repair with an actual Git remote and design CLI."""
import io
import json
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from scripts.tests.test_fix_red_failure_routing import lane

import fix_red_design_ratchet as ratchet


class DesignRatchetRepairTest(unittest.TestCase):
    repo = Path(__file__).resolve().parents[2]
    color_file = "apps/web/components/example.tsx"
    decision = '<!-- customer-changelog/v1 {"releaseWorthy":false} -->'

    def setUp(self):
        tmp = Path(self.enterContext(tempfile.TemporaryDirectory()))
        remote = tmp / "remote.git"
        subprocess.run(["git", "init", "-q", "--bare", str(remote)], check=True)
        self.checkout = tmp / "checkout"
        self.checkout.mkdir()
        self.git("init", "-q", "-b", "main")
        self.git("config", "user.email", "fixture@example.test")
        self.git("config", "user.name", "Fixture")
        self.git("remote", "add", "origin", str(remote))
        for path in ratchet.DESIGN_RATCHET_TOOLS:
            dest = self.checkout / path
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(self.repo / path, dest)
        fixture = self.checkout / "apps/web/tests/unit/design-system"
        fixture.mkdir(parents=True)
        (fixture / "source-identity.baseline.json").write_text(
            '{"schema":"jovie.design-system-source-identity/v1","identities":[]}')
        (fixture / "source-identity.allowlist.json").write_text('{"identities":[]}')
        self.color = self.checkout / self.color_file
        self.color.parent.mkdir(parents=True)
        self.color.write_text("export const style = 'text-red-500';\n")
        self.commit("fork")
        self.git("branch", "feature")
        self.color.write_text("export const style = 'text-primary';\n")
        self.commit("remove target color debt")
        self.target = self.git("rev-parse", "HEAD")
        self.git("push", "-q", "origin", "main")
        self.git("switch", "-q", "feature")
        (self.checkout / "example.test.ts").write_text("// Feature adds tests only.\n")
        self.commit("add tests")

        self.ledger = {}
        self.log = io.StringIO()
        self.stages = []
        self.body = "## Summary\n\nTests.\n\n" + self.decision
        self.gh = self.enterContext(patch.object(lane, "gh_call"))
        self.install = self.enterContext(patch.object(lane, "install_dependencies"))
        self.publish = self.enterContext(patch.object(lane, "_publish_pr_body", return_value=True))
        self.enterContext(patch.object(lane, "CANONICAL_GATE", ["git", "diff", "--check"]))

    def git(self, *args):
        result = subprocess.run(["git", *args], cwd=self.checkout, capture_output=True, text=True, check=True)
        return result.stdout.strip()

    def commit(self, message):
        self.git("add", ".")
        self.git("commit", "-qm", message)

    def boundary(self, stage):
        self.stages.append(stage)
        return {"body": self.body}

    def repair(self, *, branch="main", boundary=None):
        source = self.git("rev-parse", "HEAD")
        self.git("push", "-q", "origin", "feature")
        self.gh.return_value = subprocess.CompletedProcess([], 0, json.dumps(
            [source, lane.REPO_SLUG, branch]), "")
        pr = {"number": 1, "headRefName": "feature", "headRefOid": source, "statusCheckRollup": [{
            "name": "Source Validation", "conclusion": "FAILURE",
            "detailsUrl": f"https://github.com/{lane.REPO_SLUG}/actions/runs/10/job/20",
        }]}
        return ratchet.repair(lane, None, pr, self.checkout, self.log, self.ledger,
                              boundary or self.boundary, lambda: self.stages.append("charge"))

    def test_inherited_color_fails_real_cli_then_merges_and_passes(self):
        source = self.git("rev-parse", "HEAD")
        self.assertTrue(self.repair())
        proof = self.ledger["designRatchet"]
        self.assertEqual(proof["status"], "merged-and-pushed")
        self.assertEqual((proof["beforeExit"], proof["afterExit"], proof["preflightExit"]), (1, 0, 0))
        self.assertIn("new design identity: " + self.color_file, proof["beforeStderr"])
        self.assertEqual(self.git("log", "-1", "--format=%P").split(), [source, self.target])
        self.assertEqual(self.git("rev-parse", "origin/feature"), self.git("rev-parse", "HEAD"))
        self.assertEqual(self.stages, ["charge", "before-design-ratchet-merge", "before-install",
                                       "before-design-ratchet-evidence", "before-design-ratchet-push"])
        body = self.publish.call_args.args[-1]
        self.assertIn("## Premise check", body)
        self.assertIn("## Red-before-green", body)
        self.assertEqual(body.count(self.decision), 1)

    def test_new_color_debt_is_not_merged(self):
        self.color.write_text(self.color.read_text() + "export const fill = '#123456';\n")
        self.commit("new color debt")
        self.assertFalse(self.repair())
        proof = self.ledger["designRatchet"]
        self.assertEqual(proof["status"], "source-adds-design-debt")
        self.assertEqual(proof["beforeExit"], 1)
        self.assertFalse(self.stages)
        self.install.assert_not_called()

    def test_missing_target_fails_closed(self):
        with self.assertRaisesRegex(lane.RecoveryHandoff, "refresh origin/deleted"):
            self.repair(branch="deleted")
        self.assertIn("couldn't find remote ref", self.ledger["designRatchet"]["fetchStderr"])
        self.install.assert_not_called()

    def test_conflict_keeps_source_commit_and_reports_paths(self):
        self.color.write_text("export const style = 'text-red-500' + ' font-bold';\n")
        self.commit("edit the same line without new debt")
        source = self.git("rev-parse", "HEAD")
        with self.assertRaisesRegex(lane.RecoveryHandoff, "resolve the merge"):
            self.repair()
        self.assertIn(self.color_file, self.ledger["designRatchet"]["mergeOutput"])
        self.assertEqual(self.git("status", "--porcelain"), "")
        self.assertEqual(self.git("rev-parse", "HEAD"), source)
        self.install.assert_not_called()

    def assert_ownership_loss_preserves_merge(self, stage, live, reason):
        source = self.git("rev-parse", "HEAD")

        def boundary(current):
            if current == stage:
                with patch.object(lane, "reconcile_fix_target", return_value=live):
                    lane.require_fix_target({"headRefOid": source}, current, repair=True)
            return self.boundary(current)

        with self.assertRaisesRegex(lane.RepairStopped, reason):
            self.repair(boundary=boundary)
        self.assertEqual(self.git("rev-parse", "origin/feature"), source)
        self.assertEqual(self.git("rev-parse", "HEAD^2"), self.target)

    def test_closure_before_install_preserves_merge(self):
        self.assert_ownership_loss_preserves_merge("before-install", {"state": "CLOSED"}, "target-pr-closed")
        self.install.assert_not_called()

    def test_queue_entry_before_push_preserves_merge(self):
        self.assert_ownership_loss_preserves_merge(
            "before-design-ratchet-push", {"state": "OPEN", "isInMergeQueue": True}, "target-pr-queued")

    def test_target_advancing_during_preflight_prevents_push(self):
        source = self.git("rev-parse", "HEAD")

        def advance_target(stage):
            if stage == "before-design-ratchet-evidence":
                self.git("push", "-q", "origin", "HEAD:main")
            return self.boundary(stage)

        with self.assertRaisesRegex(lane.RecoveryHandoff, "target moved or is unavailable"):
            self.repair(boundary=advance_target)
        self.assertEqual(self.git("rev-parse", "origin/feature"), source)
        self.assertEqual(self.git("rev-parse", "HEAD^2"), self.target)
