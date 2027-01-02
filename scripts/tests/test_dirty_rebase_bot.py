#!/usr/bin/env python3
import importlib.util
import json
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
LANES = ROOT / "scripts" / "lanes"
sys.path.insert(0, str(ROOT / "scripts" / "tests"))
sys.path.insert(0, str(LANES))

from test_pr_events import events, pr  # noqa: E402

sys.modules["pr_events"] = events

spec = importlib.util.spec_from_file_location("dirty_rebase_bot", LANES / "dirty_rebase_bot.py")
drb = importlib.util.module_from_spec(spec)
spec.loader.exec_module(drb)  # type: ignore[union-attr]


class DirtyRebaseBotTest(unittest.TestCase):
    head = "b" * 40

    def row(self, *, merge="BEHIND"):
        return {
            **pr(number=9, sha=self.head, merge=merge, labels=[], state="OPEN"),
            "isCrossRepository": False,
            "isInMergeQueue": False,
            "isDraft": False,
        }

    def test_behind_sync_records_attempt_and_wakes(self):
        def fake_gh(args):
            joined = " ".join(args)
            if "update-branch" in joined:
                return SimpleNamespace(returncode=0, stdout="{}", stderr="")
            if "comments" in joined:
                if "-X" in args:
                    return SimpleNamespace(returncode=0, stdout="{}", stderr="")
                return SimpleNamespace(returncode=0, stdout="[]", stderr="")
            return SimpleNamespace(returncode=1, stdout="", stderr="")

        with patch.object(drb, "_run_gh", side_effect=fake_gh), \
             patch.object(events, "wake_green_enroll", return_value=True) as wake:
            out = drb.sweep_dirty_rebase([self.row()], 1_700_000_000.0, None, emitter=lambda e: {"ok": True})
        self.assertIn((9, "dirty-rebase-synced"), out)
        self.assertIn((9, "enroll-wake"), out)
        wake.assert_called_once()

    def test_three_failures_exhaust_and_emit(self):
        prior = [
            {"user": {"login": "github-actions[bot]"}, "body": f"🤖 dirty-rebase-attempt/v1 sha={self.head} outcome=failed:x\n"},
        ] * 3

        def fake_gh(args):
            joined = " ".join(args)
            if "comments" in joined and "-X" not in args:
                return SimpleNamespace(returncode=0, stdout=json.dumps(prior), stderr="")
            return SimpleNamespace(returncode=0, stdout="{}", stderr="")

        captured = []
        with patch.object(drb, "_run_gh", side_effect=fake_gh), \
             patch.object(events, "add_label", return_value=True) as add:
            out = drb.sweep_dirty_rebase(
                [self.row()], 1_700_000_000.0, None, emitter=lambda e: captured.append(e) or {"ok": True}
            )
        add.assert_called()
        self.assertTrue(any(kind == "lane-fix-exhausted" for _, kind in out))
        self.assertTrue(any(kind == "factory-rebase-exhausted" for _, kind in out))
        self.assertTrue(captured)

    def test_dirty_lockfile_only_labels_conflict(self):
        def fake_gh(args):
            if args[-1].endswith("/files?per_page=100"):
                return SimpleNamespace(returncode=0, stdout=json.dumps([{"filename": "pnpm-lock.yaml"}]), stderr="")
            return SimpleNamespace(returncode=0, stdout="[]", stderr="")

        with patch.object(drb, "_run_gh", side_effect=fake_gh), \
             patch.object(events, "add_label", return_value=True) as add:
            out = drb.sweep_dirty_rebase(
                [self.row(merge="DIRTY")], 1_700_000_000.0, None, emitter=lambda e: {"ok": True}
            )
        add.assert_called_with(9, "conflict", mock.ANY)
        self.assertIn((9, "lane-fix-conflict-lockfile-only"), out)


if __name__ == "__main__":
    unittest.main()