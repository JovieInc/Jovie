"""Required source and coverage proof matrices use every exact-head trusted check."""
import copy
import unittest

from scripts.tests import test_execution_attempt as execution_tests


class RequiredCheckMatrixTest(unittest.TestCase):
    """Compose the production adapter fixture without rerunning unrelated ledger tests."""
    def setUp(self):
        self.case = execution_tests.CompletedFailureReconciliationTest()
        self.addCleanup(self.case.doCleanups)
        self.case.setUp()

    def use_source_matrix(self, legacy=False):
        self.case.checks = [check for check in self.case.checks if check["name"] != "Source Validation"]
        lanes = (["types", "test-types", "lint", "components", "control", "workflows"] if legacy else
                 ["types", "test-types", "stories-scripts", "lint", "components", "control-contracts", "cli", "workflows"])
        names = [f"Source Validation ({lane})" for lane in lanes]
        self.case.checks.extend({"id": 200 + i, "name": name, "head_sha": self.case.sha, "status": "completed",
                            "conclusion": "success", "app": {"slug": "github-actions"}} for i, name in enumerate(names))
        return names
    def test_complete_legacy_six_lane_matrix_remains_valid(self):
        self.use_source_matrix(legacy=True)
        self.assertTrue(self.case.reconcile()["reconciled"])
    def test_every_legacy_six_lane_member_is_still_required(self):
        names = self.use_source_matrix(legacy=True)
        baseline = copy.deepcopy(self.case.checks)
        for missing in names:
            with self.subTest(missing=missing):
                self.case.checks = [check for check in baseline if check["name"] != missing]
                self.case.blocked("required-check-missing")
    def test_new_generation_cannot_be_completed_by_legacy_six_lane_evidence(self):
        self.use_source_matrix(legacy=True)
        legacy = copy.deepcopy(self.case.checks)
        for new_lane in ["stories-scripts", "control-contracts", "cli"]:
            with self.subTest(new_lane=new_lane):
                self.case.checks = legacy + [{"id": 999, "name": f"Source Validation ({new_lane})",
                    "head_sha": self.case.sha, "status": "completed", "conclusion": "success", "app": {"slug": "github-actions"}}]
                self.case.blocked("required-check-missing")
    def test_all_new_lanes_missing_cannot_masquerade_as_legacy_control(self):
        self.use_source_matrix()
        new_names = {f"Source Validation ({lane})" for lane in ["stories-scripts", "control-contracts", "cli"]}
        self.case.checks = [check for check in self.case.checks if check["name"] not in new_names]
        self.case.blocked("required-check-missing")
    def test_complete_source_matrix_reconciles_and_records_every_lane(self):
        names = self.use_source_matrix()
        result = self.case.reconcile()
        self.assertTrue(result["reconciled"])
        self.assertEqual(result["proof"]["checkIds"], sorted(check["id"] for check in self.case.checks))
        self.assertTrue(set(names) <= {check["name"] for check in self.case.checks})
    def test_each_source_matrix_lane_is_required(self):
        names = self.use_source_matrix()
        baseline = copy.deepcopy(self.case.checks)
        for missing in names:
            with self.subTest(missing=missing):
                self.case.checks = [check for check in baseline if check["name"] != missing]
                self.case.blocked("required-check-missing")
    def test_legacy_success_and_duplicate_lane_cannot_mask_incomplete_source_matrix(self):
        legacy = next(check for check in self.case.checks if check["name"] == "Source Validation")
        names = self.use_source_matrix()
        missing = [check for check in self.case.checks if check["name"] != names[-1]]
        lane = next(check for check in missing if check["name"] == names[0])
        for extra in [legacy, {**lane, "id": 999}]:
            with self.subTest(extra=extra["name"]):
                self.case.checks = missing + [extra]
                self.case.blocked("required-check-missing")
    def test_every_source_matrix_member_requires_current_head_trusted_success(self):
        names = self.use_source_matrix()
        baseline = copy.deepcopy(self.case.checks)
        mutations = [({"conclusion": "failure"}, "current-check-unresolved"),
                     ({"status": "in_progress", "conclusion": None}, "current-check-unresolved"),
                     ({"conclusion": "neutral"}, "required-check-unverified"),
                     ({"conclusion": "skipped"}, "required-check-unverified"),
                     ({"app": {"slug": "another-app"}}, "required-check-unverified"),
                     ({"head_sha": "b" * 40}, "check-head-mismatch")]
        for name in names:
            for change, error in mutations:
                with self.subTest(name=name, change=change):
                    self.case.checks = copy.deepcopy(baseline)
                    next(check for check in self.case.checks if check["name"] == name).update(change)
                    self.case.blocked(error)
    def test_duplicate_source_matrix_run_is_not_hidden_by_trusted_success(self):
        names = self.use_source_matrix()
        baseline = copy.deepcopy(self.case.checks)
        lane = next(check for check in baseline if check["name"] == names[0])
        for change, error in [({"conclusion": "failure"}, "current-check-unresolved"),
                              ({"conclusion": "skipped"}, "required-check-unverified"),
                              ({"app": {"slug": "another-app"}}, "required-check-unverified")]:
            with self.subTest(change=change):
                self.case.checks = baseline + [{**lane, "id": 999, **change}]
                self.case.blocked(error)
    def use_coverage_matrix(self):
        self.case.checks = [check for check in self.case.checks if check["name"] != "Exact-head Coverage"]
        names = ["Exact-head Coverage (coverage)", "Exact-head Coverage (build)"]
        self.case.checks.extend({"id": 300 + i, "name": name, "head_sha": self.case.sha, "status": "completed",
                            "conclusion": "success", "app": {"slug": "github-actions"}} for i, name in enumerate(names))
        return names
    def test_both_complete_source_and_coverage_matrices_reconcile(self):
        self.use_source_matrix()
        self.use_coverage_matrix()
        result = self.case.reconcile()
        self.assertTrue(result["reconciled"])
        self.assertEqual(result["proof"]["checkIds"], sorted(check["id"] for check in self.case.checks))
    def test_coverage_matrix_also_accepts_legacy_source_validation(self):
        self.use_coverage_matrix()
        self.assertTrue(self.case.reconcile()["reconciled"])
    def test_each_coverage_proof_is_required_despite_legacy_or_duplicate_success(self):
        legacy = next(check for check in self.case.checks if check["name"] == "Exact-head Coverage")
        names = self.use_coverage_matrix()
        baseline = copy.deepcopy(self.case.checks)
        for missing in names:
            remaining = [check for check in baseline if check["name"] != missing]
            present = next(check for check in remaining if check["name"] in names)
            for extras in [[], [legacy], [{**present, "id": 999}]]:
                with self.subTest(missing=missing, extras=extras):
                    self.case.checks = remaining + extras
                    self.case.blocked("required-check-missing")
    def test_every_coverage_proof_requires_current_head_trusted_success_including_duplicates(self):
        names = self.use_coverage_matrix()
        baseline = copy.deepcopy(self.case.checks)
        mutations = [({"conclusion": "failure"}, "current-check-unresolved"),
                     ({"status": "in_progress", "conclusion": None}, "current-check-unresolved"),
                     ({"conclusion": "neutral"}, "required-check-unverified"),
                     ({"conclusion": "skipped"}, "required-check-unverified"),
                     ({"app": {"slug": "another-app"}}, "required-check-unverified"),
                     ({"head_sha": "b" * 40}, "check-head-mismatch")]
        for name in names:
            for duplicate in [False, True]:
                for change, error in mutations:
                    with self.subTest(name=name, duplicate=duplicate, change=change):
                        self.case.checks = copy.deepcopy(baseline)
                        target = next(check for check in self.case.checks if check["name"] == name)
                        if duplicate:
                            target = {**target, "id": 999}
                            self.case.checks.append(target)
                        target.update(change)
                        self.case.blocked(error)
