"""lane-fix-escalating is consumed: orphans return to repair, stale escalations move up the ladder."""
import json
import sys
import tempfile
import unittest
import unittest.mock
from datetime import datetime, timezone
from pathlib import Path
from subprocess import CompletedProcess

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lanes"))
import escalation_reconcile as er  # noqa: E402

NOW = 1_800_000_000.0
HEAD = "454a8f99ea65ae18e48798e1af2b8bd5394de423"
OLD_HEAD = "0" * 40
PROVIDERS = {"codex": {"enabled": True, "slots": 3}, "grok": {"enabled": True, "slots": 1},
             "claude": {"enabled": True, "slots": 0}, "hyperagent": {"enabled": True, "repairs": False}}
slots = lambda lane, default: PROVIDERS[lane].get("slots", default)  # noqa: E731


def iso(at):
    return datetime.fromtimestamp(at, timezone.utc).isoformat()


def pr(n, head=HEAD, title="feat: x", updated="2026-10-26T00:00:00Z", commit_at=None):
    commits = [{"oid": head, "committedDate": iso(commit_at)}] if commit_at is not None else []
    return {"number": n, "headRefOid": head, "title": title, "updatedAt": updated, "files": [], "commits": commits}


class DispositionTest(unittest.TestCase):
    def test_label_with_no_escalation_state_for_this_head_is_an_orphan(self):
        self.assertEqual(er.disposition(pr(1), {"count": 1}, PROVIDERS, NOW, slots), "orphan")
        old_head = {"escalations": [{"head": "h0", "at": NOW - 10, "kind": "model", "lane": "grok"}]}
        self.assertEqual(er.disposition(pr(1), old_head, PROVIDERS, NOW, slots), "orphan")

    def test_pending_escalation_is_stale_after_six_hours_or_on_a_lane_that_cannot_run_it(self):
        fresh = {"pendingEscalation": {"lane": "grok", "at": NOW - 600, "head": HEAD}}
        old = {"pendingEscalation": {"lane": "grok", "at": NOW - er.STALE_S - 1, "head": HEAD}}
        no_seats = {"pendingEscalation": {"lane": "claude", "at": NOW - 60, "head": HEAD}}
        no_repairs = {"pendingEscalation": {"lane": "hyperagent", "at": NOW - 60, "head": HEAD}}
        self.assertEqual(er.disposition(pr(1), fresh, PROVIDERS, NOW, slots), "live")
        for record in (old, no_seats, no_repairs):
            self.assertEqual(er.disposition(pr(1), record, PROVIDERS, NOW, slots), "stale")

    def test_idle_after_a_rung_and_surfaced_is_left_alone(self):
        idle = {"escalations": [{"head": HEAD, "at": NOW - er.STALE_S - 5, "kind": "model", "lane": "grok"}]}
        recent = {"escalations": [{"head": HEAD, "at": NOW - 60, "kind": "model", "lane": "grok"}]}
        self.assertEqual(er.disposition(pr(1), idle, PROVIDERS, NOW, slots), "idle")
        self.assertEqual(er.disposition(pr(1), recent, PROVIDERS, NOW, slots), "live")
        self.assertEqual(er.disposition(pr(1), {"escalated": True}, PROVIDERS, NOW, slots), "surfaced")

    def test_expired_pending_becomes_a_failed_rung_for_that_lane(self):
        record = {"count": 2, "pendingEscalation": {"lane": "grok", "cls": "needs-rebase", "at": 1, "head": "h1"}}
        out = er.expire_pending(record, NOW)
        self.assertNotIn("pendingEscalation", out)
        self.assertEqual(out["escalations"][-1], {"rung": "stale-escalation", "lane": "grok", "cls": "needs-rebase",
                                                   "at": NOW, "head": "h1", "kind": "model", "topRung": False,
                                                   "ok": False})
        self.assertEqual(out["count"], 2)

    def test_product_work_is_reconciled_first(self):
        rows = [pr(1, title="chore(ci): x"), pr(2, title="feat(home): chat-first Home"), pr(3, title="fix(lanes): y"),
                pr(4, title="feat(api): z")]
        self.assertEqual([r["number"] for r in sorted(rows, key=er.product_rank)], [2, 4, 1, 3])


class ReconcileTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.state = Path(self.tmp.name)
        self.attempts = {
            "1": {"count": 1},
            "2": {"pendingEscalation": {"lane": "grok", "cls": "fixable-by-model", "at": NOW - er.STALE_S - 1, "head": HEAD}},
            "3": {"pendingEscalation": {"lane": "grok", "at": NOW - 60, "head": HEAD}},
            "4": {"escalated": True},
        }
        (self.state / "fix-attempts.json").write_text(json.dumps(self.attempts))

    def tearDown(self):
        self.tmp.cleanup()

    def test_orphans_lose_the_label_stale_pending_expires_and_live_work_is_untouched(self):
        removed = []

        def update(change):
            data = json.loads((self.state / "fix-attempts.json").read_text())
            change(data)
            (self.state / "fix-attempts.json").write_text(json.dumps(data))
        receipt = er.reconcile(self.state, [pr(1), pr(2), pr(3), pr(4)], PROVIDERS, update_attempts=update,
                               remove_label=lambda row: removed.append(row["number"]) or True, now=NOW, slots=slots)
        self.assertEqual(removed, [1])
        self.assertEqual((receipt["orphan"], receipt["stale"], receipt["live"], receipt["surfaced"]), ([1], [2], 0, 1))
        self.assertEqual(receipt["skipped"], [3])
        data = json.loads((self.state / "fix-attempts.json").read_text())
        self.assertNotIn("pendingEscalation", data["2"])
        self.assertEqual(data["2"]["escalations"][-1]["rung"], "stale-escalation")
        self.assertIn("pendingEscalation", data["3"])
        rows = [json.loads(l) for l in (self.state / "runs/escalation-reconcile.jsonl").read_text().splitlines()]
        self.assertEqual(sorted(r["disposition"] for r in rows), ["orphan", "stale"])
        er.stamp(self.state, receipt)
        next_cycle = NOW + er.RECONCILE_S
        self.assertTrue(er.due(self.state, next_cycle))
        next_receipt = er.reconcile(self.state, [pr(2)], PROVIDERS, update_attempts=self.fail,
                                    remove_label=self.fail, now=next_cycle, slots=slots)
        self.assertEqual((next_receipt["stale"], next_receipt["idle"], next_receipt["errors"]), ([], [], []))
        self.assertEqual(next_receipt["skipped"], [2])

    def test_owned_held_or_recent_fallback_prs_are_skipped(self):
        removed = []
        fresh = pr(1, updated=iso(NOW - 60))
        held = {**pr(1), "labels": [{"name": "hold"}]}
        with unittest.mock.patch.dict("os.environ", {"LANES_ESCALATION_SKIP": "1, 99"}):
            receipt = er.reconcile(self.state, [pr(1)], PROVIDERS, update_attempts=lambda c: None,
                                   remove_label=lambda row: removed.append(row["number"]) or True, now=NOW, slots=slots)
        self.assertEqual((removed, receipt["skipped"]), ([], [1]))
        for row in (fresh, held):
            receipt = er.reconcile(self.state, [row], PROVIDERS, update_attempts=lambda c: None,
                                   remove_label=lambda row: removed.append(row["number"]) or True, now=NOW, slots=slots)
            self.assertEqual((removed, receipt["skipped"]), ([], [1]))

    def test_failed_label_removal_is_retried_not_journaled(self):
        receipt = er.reconcile(self.state, [pr(1)], PROVIDERS, update_attempts=lambda c: None,
                               remove_label=lambda row: False, now=NOW, slots=slots)
        self.assertEqual(receipt["orphan"], [])
        self.assertEqual(receipt["errors"], ["1:label"])

    def test_cadence(self):
        self.assertTrue(er.due(self.state, NOW))
        er.stamp(self.state, {"at": NOW})
        self.assertFalse(er.due(self.state, NOW + 60))
        self.assertTrue(er.due(self.state, NOW + er.RECONCILE_S))

    def test_replaced_pending_is_not_expired_or_journaled(self):
        current = {"2": {"pendingEscalation": {"head": OLD_HEAD, "lane": "grok", "at": NOW - 10}}}
        expected = json.loads(json.dumps(current))
        receipt = er.reconcile(self.state, [pr(2)], PROVIDERS, update_attempts=lambda change: change(current),
                               remove_label=self.fail, now=NOW, slots=slots)
        self.assertEqual(current, expected)
        self.assertEqual((receipt["stale"], receipt["errors"]), ([], ["2:attempt-changed"]))
        self.assertFalse((self.state / "runs/escalation-reconcile.jsonl").exists())


class CurrentHeadProgressTest(unittest.TestCase):
    def test_unverified_changed_queued_or_newly_held_head_never_loses_a_label(self):
        row = {**pr(1), "labels": [er.LABEL, "lane-fix-red"]}
        live = {"number": 1, "state": "OPEN", "headRefOid": HEAD, "isCrossRepository": False,
                "isInMergeQueue": False, "labels": {"nodes": [{"name": name} for name in row["labels"]],
                                                    "pageInfo": {"hasNextPage": False}}}
        for change in ({"isInMergeQueue": True}, {"headRefOid": OLD_HEAD}, {"state": "CLOSED"},
                       {"labels": {**live["labels"], "nodes": [{"name": "hold"}]}}, {"labels": None}, {}):
            payload = json.dumps({"data": {"repository": {"pullRequest": {**live, **change}}}})
            gh = unittest.mock.Mock(return_value=CompletedProcess([], 0, payload))
            self.assertEqual(er.remove_label_via(gh)(row), not change)
            self.assertEqual(gh.call_count, 1 if change else 2)
            if not change:
                self.assertEqual(gh.call_args.args[0][-1], "repos/JovieInc/Jovie/issues/1/labels/lane-fix-escalating")

    def test_only_proven_external_replacement_can_leave_a_surfaced_generation(self):
        row = {**pr(1), "labels": ["lane-fix-red", "lane-fix-exhausted"]}
        old = {"sha": OLD_HEAD, "count": 3, "escalated": True}
        for record in ({}, {"escalated": True}, {**old, "sha": HEAD}, {**old, "pushed": True},
                       {**old, "pushedHead": HEAD}, {**old, "at": NOW - 10}, {**old, "count": 0}):
            with self.subTest(record=record):
                self.assertEqual(self.run_reconcile(row, record)[1:], ([], []))
        receipt, removed, journal = self.run_reconcile(row, old)
        self.assertEqual((receipt["orphan"], removed, journal[0]["head"]), ([1], [1], HEAD))

    def test_never_release_a_park_fork_or_protected_head(self):
        for override in ({"isDraft": True, "body": "<!-- jovie-auto-ready: park -->"},
                         {"labels": ["Do-Not-Ready"]}, {"labels": ["queue-poison"]},
                         {"isCrossRepository": True}, {"isInMergeQueue": True}):
            with self.subTest(override=override):
                self.assertEqual(self.run_reconcile({**pr(1), **override})[1:], ([], []))

    def test_exhausted_handoff_names_the_exact_head_instead_of_promising_a_default(self):
        import remediation
        body = remediation.surface_body(pr(1), {"cls": "fixable-by-model"}, "ladder-exhausted")
        self.assertIn(f"`{HEAD}`", body)
        self.assertIn("draft", body)
        self.assertNotIn("a default ships", body)

    def run_reconcile(self, row, record=None):
        with tempfile.TemporaryDirectory() as tmp:
            state = Path(tmp)
            (state / "fix-attempts.json").write_text(json.dumps({"1": record or {}}))
            removed = []
            receipt = er.reconcile(state, [row], PROVIDERS, update_attempts=self.fail,
                                   remove_label=lambda item: removed.append(item["number"]) or True, now=NOW, slots=slots)
            journal = state / "runs/escalation-reconcile.jsonl"
            return receipt, removed, [json.loads(line) for line in journal.read_text().splitlines()] if journal.exists() else []

    def test_bot_touch_and_unrelated_commit_do_not_hide_an_aged_head(self):
        age = er.STALE_S + 300
        row = pr(1, updated=iso(NOW - 60), commit_at=NOW - age)
        row["commits"].append({"oid": OLD_HEAD, "committedDate": iso(NOW - 30)})
        receipt, removed, journal = self.run_reconcile(row)
        self.assertEqual((receipt["orphan"], removed), ([1], [1]))
        self.assertEqual(len(journal), 1)
        self.assertEqual({k: journal[0][k] for k in ("head", "updatedAt", "progressAgeS", "progressSource", "disposition")},
                         {"head": HEAD, "updatedAt": row["updatedAt"], "progressAgeS": age,
                          "progressSource": "head-commit", "disposition": "orphan"})

    def test_wrong_head_pending_and_rung_cannot_keep_the_label_alive(self):
        recent = {"head": OLD_HEAD, "at": NOW - 60, "lane": "grok"}
        row = pr(1, updated=iso(NOW - 60), commit_at=NOW - er.STALE_S - 1)
        receipt, removed, _ = self.run_reconcile(row, {"pendingEscalation": recent, "escalations": [recent]})
        self.assertEqual((receipt["orphan"], removed), ([1], [1]))

    def test_real_push_pending_or_rung_keep_the_head_live_even_if_updated_at_is_old(self):
        recent = {"head": HEAD, "at": NOW - 60, "lane": "grok"}
        old_head_commit = pr(1, commit_at=NOW - er.STALE_S - 1)
        for row, record in ((pr(1, commit_at=NOW - 60), {}), (old_head_commit, {"pendingEscalation": recent}),
                            (old_head_commit, {"escalations": [recent]})):
            with self.subTest(record=record):
                receipt, removed, journal = self.run_reconcile(row, record)
                self.assertEqual((receipt["skipped"], removed, journal), ([1], [], []))

    def test_rung_wins_over_fallback_when_commit_data_is_unavailable(self):
        age = er.STALE_S + 300
        row = pr(1, updated=iso(NOW - 60))
        record = {"escalations": [{"head": HEAD, "at": NOW - age, "lane": "grok"}]}
        receipt, removed, journal = self.run_reconcile(row, record)
        self.assertEqual((receipt["idle"], removed), ([1], [1]))
        self.assertEqual((journal[0]["progressSource"], journal[0]["progressAgeS"]), ("rung", age))

    def test_fallback_is_identified_when_valid_head_has_no_progress_timestamp(self):
        age = er.STALE_S + 10
        row = pr(1, updated=iso(NOW - age))
        row["commits"] = [{"oid": HEAD, "committedDate": None}]
        receipt, removed, journal = self.run_reconcile(row)
        self.assertEqual((receipt["orphan"], removed), ([1], [1]))
        self.assertEqual((journal[0].get("progressSource"), journal[0].get("progressAgeS")), ("updatedAt", age))

    def test_missing_identity_or_unusable_evidence_fails_closed_not_fallback(self):
        for override, reason in (
            ({"headRefOid": None}, "head-unverified"),
            ({"commits": None}, "commits-unreadable"),
            ({"commits": [{"oid": OLD_HEAD, "committedDate": iso(NOW - 60)}]}, "head-commit-mismatch"),
            ({"updatedAt": None}, "progress-unavailable"),
        ):
            with self.subTest(reason=reason):
                receipt, removed, journal = self.run_reconcile({**pr(1), **override})
                self.assertEqual((receipt["errors"], removed, journal), ([f"1:{reason}"], [], []))

    def test_fetch_preserves_bounded_read_and_distinguishes_failure_from_empty(self):
        gh = unittest.mock.Mock(return_value=CompletedProcess([], 0, "[]"))
        self.assertEqual(er.fetch_labeled(gh), [])
        args, kwargs = gh.call_args
        self.assertIn("commits", args[0][args[0].index("--json") + 1].split(","))
        self.assertEqual(kwargs["priority"], "repair")
        for code, stdout in ((75, "[]"), (0, ""), (0, "{}"), (0, "[null]")):
            with self.subTest(code=code, stdout=stdout):
                gh.return_value = CompletedProcess([], code, stdout)
                self.assertIsNone(er.fetch_labeled(gh))


if __name__ == "__main__":
    unittest.main()
