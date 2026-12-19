import json
import sys
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lanes"))
import open_pr_cap_metric as M  # noqa: E402
import shipping_scale_gate as G  # noqa: E402
import throughput_sentinel as S  # noqa: E402

NOW = 1_800_000_000.0


def iso(ago: float) -> str:
    return datetime.fromtimestamp(NOW - ago, timezone.utc).isoformat().replace("+00:00", "Z")


def pr(number, draft, events=(), state="OPEN"):
    return {"number": number, "state": state, "isDraft": draft,
            "timelineItems": {"nodes": [{"createdAt": iso(ago), "actor": {"login": login}} for login, ago in events]}}


def labelled(*prs, total=None):
    return M.labelled_counts({"issueCount": len(prs) if total is None else total, "nodes": list(prs)}, NOW)


class OpenPrCapMetricTest(unittest.TestCase):
    def test_binding_carries_its_start_across_refreshes_and_resets_below_cap(self):
        first = M.metric(None, 20, labelled(pr(1, True, [("github-actions", 60)])), 2, NOW)
        self.assertEqual((first["binding"], first["bindingSince"], first["blocks24h"]), (True, NOW, 3))
        later = M.metric(first, 25, labelled(), 0, NOW + 600)
        self.assertEqual(later["bindingSince"], NOW)
        below = M.metric(later, 19, labelled(), 0, NOW + 1200)
        self.assertEqual((below["binding"], below["bindingSince"]), (False, None))
        unknown = M.metric(below, None, None, None, NOW)
        self.assertEqual((unknown["nonDraft"], unknown["binding"], unknown["blocks24h"]), (None, False, None))

    def test_only_a_timed_backstop_conversion_is_a_redraft_receipt(self):
        counts = labelled(
            pr(1, True, [("github-actions", 600)]),       # backstop converted it 10 min ago: receipt
            pr(2, True, [("itstimwhite", 600)]),          # an author drafted it by hand: current state only
            pr(3, True),                                  # draft now, no conversion event: current state only
            pr(4, True, [("github-actions", 2 * 86400)]), # backstop conversion older than 24 h: not counted
            pr(5, False),                                 # flagged, still non-draft
            pr(6, False, state="MERGED"),                 # merged since: neither
        )
        self.assertEqual(counts, {"receipts": 1, "draftNow": 4, "readyNow": 1, "complete": True})
        row = M.metric(None, 30, counts, 0, NOW)
        self.assertEqual((row["redraftReceipts24h"], row["blocks24h"], row["labelledDraftNow"]), (1, 1, 4))
        line = M.readout_line(row)
        self.assertIn("confirmed enforcement 24 h (receipts): 1 (backstop redraft receipts 1, pr:open refusals 0)", line)
        self.assertIn("4 draft now, 1 still non-draft (current-state counts, not enforcement)", line)
        partial = M.metric(None, 30, labelled(pr(1, False), total=80), 0, NOW)
        self.assertIn("(first 50 labelled PRs only)", M.readout_line(partial))

    def test_pr_open_blocks_counts_only_refusals_in_the_last_day(self):
        with tempfile.TemporaryDirectory() as tmp:
            log = Path(tmp) / "pr-open.jsonl"
            rows = [{"at": iso(60), "cmd": "open-pr-cap", "allowed": False},
                    {"at": iso(3600), "cmd": "open-pr-cap", "allowed": False},
                    {"at": iso(90000), "cmd": "open-pr-cap", "allowed": False},
                    {"at": iso(60), "cmd": "open-pr-cap", "allowed": True},
                    {"at": iso(60), "cmd": "wip-admission", "allowed": False}]
            log.write_text("\n".join(json.dumps(r) for r in rows) + "\nnot json\n")
            self.assertEqual(M.pr_open_blocks(NOW, log), 2)
            self.assertEqual(M.pr_open_blocks(NOW, Path(tmp) / "missing.jsonl"), 0)

    def test_alerts_after_twelve_hours_binding_or_twenty_confirmed_blocks_a_day(self):
        row = M.metric({"binding": True, "bindingSince": NOW - 13 * 3600}, 30, labelled(), 4, NOW)
        self.assertEqual(set(M.alerts(row, NOW)), {"open-pr-cap-binding"})
        self.assertIn("30 non-draft open PRs", M.alerts(row, NOW)["open-pr-cap-binding"])
        self.assertEqual(M.alerts(row, NOW + 7200), {}, "a stale readout never alerts")
        busy = M.metric(None, 21, labelled(), 20, NOW)
        self.assertEqual(set(M.alerts(busy, NOW)), {"open-pr-cap-blocks"})
        drafted_by_hand = M.metric(None, 21, labelled(*[pr(n, True) for n in range(25)]), 0, NOW)
        self.assertEqual(M.alerts(drafted_by_hand, NOW), {}, "current draft state never counts as enforcement")

    def test_a_flagged_non_draft_pr_alerts_as_not_enforced(self):
        row = M.metric(None, 30, labelled(pr(1, False), pr(2, False)), 0, NOW)
        self.assertEqual(row["blocks24h"], 0)
        self.assertEqual(set(M.alerts(row, NOW)), {"open-pr-cap-not-enforced"})

    def test_gate_refresh_publishes_the_row_and_sentinel_routes_its_alert(self):
        with tempfile.TemporaryDirectory() as tmp:
            capped = {"issueCount": 3, "nodes": [pr(1, True, [("github-actions", 60)]), pr(2, False), pr(3, True)]}
            obs = {"openNonDraft": 38, "capLabelled": M.labelled_counts(capped, NOW), "queueHead": {},
                   "mergeGroupRuns": [], "prs": []}
            state = G.refresh(tmp, NOW, observe=lambda now: obs, pr_open_blocks=lambda now: 3)
            self.assertEqual(state["openPrCap"]["blocks24h"], 4)
            self.assertEqual(G.public_block(tmp, NOW)["openPrCap"]["nonDraft"], 38)
            self.assertIn("Open-PR cap: BINDING, 38 non-draft open PRs (cap 20)", G.readout(state))
            row = M.read_row(tmp)
            self.assertEqual((row["redraftReceipts24h"], row["labelledDraftNow"], row["labelledReadyNow"]), (1, 2, 1))
            alerts = S.judge({"now": NOW, "sentinel": {"openPrCap": row}})
            self.assertIn("open-pr-cap-not-enforced", alerts)

    def test_collect_reads_receipts_in_the_same_backlog_query(self):
        seen = {}

        def read(query, **variables):
            if "open" in variables:
                seen.update(variables, query=query)
            return {"open": {"issueCount": 30}, "capped": {"issueCount": 1, "nodes": [pr(9, True, [("github-actions", 30)])]},
                    "repository": {}} if "open" in variables else None

        rest = lambda args: type("R", (), {"returncode": 1, "stdout": ""})()
        obs = G.collect(NOW, read=read, rest=rest)
        self.assertIn("CONVERT_TO_DRAFT_EVENT", seen["query"])
        self.assertIn("label:open-pr-cap", seen["capped"])
        self.assertEqual(obs["capLabelled"]["receipts"], 1)


if __name__ == "__main__":
    unittest.main()
