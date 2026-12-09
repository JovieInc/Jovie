"""Marketing/design work claim keys (JOV-17144)."""
from __future__ import annotations

import sys
import unittest
from pathlib import Path

LANES = Path(__file__).resolve().parents[1] / "lanes"
sys.path.insert(0, str(LANES))
import lane_claim_key as lck  # noqa: E402


class ClaimKeys(unittest.TestCase):
    def test_homepage_composition_is_one_key(self):
        self.assertEqual(
            lck.primary_key_for_paths(["apps/web/components/homepage/HomepageEditorial.tsx"]),
            "marketing:home:composition",
        )
        self.assertEqual(
            lck.primary_key_for_paths(["apps/web/app/(home)/page.tsx"]),
            "marketing:home:composition",
        )

    def test_section_components_are_separate_keys(self):
        hero = lck.primary_key_for_paths(["apps/web/components/homepage/HeroBand.tsx"])
        self.assertEqual(hero, "marketing:home:section:HeroBand")

    def test_marketing_route_page_key(self):
        self.assertEqual(
            lck.primary_key_for_paths(["apps/web/app/(marketing)/pay/page.tsx"]),
            "marketing:route:pay",
        )

    def test_issue_marker_wins(self):
        row = {
            "identifier": "JOV-1",
            "title": "x",
            "description": f"text\n{lck.marker_for_key('marketing:route:pricing')}\n",
            "labels": [],
        }
        self.assertEqual(lck.issue_claim_key(row), "marketing:route:pricing")


if __name__ == "__main__":
    unittest.main()