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


SUCCESS = f"{M.CAP_MARKER}\nMoved back to draft by the open-PR cap: 30 non-draft PRs ..."
FALLBACK = f"{M.CAP_MARKER}\nOpened over the open-PR cap: ... could not return it to draft ..."


def pr(number, draft, events=(), state="OPEN", comments=()):
    return {"number": number, "state": state, "isDraft": draft,
            "timelineItems": {"nodes": [{"createdAt": iso(ago), "actor": {"login": login}} for login, ago in events]},
            "comments": {"nodes": [{"createdAt": iso(ago), "author": {"login": login}, "body": body}
                                   for login, ago, body in comments]}}


def redrafted(number, ago=600):
    """A backstop redraft: the github-actions conversion plus its success comment seconds later."""
    return pr(number, True, [("github-actions", ago)], comments=[("github-actions", ago - 5, SUCCESS)])


def labelled(*prs, total=None):
    return M.labelled_counts({"issueCount": len(prs) if total is None else total, "nodes": list(prs)}, NOW)


def green_draft(number, ago=13 * 3600, body="", **extra):
    checks = [{"__typename": "CheckRun", "name": "PR Ready", "status": "COMPLETED", "conclusion": "SUCCESS", "completedAt": iso(ago)}]
    return {"number": number, "state": "OPEN", "isDraft": True, "mergeable": "MERGEABLE", "body": body, "labels": {"nodes": []},
            "commits": {"nodes": [{"commit": {"statusCheckRollup": {"contexts": {"nodes": checks}}}}]}, **extra}


class OpenPrCapMetricTest(unittest.TestCase):
    def test_a_green_draft_past_the_window_alerts_and_a_held_or_fresh_one_does_not(self):
        rows = G.green_drafts([
            green_draft(1),
            green_draft(2, body="x\n<!-- jovie-auto-ready: park -->"),
            green_draft(3, ago=3600),
            green_draft(4, labels={"nodes": [{"name": "hold"}]}),
            green_draft(5, mergeable="CONFLICTING"),
            green_draft(6, isDraft=False),
        ], NOW)
        self.assertEqual(rows, {"greenDraftsWaiting": [1], "greenDraftsParked": [2]})
        fired = M.alerts({**M.metric(None, 5, labelled(), 0, NOW), **rows}, NOW)
        self.assertIn("#1", fired["green-draft-waiting"])
        self.assertIn("#2", fired["green-draft-parked"])
        self.assertIn("--on-green", fired["green-draft-parked"])
        self.assertEqual(G.green_drafts(None, NOW), {"greenDraftsWaiting": None, "greenDraftsParked": None})

    def test_binding_carries_its_start_across_refreshes_and_resets_below_cap(self):
        first = M.metric(None, 20, labelled(redrafted(1, 60)), 2, NOW)
        self.assertEqual((first["binding"], first["bindingSince"], first["blocks24h"]), (True, NOW, 3))
        later = M.metric(first, 25, labelled(), 0, NOW + 600)
        self.assertEqual(later["bindingSince"], NOW)
        below = M.metric(later, 19, labelled(), 0, NOW + 1200)
        self.assertEqual((below["binding"], below["bindingSince"]), (False, None))
        unknown = M.metric(below, None, None, None, NOW)
        self.assertEqual((unknown["nonDraft"], unknown["binding"], unknown["blocks24h"]), (None, False, None))

    def test_only_a_conversion_joined_to_the_backstop_success_comment_is_a_redraft_receipt(self):
        counts = labelled(
            redrafted(1),                                 # conversion + backstop success comment: receipt
            pr(2, True, [("itstimwhite", 600)]),          # an author drafted it by hand: current state only
            pr(3, True),                                  # draft now, no conversion event: current state only
            pr(4, True, [("github-actions", 2 * 86400)],  # conversion older than 24 h: not counted
               comments=[("github-actions", 2 * 86400 - 5, SUCCESS)]),
            pr(5, False, comments=[("github-actions", 600, FALLBACK)]),  # flagged, still non-draft
            pr(6, False, state="MERGED"),                 # merged since: neither
            pr(7, True, [("github-actions", 600)]),       # another workflow's conversion, no backstop comment
            pr(8, True, [("github-actions", 600)],        # backstop only flagged it; a later conversion is
               comments=[("github-actions", 900, FALLBACK)]),  # not attributed to it
            pr(9, True, [("github-actions", 600)],        # success text from another author: not a receipt
               comments=[("itstimwhite", 595, SUCCESS)]),
            pr(10, True, [("github-actions", 3600)],      # comment far from the conversion: not joined
               comments=[("github-actions", 600, SUCCESS)]),
        )
        self.assertEqual(counts, {"receipts": 1, "actionsConversions": 5, "draftNow": 8, "readyNow": 1,
                                  "complete": True})
        row = M.metric(None, 30, counts, 0, NOW)
        self.assertEqual((row["redraftReceipts24h"], row["blocks24h"], row["actionsConversions24h"]), (1, 1, 5))
        line = M.readout_line(row)
        self.assertIn("confirmed enforcement 24 h (receipts): 1 (backstop redraft receipts 1, pr:open refusals 0)", line)
        self.assertIn("GitHub Actions draft conversions on cap-labelled PRs (any workflow, unattributed): 5", line)
        self.assertIn("8 draft now, 1 still non-draft (current-state counts, not enforcement)", line)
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
        actions_only = M.metric(None, 21, labelled(*[pr(n, True, [("github-actions", 60)]) for n in range(25)]), 0, NOW)
        self.assertEqual(M.alerts(actions_only, NOW), {}, "unattributed Actions conversions never count as enforcement")

    def test_a_lane_admission_redraft_is_a_receipt_too(self):
        lane = f"{M.CAP_MARKER}\nMoved back to draft by lane admission: 6 non-draft PRs are already open in the `macos` lane ..."
        node = pr(9, True, [("github-actions", 600)], comments=[("github-actions", 595, lane)])
        self.assertEqual(labelled(node)["receipts"], 1)

    def test_a_flagged_non_draft_pr_alerts_as_not_enforced(self):
        row = M.metric(None, 30, labelled(pr(1, False), pr(2, False)), 0, NOW)
        self.assertEqual(row["blocks24h"], 0)
        self.assertEqual(set(M.alerts(row, NOW)), {"open-pr-cap-not-enforced"})

    def test_gate_refresh_publishes_the_row_and_sentinel_routes_its_alert(self):
        with tempfile.TemporaryDirectory() as tmp:
            capped = {"issueCount": 3, "nodes": [redrafted(1, 60), pr(2, False), pr(3, True)]}
            obs = {"openNonDraft": 38, "capLabelled": M.labelled_counts(capped, NOW), "queueHead": {},
                   "mergeGroupRuns": [], "prs": []}
            state = G.refresh(tmp, NOW, observe=lambda now: obs, pr_open_blocks=lambda now: 3,
                              cross_lane_holds=lambda now: 0)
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
            return {"open": {"issueCount": 30}, "capped": {"issueCount": 1, "nodes": [redrafted(9, 30)]},
                    "repository": {}} if "open" in variables else None

        rest = lambda args: type("R", (), {"returncode": 1, "stdout": ""})()
        obs = G.collect(NOW, read=read, rest=rest)
        self.assertIn("CONVERT_TO_DRAFT_EVENT", seen["query"])
        self.assertIn("comments(last:20)", seen["query"])
        self.assertIn("label:open-pr-cap", seen["capped"])
        self.assertEqual(obs["capLabelled"]["receipts"], 1)

    def test_lane_rows_lift_the_flat_binding_and_any_cross_lane_hold_alerts(self):
        lanes = [{"lane": "marketing", "open": 3, "budget": 5, "passRate": 1.0, "repairBacklog": 0, "churning": False},
                 {"lane": "macos", "open": 25, "budget": 2, "passRate": 0.3, "repairBacklog": 6, "churning": True}]
        row = M.metric({"binding": True, "bindingSince": NOW - 13 * 3600}, 30, 0, 0, NOW, lanes, 0)
        self.assertEqual((row["binding"], row["bindingSince"]), (False, None))
        self.assertEqual(M.alerts(row, NOW), {})
        self.assertIn("marketing 3/5 pass 100% repair 0; macos 25/2 pass 30% repair 6 CHURNING", M.readout_line(row))
        held = M.metric(None, 30, 0, 0, NOW, lanes, 2)
        self.assertEqual(set(M.alerts(held, NOW)), {"lane-cross-lane-hold"})
        self.assertIn("Lane readout unreadable", M.readout_line(M.metric(None, 30, 0, 0, NOW)))

    def test_cross_lane_holds_count_only_flat_fallback_refusals(self):
        with tempfile.TemporaryDirectory() as tmp:
            log = Path(tmp) / "pr-open.jsonl"
            rows = [{"at": iso(60), "cmd": "open-pr-cap", "allowed": False, "reason": "open-pr-cap"},
                    {"at": iso(60), "cmd": "open-pr-cap", "allowed": False, "reason": "lane-budget"},
                    {"at": iso(60), "cmd": "open-pr-cap", "allowed": False, "reason": "open-pr-cap-unknown"}]
            log.write_text("\n".join(json.dumps(r) for r in rows) + "\n")
            self.assertEqual(M.cross_lane_holds(NOW, log), 1)
            self.assertEqual(M.pr_open_blocks(NOW, log), 3)

    def test_lane_rows_read_the_readout_json_and_fail_soft(self):
        class Out:
            def __init__(self, code, stdout):
                self.returncode, self.stdout = code, stdout
        self.assertEqual(M.lane_rows(lambda *a, **k: Out(0, json.dumps({"rows": [{"lane": "web"}]}))), [{"lane": "web"}])
        self.assertIsNone(M.lane_rows(lambda *a, **k: Out(1, "")))
        self.assertIsNone(M.lane_rows(lambda *a, **k: Out(0, "not json")))


if __name__ == "__main__":
    unittest.main()
