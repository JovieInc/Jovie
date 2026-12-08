"""Merge history and current ownership in lane reconciliation."""

from scripts.tests import test_linear_sync as fixtures
from scripts.tests.test_linear_sync import ls, ownership


class MergedEvidenceTest(fixtures.Base):
    NOW = fixtures.StartedOwnershipTest.NOW
    git, started, reconcile = fixtures.StartedOwnershipTest.git, fixtures.StartedOwnershipTest.started, fixtures.StartedOwnershipTest.reconcile

    def search(self, table, calls):
        def run(ident):
            calls.append(ident)
            return table.get(ident, [])
        return run

    def comments(self):
        return [e["body"] for e in ls._read(ls._outbox_path(self.state), ls.OUTBOX).get("entries", [])
                if e["op"] == "comment"]

    def test_incidental_refs_and_implementing_merges_remain_history(self):
        self.started(7195, "Merging")
        self.started(8065, "Validating")
        lease = ownership.acquire_run_lease(self.state, "id-8065", "JOV-8065", "codex")
        calls = []
        pr = {"repository": "JovieInc/Jovie", "number": 21076,
              "title": "fix(release): bound Sentry reads and refuse incomplete evidence",
              "body": "<!-- linear-issue-identifier:JOV-8065 -->\nRefs JOV-7195."}
        search = self.search({"JOV-7195": [pr], "JOV-8065": [pr]}, calls)
        try:
            report = self.reconcile(search=search)
            self.assertEqual(report["owners"], {"run": 1})
            self.assertEqual(report["ownerless"], 1)
        finally:
            lease.close()
        self.reconcile(search=search, at=60)
        self.started(7195, "Merging", days_idle=0)
        self.started(8065, "Validating", days_idle=0)
        for at in (ownership.GRACE_S + 60, ownership.GRACE_S + 61):
            report = self.reconcile(search=search, at=at)
            self.assertEqual(report["unresolved"], {"post-merge-custody-unknown": 2})
            self.assertEqual(report["oldestOwnerlessS"], at)
            self.assertEqual(len(report["sample"]), 2)
            for sample in report["sample"]:
                self.assertEqual(sample["mergeAssociations"], ["JovieInc/Jovie#21076"])
            self.assertEqual(report["moved"], [])
        self.assertEqual(calls, ["JOV-7195", "JOV-8065"])
        self.assertEqual(self.comments(), [])

    def test_unreadable_pr_inventory_and_history_still_report_unknown_custody(self):
        self.started(7195, "Validating", days_idle=0)

        def unreadable(_):
            raise OSError("unreadable search")

        self.reconcile(open_prs=None, search=unreadable)
        report = self.reconcile(open_prs=None, search=unreadable, at=ownership.GRACE_S)
        self.assertFalse(report["openPrsKnown"])
        self.assertEqual(report["sample"], [
            {"issue": "JOV-7195", "state": "Validating", "reason": "post-merge-custody-unknown",
             "mergeAssociations": None},
        ])
        self.assertEqual(report["moved"], [])
        self.assertEqual(self.comments(), [])

    def test_an_incidental_mention_is_not_evidence_and_searches_are_budgeted(self):
        for n in range(30, 38):
            self.started(n, "Validating")
        calls = []
        table = {f"JOV-{n}": [{"repository": "JovieInc/Jovie", "number": n, "title": "chore: unrelated",
                                "body": f"context JOV-{n} (not a reference line)"}] for n in range(30, 38)}
        report = self.reconcile(search=self.search(table, calls))
        self.assertEqual(len(calls), ownership.SEARCHES_PER_TICK)
        self.assertEqual(report["ownerless"], 8)
        self.reconcile(search=self.search(table, calls), at=60)
        self.assertEqual(len(calls), 8, "a miss is cached for a day; the rest finish next tick")
        unreadable = self.reconcile(search=lambda ident: None, at=ownership.GRACE_S + 1)
        self.assertEqual(unreadable["unresolved"], {"post-merge-custody-unknown": 8})

    def test_a_refs_line_listing_several_issues_claims_each_of_them(self):
        body = "Summary.\n\nRefs JOV-7703; JOV-6022; JOV-7514; JOV-7198.\n"  # Jovie#21232
        for ident in ("JOV-7703", "JOV-6022", "JOV-7198"):
            self.assertTrue(ownership.pr_names_issue({"title": "docs(fleet): x", "body": body}, ident))
        partial = "This is a bounded first repair under JOV-8333; the rest stays open."  # summer-config#211
        self.assertFalse(ownership.pr_names_issue({"title": "fix(summer): y", "body": partial}, "JOV-8333"))
