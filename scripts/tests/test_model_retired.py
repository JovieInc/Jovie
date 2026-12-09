"""Retired model ids live in the model map; nothing defaults to one, and Workers AI callers get the newest live twin."""
import copy
import json
import re
import subprocess
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path[:0] = [str(HERE.parent / "swarm"), str(HERE.parent), str(HERE.parent / "lanes")]
import model_retired as R  # noqa: E402
import pr_remediation_swarm as sw  # noqa: E402

CAPACITY = json.loads((ROOT / "ops/registry/capacity.json").read_text())
FLASH_TWIN = "@cf/deepseek-ai/deepseek-v4.1-flash-1017"
GLM_FLASH_TWIN = "@cf/zai-org/glm-5.3-flash"


class Ledger(unittest.TestCase):
    def test_map_has_no_retired_latest_or_twin(self):
        self.assertEqual(R.errors(CAPACITY), [])

    def test_ledger_keeps_the_2026_11_20_workers_ai_wave(self):
        gone = R.retired(CAPACITY)
        self.assertGreaterEqual(len(gone), 24)
        self.assertEqual(gone[GLM_FLASH_TWIN]["retiredOn"], "2026-11-20")
        self.assertTrue(all(re.fullmatch(r"\d{4}-\d{2}-\d{2}", row["retiredOn"]) for row in gone.values()))

    def test_a_retired_twin_is_a_map_error(self):
        cap = copy.deepcopy(CAPACITY)
        cap["modelFamilies"]["retired"].append({"id": FLASH_TWIN, "provider": "workers-ai", "retiredOn": "2027-01-01"})
        self.assertTrue(any("is retired" in e for e in R.errors(cap)))


class WorkersAiTwin(unittest.TestCase):
    def test_flash_tier_twin_is_v41_flash_with_its_list_price(self):
        twin, price = R.workers_ai(CAPACITY, "deepseek:flash")
        self.assertEqual(twin, FLASH_TWIN)
        self.assertEqual(price, {"in": 0.3, "out": 1.2})

    def test_newest_live_twin_wins_and_a_retired_one_is_skipped(self):
        cap = copy.deepcopy(CAPACITY)
        members = cap["modelFamilies"]["families"]["deepseek:flash"]["members"]
        members[0]["workersAi"] = "@cf/deepseek-ai/deepseek-v4-flash-0731"  # retired 2026-11-20
        self.assertEqual(R.workers_ai(cap, "deepseek:flash")[0], FLASH_TWIN)
        members[-1]["workersAi"] = None
        with self.assertRaises(LookupError):
            R.workers_ai(cap, "deepseek:flash")


class SwarmModels(unittest.TestCase):
    def test_empty_config_defaults_to_the_live_flash_twin(self):
        self.assertEqual(sw.swarm_models("", CAPACITY), [FLASH_TWIN])

    def test_a_retired_configured_model_is_dropped_and_the_default_follows(self):
        self.assertEqual(sw.swarm_models(f"{GLM_FLASH_TWIN}, @cf/zai-org/glm-5.3", CAPACITY),
                         ["@cf/zai-org/glm-5.3", FLASH_TWIN])

    def test_no_duplicate_default(self):
        self.assertEqual(sw.swarm_models(FLASH_TWIN, CAPACITY), [FLASH_TWIN])

    def test_relay_without_prices_uses_the_map_price(self):
        self.assertEqual(sw.list_price(FLASH_TWIN, CAPACITY), (0.3 / 1e6, 1.2 / 1e6))
        self.assertIsNone(sw.list_price("@cf/unknown/model", CAPACITY))

    def test_workflow_default_names_no_model(self):
        workflow = subprocess.run(
            [
                "git",
                "show",
                "cd28c7ec95557e2df280120ca05008563e072940:.github/workflows/pr-remediation-swarm.yml",
            ],
            cwd=ROOT,
            check=True,
            capture_output=True,
            text=True,
        ).stdout
        self.assertIn("SWARM_MODELS: ${{ vars.SWARM_MODELS }}\n", workflow)
        self.assertNotIn(GLM_FLASH_TWIN, workflow)


if __name__ == "__main__":
    unittest.main()
