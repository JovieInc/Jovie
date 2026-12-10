import contextlib
import io
import json
import subprocess
import unittest
from unittest.mock import patch

from test_pr_events import events, pr


class RelayStaleRollupTest(unittest.TestCase):
    head = "24bd565712f713a54ca9c77b684eca833dc29966"

    def sweep(self, *, second_head=None, second_total=118, second_size=18,
              second_more=False, newest="SUCCESS", held=False, duplicate=False):
        row = pr(number=28691, sha=self.head, merge="UNKNOWN", mergeable="MERGEABLE",
                 labels=["lane-fix-red"], state="OPEN")
        reads = []

        def read(args, **kwargs):
            if args[:3] == ["gh", "pr", "list"]:
                return subprocess.CompletedProcess(args, 0, json.dumps([row]), "")
            second = any("after=MTAw" in arg for arg in args)
            reads.append(second)
            offset, count = (100, second_size) if second else (0, 100)
            nodes = [{"id": str(i), "name": f"Check {i}", "conclusion": "SKIPPED" if i < 18 or i == 100 else "SUCCESS",
                      "startedAt": "2026-12-10T05:21:18Z"} for i in range(offset, offset + count)]
            if second and nodes:
                nodes[-1].update(name="Check 0", conclusion=newest, startedAt="2026-12-10T05:24:18Z")
                if duplicate:
                    nodes[-1]["id"] = "0"
            response = {"data": {"repository": {"pullRequest": {"commits": {"nodes": [{"commit": {
                "oid": (second_head or self.head) if second else self.head,
                "statusCheckRollup": {"contexts": {"totalCount": second_total if second else 118,
                    "nodes": nodes, "pageInfo": {"hasNextPage": second_more if second else True,
                    "endCursor": "MTAw" if not second or second_more else None}}}}}]}}}}}
            return subprocess.CompletedProcess(args, 0, json.dumps(response), "")

        output = io.StringIO()
        with contextlib.redirect_stdout(output), \
             patch.object(events, "label_episode", return_value=("jovie-bot[bot]", "2026-12-10T03:58:03Z")), \
             patch.object(events, "head_first_seen", return_value="2026-12-10T05:21:18Z"), \
             patch.object(events, "eject_held", return_value=held), \
             patch.object(events, "_hold_receipt_logins", return_value=set()), \
             patch.object(events.stale_enroll_labels, "_delete_label", return_value=True) as delete, \
             patch.object(events, "wake_green_enroll", return_value=True) as wake:
            result = events.label_backlog(read, set(), kinds=("conflict",), settle_s=0)
        return result, reads, output.getvalue(), delete, wake

    def test_28691_118_context_unknown_roster_clears_and_wakes(self):
        result, reads, output, delete, wake = self.sweep()
        self.assertEqual(result, [(28691, "cleared-red"), (28691, "enroll-wake")])
        self.assertEqual(reads, [False, True])
        delete.assert_called_once_with(28691, "lane-fix-red")
        wake.assert_called_once()
        self.assertIn("reason=cleared", output)

    def test_incomplete_or_red_evidence_or_exact_head_hold_never_clears(self):
        cases = [
            ({"second_head": "f" * 40}, "rollup-head-changed"),
            ({"second_total": 119}, "rollup-total-changed"),
            ({"second_size": 17}, "rollup-incomplete"),
            ({"second_size": 1, "second_more": True}, "rollup-cursor-invalid"),
            ({"duplicate": True}, "rollup-duplicate-context"),
            ({"newest": "FAILURE"}, "rollup-not-green"),
            ({"held": True}, "exact-head-held"),
        ]
        for args, refusal in cases:
            with self.subTest(refusal=refusal):
                result, _, output, delete, wake = self.sweep(**args)
                self.assertEqual(result, [])
                self.assertIn(f"reason={refusal}", output)
                delete.assert_not_called()
                wake.assert_not_called()
