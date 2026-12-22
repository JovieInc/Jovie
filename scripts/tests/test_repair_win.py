"""Measured pin-bump evidence uses the real patch and a matching upstream comparison."""
from __future__ import annotations

from copy import deepcopy
import json
from pathlib import Path
import subprocess
import sys
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts/lanes"))
import repair_win
from types import SimpleNamespace
from scripts.tests import test_pr_events_repair_evidence as fixtures

events = fixtures.events


class PenRetryWinTests(unittest.TestCase):
    OLD, NEW = "a" * 40, "b" * 40

    def measure(self, old, new):
        with patch.object(repair_win.subprocess, "check_output", return_value="fixture"), \
                patch.object(repair_win.subprocess, "run", side_effect=[
                    SimpleNamespace(returncode=0), old, new]), \
                patch.object(repair_win, "validate"):
            return repair_win.pen_retry_win(self.OLD, self.NEW)

    def test_reports_the_controlled_scenario_without_a_live_or_per_merge_claim(self):
        old = SimpleNamespace(returncode=1, stdout="# tests 1\n# fail 1\napt-get failed: 503\n")
        new = SimpleNamespace(returncode=0, stdout="# tests 1\n# pass 1\n# fail 0\n")
        win = self.measure(old, new)
        self.assertIn("| scenarios | higher | 0 | 1 |", win)
        self.assertIn("not live outage frequency", win)
        self.assertNotIn("Per-merge", win)
        repair_win.validate(win)

    def test_refuses_missing_tests_and_unrelated_failures(self):
        old = SimpleNamespace(returncode=1, stdout="# tests 1\n# fail 1\napt-get failed: 503\n")
        new = SimpleNamespace(returncode=0, stdout="# tests 1\n# pass 1\n# fail 0\n")
        for failed, passed in (
                (SimpleNamespace(returncode=1, stdout="# tests 1\n# fail 1\nsyntax error\n"), new),
                (old, SimpleNamespace(returncode=0, stdout="# tests 0\n# pass 0\n# fail 0\n")),
                (old, SimpleNamespace(returncode=1, stdout=new.stdout))):
            with self.subTest(failed=failed, passed=passed), \
                    self.assertRaisesRegex(ValueError, "red-before-green"):
                self.measure(failed, passed)

    def test_requires_exact_distinct_ancestral_revisions(self):
        for before, after in (("main", self.NEW), (self.OLD, self.OLD)):
            with self.subTest(before=before), self.assertRaises(ValueError):
                repair_win.pen_retry_win(before, after)
        with patch.object(repair_win.subprocess, "run", return_value=SimpleNamespace(returncode=1)):
            with self.assertRaisesRegex(ValueError, "ancestral"):
                repair_win.pen_retry_win(self.OLD, self.NEW)


class CompanyGuardPinWinTests(unittest.TestCase):
    OLD, NEW = "a" * 40, "b" * 40

    def setUp(self):
        self.files = [{"filename": ".github/workflows/company-guards.yml", "status": "modified", "patch": (
            "@@ -1,2 +1,2 @@\n"
            f"-# company-guards.yml@{self.OLD}\n-# ci-ref: {self.OLD}\n"
            f"+# company-guards.yml@{self.NEW}\n+# ci-ref: {self.NEW}\n") }]
        self.comparison = {"status": "ahead", "ahead_by": 1, "behind_by": 0, "total_commits": 1,
                           "base_commit": {"sha": self.OLD}, "merge_base_commit": {"sha": self.OLD},
                           "commits": [{"sha": self.NEW}],
                           "html_url": f"https://github.com/JovieInc/ci/compare/{self.OLD}...{self.NEW}"}
        self.adopted = {"status": "identical", "ahead_by": 0, "behind_by": 0, "total_commits": 0,
                        "base_commit": {"sha": self.NEW}, "merge_base_commit": {"sha": self.NEW},
                        "commits": [],
                        "html_url": f"https://github.com/JovieInc/ci/compare/{self.NEW}...{self.NEW}"}

    def test_generated_evidence_fixes_fleet_and_reproduces_the_upstream_measurement(self):
        win = repair_win.company_guard_pin(self.files, self.comparison, adopted_comparison=self.adopted)
        self.assertIn("| commits | lower | 1 | 0 |", win)
        self.assertIn("- Claim: Bring the shared company guard pin up to the verified upstream target.\n", win)
        self.assertEqual(win.count("- Metric:"), 1)
        self.assertNotIn("public-app certification", win)
        self.assertIn(f"node packages/api-client/cli.ts gh --priority repair -- api repos/JovieInc/ci/compare/{self.OLD}...{self.NEW} --jq .ahead_by", win)
        self.assertIn("- Verify: " + self.comparison["html_url"], win)
        self.assertNotIn("- Per-merge: yes", win)
        self.assertNotIn("- Pending: yes", win)
        decision = '<!-- customer-changelog/v1 {"releaseWorthy":false} -->'
        body = events.repair_evidence_body(
            fixtures.RedBeforeGreenEvidenceTests.PR, decision, win_section=win,
            customer_decision={"releaseWorthy": False})
        self.assertIn(win, body)
        self.assertEqual(body.count("customer-changelog/v1"), 1)
        self.assertEqual(events.repair_evidence_body(
            fixtures.RedBeforeGreenEvidenceTests.PR, body, win_section=win), body)
        checked = subprocess.run(["node", "--input-type=module", "-e", """
import { readFileSync } from 'node:fs';
import { evaluateFleetRules } from './scripts/pr-fleet-rules.mjs';
const win = readFileSync(0, 'utf8');
const titles = [
  'chore(ci): bump company guards pin',
  'chore(ci): bump company guards pins',
];
console.log(JSON.stringify(titles.flatMap(title => ['', win].map(body => evaluateFleetRules({
  pr: {title, body}, files: [],
}).errors))));
"""], cwd=ROOT, input=win, text=True, capture_output=True, check=True)
        pin_before, pin_after, other_before, other_after = json.loads(checked.stdout)
        self.assertFalse(any(error.startswith("win:") for error in pin_before), pin_before)
        self.assertFalse(any(error.startswith("win:") for error in pin_after), pin_after)
        self.assertEqual(pin_after, [])
        self.assertTrue(any(error.startswith("win:") for error in other_before), other_before)
        self.assertEqual(other_after, [])

    def test_counts_multiple_upstream_commits_without_assuming_a_one_commit_bump(self):
        self.comparison.update(ahead_by=2, total_commits=2, commits=[{"sha": "c" * 40}, {"sha": self.NEW}])
        self.assertIn("| commits | lower | 2 | 0 |", repair_win.company_guard_pin(
            self.files, self.comparison, adopted_comparison=self.adopted))

    def test_after_value_requires_a_matching_observed_target_comparison(self):
        adopted = self.adopted
        win = repair_win.company_guard_pin(self.files, self.comparison, adopted_comparison=adopted)
        self.assertIn("| commits | lower | 1 | 0 |", win)
        for change in ({"status": "ahead"}, {"ahead_by": 1}, {"ahead_by": False},
                       {"behind_by": False}, {"total_commits": False}, {"commits": [{"sha": self.NEW}]},
                       {"base_commit": {"sha": self.OLD}}, {"merge_base_commit": {"sha": self.OLD}},
                       {"base_commit": 1}, {"merge_base_commit": []},
                       {"html_url": self.comparison["html_url"]}):
            with self.subTest(change=change), self.assertRaisesRegex(ValueError, "adopted target"):
                repair_win.company_guard_pin(self.files, self.comparison,
                                            adopted_comparison={**adopted, **change})
        for key in adopted:
            incomplete = {**adopted}
            del incomplete[key]
            with self.subTest(missing=key), self.assertRaisesRegex(ValueError, "adopted target"):
                repair_win.company_guard_pin(self.files, self.comparison, adopted_comparison=incomplete)
        for malformed in (None, [], "zero"):
            with self.subTest(malformed=malformed), self.assertRaisesRegex(ValueError, "adopted target"):
                repair_win.company_guard_pin(self.files, self.comparison, adopted_comparison=malformed)

    def test_rejects_unbound_divergent_incomplete_or_non_numeric_comparisons(self):
        invalid = [
            {"html_url": "https://github.com/another/repo/compare/a...b"},
            {"base_commit": {"sha": "c" * 40}}, {"merge_base_commit": {"sha": "c" * 40}},
            {"commits": [{"sha": "c" * 40}]}, {"commits": []},
            {"commits": [{"sha": self.NEW}, {"sha": self.NEW}]},
            {"status": "diverged"}, {"status": "identical"}, {"behind_by": 1},
            {"ahead_by": 0}, {"ahead_by": -1}, {"ahead_by": True}, {"ahead_by": "1"},
            {"total_commits": 2}, {"total_commits": True}, {"behind_by": False},
        ]
        for change in invalid:
            with self.subTest(change=change), self.assertRaises(ValueError):
                repair_win.company_guard_pin(self.files, {**self.comparison, **change},
                                            adopted_comparison=self.adopted)
        for key in self.comparison:
            comparison = deepcopy(self.comparison)
            del comparison[key]
            with self.subTest(missing=key), self.assertRaises(ValueError):
                repair_win.company_guard_pin(self.files, comparison, adopted_comparison=self.adopted)

    def test_rejects_duplicate_or_malformed_intermediate_commit_identifiers(self):
        for intermediate in (None, {}, {"sha": "c" * 8}, {"sha": False}, {"sha": self.NEW}):
            comparison = {**self.comparison, "ahead_by": 2, "total_commits": 2,
                          "commits": [intermediate, {"sha": self.NEW}]}
            with self.subTest(intermediate=intermediate), self.assertRaises(ValueError):
                repair_win.company_guard_pin(self.files, comparison, adopted_comparison=self.adopted)

    def test_rejects_missing_truncated_or_non_pin_workflow_changes(self):
        patch = self.files[0]["patch"]
        for changed in [[], [self.files[0], self.files[0]],
                        [{**self.files[0], "status": "added"}],
                        [{**self.files[0], "patch": None}],
                        [{**self.files[0], "patch": patch + "+permissions: write-all\n"}],
                        [{**self.files[0], "patch": patch.replace(f"+# ci-ref: {self.NEW}", f"+# ci-ref: {self.OLD}")}],
                        [{**self.files[0], "patch": patch.replace(f"-# ci-ref: {self.OLD}\n", "")}]]:
            with self.subTest(files=changed), self.assertRaises(ValueError):
                repair_win.company_guard_pin(changed, self.comparison, adopted_comparison=self.adopted)

    def cert_patch(self, old, new):
        return (
            "@@ -12,4 +12,4 @@\n"
            f"-    uses: JovieInc/ci/.github/workflows/public-app-certification.yml@{old}\n"
            f"+    uses: JovieInc/ci/.github/workflows/public-app-certification.yml@{new}\n"
            f"-      ci-ref: {old}\n"
            f"+      ci-ref: {new}\n")

    def cert_file(self, old, new):
        return {"filename": ".github/workflows/public-app-certification.yml", "status": "modified",
                "patch": self.cert_patch(old, new)}

    def compare(self, old, new, ahead):
        shas = [format(index, "x").rjust(40, "e") for index in range(ahead - 1)] + [new]
        return {"status": "ahead", "ahead_by": ahead, "behind_by": 0, "total_commits": ahead,
                "base_commit": {"sha": old}, "merge_base_commit": {"sha": old},
                "commits": [{"sha": sha} for sha in shas],
                "html_url": f"https://github.com/JovieInc/ci/compare/{old}...{new}"}

    def test_certification_companion_uses_its_own_commit_count(self):
        cert_old = "c" * 40
        guards = self.compare(self.OLD, self.NEW, 2)
        cert = self.compare(cert_old, self.NEW, 1)
        win = repair_win.company_guard_pin(
            [*self.files, self.cert_file(cert_old, self.NEW)], guards, adopted_comparison=self.adopted,
            certification_comparison=cert, certification_adopted=self.adopted)
        self.assertIn("- Claim: Bring the shared company guard and public-app certification pins "
                      "up to the verified upstream target.\n", win)
        self.assertIn("upstream guard commits behind target | commits | lower | 2 | 0 |", win)
        self.assertIn("upstream certification commits behind target | commits | lower | 1 | 0 |", win)
        self.assertIn(f"compare/{cert_old}...{self.NEW}", win)
        self.assertIn("- Verify: " + guards["html_url"], win)
        self.assertEqual(win.count("- Metric:"), 2)
        self.assertNotIn("- Per-merge: yes", win)
        self.assertNotIn("- Pending: yes", win)

    def test_machine_files_keep_the_one_workflow_measurement(self):
        extra = [{"filename": name, "status": status} for name, status in (
            ("scripts/lanes/repair_win.py", "modified"),
            ("scripts/lanes/fix_red_measured_win.py", "added"),
            ("scripts/tests/test_repair_win.py", "modified"))]
        win = repair_win.company_guard_pin([*self.files, *extra], self.comparison, adopted_comparison=self.adopted)
        self.assertIn("- Claim: Bring the shared company guard pin up to the verified upstream target.\n", win)
        self.assertEqual(win.count("- Metric:"), 1)

    def test_unrelated_or_removed_files_keep_the_one_workflow_error(self):
        for extra in (
            {"filename": "apps/web/app/page.tsx", "status": "modified"},
            {"filename": "scripts/lanes/repair_win.py", "status": "removed"},
            {"filename": ".github/workflows/public-app-certification.yml", "status": "added"},
            "not-a-file",
        ):
            with self.subTest(extra=extra), self.assertRaisesRegex(ValueError, "one modified workflow pin"):
                repair_win.company_guard_pin([*self.files, extra], self.comparison, adopted_comparison=self.adopted)

    def test_certification_evidence_uses_its_own_errors(self):
        cert_old = "c" * 40
        files = [*self.files, self.cert_file(cert_old, self.NEW)]
        cert = self.compare(cert_old, self.NEW, 1)
        with self.assertRaisesRegex(ValueError, "own upstream comparison"):
            repair_win.company_guard_pin(files, self.comparison, adopted_comparison=self.adopted)
        with self.assertRaisesRegex(ValueError, "certification workflow"):
            repair_win.company_guard_pin(self.files, {**self.comparison, "ahead_by": 0},
                                        adopted_comparison=self.adopted, certification_comparison=cert)
        with self.assertRaisesRegex(ValueError, "upstream comparison must completely match"):
            repair_win.company_guard_pin(files, {**self.comparison, "ahead_by": 0}, adopted_comparison=self.adopted,
                                        certification_comparison=cert, certification_adopted=self.adopted)
        moved = self.cert_file(cert_old, "d" * 40)
        with self.assertRaisesRegex(ValueError, "public-app certification") as caught:
            repair_win.company_guard_pin([*self.files, moved], self.comparison, adopted_comparison=self.adopted,
                                        certification_comparison=cert, certification_adopted=self.adopted)
        self.assertNotIn("adopted target", str(caught.exception))
        with self.assertRaisesRegex(ValueError, "adopted certification") as caught:
            repair_win.company_guard_pin(files, self.comparison, adopted_comparison=self.adopted,
                                        certification_comparison=cert,
                                        certification_adopted={**self.adopted, "status": "ahead"})
        self.assertNotIn("adopted target", str(caught.exception))


class MeasuredWinPublishTests(unittest.TestCase):
    def files(self):
        case = CompanyGuardPinWinTests()
        case.setUp()
        return case

    def shell(self, case, pages, body_holder):
        def sh(args):
            if args[:2] == ["pr", "view"]:
                return SimpleNamespace(returncode=0, stdout=body_holder[0])
            if args[:2] == ["pr", "edit"]:
                body_holder[0] = Path(args[args.index("--body-file") + 1]).read_text()
                return SimpleNamespace(returncode=0, stdout="")
            if args[0] == "api" and "--slurp" in args:
                return SimpleNamespace(returncode=0, stdout=json.dumps(pages))
            if args[0] == "api" and "/compare/" in args[-1]:
                spec = args[-1].rsplit("/compare/", 1)[-1]
                old, new = spec.split("...")
                if old == new:
                    payload = case.adopted
                elif old == case.OLD:
                    payload = case.comparison
                else:
                    return SimpleNamespace(returncode=1, stdout="")
                return SimpleNamespace(returncode=0, stdout=json.dumps(payload))
            return SimpleNamespace(returncode=1, stdout="")
        return sh

    def test_publish_writes_one_win_and_a_second_call_does_not_edit(self):
        import fix_red_measured_win
        case = self.files()
        body = ["Summary\n"]
        sh = self.shell(case, [case.files], body)
        self.assertTrue(fix_red_measured_win.publish({"number": 25543}, sh))
        self.assertIn("## Win", body[0])
        self.assertEqual(body[0].count("customer-changelog/v1"), 1)
        self.assertIn("| commits | lower | 1 | 0 |", body[0])
        self.assertFalse(fix_red_measured_win.publish({"number": 25543}, sh))

    def test_apply_skips_the_claim_until_the_diff_is_a_pin(self):
        import fix_red_measured_win
        calls, claimed = [], []

        def sh(args):
            calls.append(args)
            return SimpleNamespace(returncode=0, stdout=json.dumps([[
                {"filename": "README.md", "status": "modified", "patch": "+x\n"}]]))

        reason = fix_red_measured_win.apply(
            None, {"number": 25543}, lambda *args: claimed.append(args) or True, sh=sh)
        self.assertIsNone(reason)
        self.assertEqual(claimed, [])
        self.assertFalse(any("/compare/" in str(args) for args in calls))
        self.assertIsNone(fix_red_measured_win.optional_section({"number": 25543}, sh=sh))

    def test_apply_claims_once_and_a_refused_claim_does_not_compare(self):
        import fix_red_measured_win
        case = self.files()
        body = ["Summary\n"]
        claimed = []
        sh = self.shell(case, [case.files], body)
        compared = []
        original = sh

        def tracking(args):
            if args[0] == "api" and "/compare/" in args[-1]:
                compared.append(args[-1])
            return original(args)

        reason = fix_red_measured_win.apply(
            None, {"number": 25543}, lambda *args: claimed.append(args) or True, sh=tracking)
        self.assertEqual(reason, "infra-rerun:measured-win")
        self.assertEqual(claimed, [(None, {"number": 25543}, "repair-win")])
        self.assertIn("## Win", body[0])
        compared.clear()
        refused = fix_red_measured_win.apply(
            None, {"number": 25543}, lambda *args: False, sh=tracking)
        self.assertIsNone(refused)
        self.assertEqual(compared, [])


class GitHubActionPinWinTests(MeasuredWinPublishTests):
    def files(self):
        case = super().files()
        case.files = [{"filename": ".github/workflows/sonarcloud.yml", "status": "modified", "patch": (
            "@@ -1 +1 @@\n"
            f"-        uses: SonarSource/sonarqube-scan-action@{case.OLD} # v8.4.1\n"
            f"+        uses: SonarSource/sonarqube-scan-action@{case.NEW} # v8.5.0\n")}]
        for comparison in (case.comparison, case.adopted):
            comparison["html_url"] = comparison["html_url"].replace(
                "JovieInc/ci", "SonarSource/sonarqube-scan-action")
        return case

    def test_action_win_uses_its_own_upstream_without_claiming_faster_ci(self):
        import fix_red_measured_win
        case = self.files()
        section = fix_red_measured_win.section_for(case.files, self.shell(case, [], [""]))
        self.assertIn("SonarSource/sonarqube-scan-action", section)
        self.assertIn("| commits | lower | 1 | 0 |", section)
        self.assertNotIn("JovieInc/ci", section)
        self.assertNotIn("faster", section)
        self.assertIn("runtime or throughput improvement is not measured", section)

    def test_non_pin_edits_and_untrusted_comparisons_never_publish(self):
        import fix_red_measured_win
        case = self.files()
        workflow = case.files[0]
        for changes in (
            [{**workflow, "patch": workflow["patch"] + "+permissions: write-all\n"}],
            [{**workflow, "patch": workflow["patch"].replace("+        uses: SonarSource/", "+        uses: attacker/")}],
            [{**workflow, "patch": workflow["patch"].replace(case.NEW, "v8.5.0")}],
            [{**workflow, "patch": None}],
            [{**workflow, "status": "added"}],
            [workflow, workflow],
            [workflow, {"filename": "README.md", "status": "modified", "patch": "+extra\n"}],
        ):
            with self.subTest(changes=changes):
                body, claimed = ["Summary\n"], []
                result = fix_red_measured_win.apply(None, {"number": 25797},
                    lambda *args: claimed.append(args) or True,
                    sh=self.shell(case, [changes], body))
                self.assertIsNone(result)
                self.assertEqual(claimed, [])
                self.assertEqual(body, ["Summary\n"])
        for comparison, change in ((case.comparison, {"status": "diverged"}),
                                   (case.comparison, {"html_url": "https://github.com/attacker/action/compare/a...b"}),
                                   (case.adopted, {"ahead_by": 1})):
            original = dict(comparison)
            comparison.update(change)
            body = ["Summary\n"]
            self.assertFalse(fix_red_measured_win.publish({"number": 25797},
                self.shell(case, [case.files], body)))
            self.assertEqual(body, ["Summary\n"])
            comparison.clear()
            comparison.update(original)


class MeasuredWinPolicyTests(unittest.TestCase):
    PR = fixtures.RedBeforeGreenEvidenceTests.PR
    WIN = fixtures.RedBeforeGreenEvidenceTests.WIN

    def test_incomplete_measured_win_is_rejected_by_canonical_policy(self):
        for invalid in (
            "## Win\n\nnone\n",
            "## Win\n\n- Claim: Incomplete measured evidence.\n",
            self.WIN.replace("| 1 | 0 |", "| unknown | 0 |"),
            self.WIN.replace("- Area: quality", "- Area: unsupported"),
            self.WIN.replace("- Verify: https://github.com/JovieInc/Jovie/actions/runs/123\n", ""),
        ):
            with self.subTest(invalid=invalid), self.assertRaisesRegex(ValueError, "measured win policy"):
                events.repair_evidence_body(self.PR, "Summary", win_section=invalid)

    def test_invalid_measured_win_never_reaches_publication(self):
        writes = []

        def shell(args):
            if args[:2] == ["pr", "view"]:
                return SimpleNamespace(returncode=0, stdout="Summary")
            writes.append(args)
            return SimpleNamespace(returncode=0, stdout="")

        with self.assertRaisesRegex(ValueError, "measured win policy"):
            events.ensure_red_before_green(self.PR, sh=shell, win_section="## Win\n\nnone\n")
        self.assertEqual(writes, [])


class DependabotPatchWinTests(unittest.TestCase):
    """Configuration evidence must not invent a live Dependabot success."""
    OLD, NEW = "a" * 40, "b" * 40

    def snapshot(self, ignores):
        return {"manifest": {"pnpm": {"patchedDependencies": {
            "next@16.4.1": "patches/next.patch",
            "@storybook/nextjs-vite@10.6.2": "patches/storybook.patch",
        }}}, "config": {"updates": [{"package-ecosystem": "npm", "directory": "/", "ignore": ignores}]}}

    def generate(self, before, after):
        return events.repair_win.dependabot_patch_ignores(
            before, after, before_sha=self.OLD, after_sha=self.NEW)

    def test_generated_measurement_repairs_fleet_without_a_runtime_claim(self):
        before = self.snapshot([{"dependency-name": "next", "versions": ["16.4.2"]}])
        after = self.snapshot([{"dependency-name": name} for name in ("next", "@storybook/nextjs-vite")])
        win = self.generate(before, after)
        self.assertIn("| packages | lower | 2 | 0 |", win)
        self.assertIn(f"python3 scripts/lanes/repair_win.py dependabot-patches {self.OLD} {self.NEW}", win)
        self.assertIn(f"- Verify: https://github.com/JovieInc/Jovie/compare/{self.OLD}...{self.NEW}", win)
        self.assertNotIn("- Per-merge: yes", win)
        self.assertNotIn("- Pending: yes", win)
        body = events.repair_evidence_body(fixtures.RedBeforeGreenEvidenceTests.PR, "Summary", "FAIL Fleet",
                                          customer_decision={"releaseWorthy": False}, win_section=win)
        self.assertEqual(body.count("customer-changelog/v1"), 1)
        self.assertEqual(events.repair_evidence_body(fixtures.RedBeforeGreenEvidenceTests.PR, body,
                                                    win_section=win), body)

    def test_root_directories_form_uses_the_same_coverage_measurement(self):
        before = self.snapshot([])
        after = self.snapshot([{"dependency-name": name} for name in ("next", "@storybook/nextjs-vite")])
        for snapshot in (before, after):
            row = snapshot["config"]["updates"][0]
            row["directories"] = [row.pop("directory")]
        self.assertIn("| packages | lower | 2 | 0 |", self.generate(before, after))

    def test_restricted_ignores_and_other_workspace_ignores_do_not_count(self):
        for restricted in ({"versions": ["16.4.2"]}, {"update-types": ["version-update:semver-major"]}):
            after = self.snapshot([{"dependency-name": "next", **restricted},
                                   {"dependency-name": "@storybook/nextjs-vite"}])
            with self.subTest(restricted=restricted), self.assertRaisesRegex(ValueError, "fully cover"):
                self.generate(self.snapshot([]), after)
        after = self.snapshot([])
        after["config"]["updates"].append({"package-ecosystem": "npm", "directory": "/apps/web",
                                           "ignore": [{"dependency-name": "next"}]})
        with self.assertRaisesRegex(ValueError, "fully cover"):
            self.generate(self.snapshot([]), after)

    def test_missing_ambiguous_or_changed_sources_are_rejected(self):
        complete = self.snapshot([{"dependency-name": name} for name in ("next", "@storybook/nextjs-vite")])
        for mutate in (
            lambda s: s["config"].update(updates=[]),
            lambda s: s["config"]["updates"].append(s["config"]["updates"][0]),
            lambda s: s["manifest"]["pnpm"].update(patchedDependencies={}),
            lambda s: s["manifest"]["pnpm"]["patchedDependencies"].update({"new@1.0.0": "new.patch"}),
        ):
            after = json.loads(json.dumps(complete))
            mutate(after)
            with self.subTest(after=after), self.assertRaises(ValueError):
                self.generate(self.snapshot([]), after)
        with self.assertRaisesRegex(ValueError, "improvement"):
            self.generate(complete, complete)
        with self.assertRaisesRegex(ValueError, "exact"):
            events.repair_win.dependabot_patch_ignores(self.snapshot([]), complete,
                                                      before_sha="main", after_sha=self.NEW)


if __name__ == "__main__":
    unittest.main()
