import json
from pathlib import Path
import tempfile
import unittest

from evaluate import BRAND, INCUMBENT, hypotheses, judgment, wordmark


class LabTest(unittest.TestCase):
    def test_deduplicates_typed_hypotheses(self):
        proposal = {"axis": "ov_spacing", "delta": 6}
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "input.json"
            path.write_text(json.dumps([proposal, proposal]))
            self.assertEqual(hypotheses(path), [("ov_spacing", 6)])
            path.write_text(json.dumps([proposal] * 37))
            with self.assertRaisesRegex(ValueError, "1–36"):
                hypotheses(path)
            path.write_text(json.dumps([{**proposal, "delta": True}]))
            with self.assertRaisesRegex(ValueError, "invalid"):
                hypotheses(path)

    def test_preserves_the_placed_incumbent_paths(self):
        geometry = json.loads((BRAND / "dist/geometry.json").read_text())
        incumbent = wordmark(geometry, 16, INCUMBENT, "#08090A")
        for glyph in geometry["wordmark"]["text"]["glyphs"]:
            self.assertIn(f'<path d="{glyph["d"]}"/>', incumbent)
        shifted = wordmark(geometry, 16, ("ov_spacing", 6), "#08090A")
        self.assertEqual(shifted.count('transform="translate(6 0)"'), 3)

    def test_rejects_regression_even_with_other_gains(self):
        baseline = [(16, 0, 255, 0, 1), (32, 0, 255, 0, 1)]
        improved = (16, 0, 255, 0, 2)
        for row, reason in [
            ((32, 1, 255, 0, 1), "counter occlusion"),
            ((32, 0, 0, 0, 1), "seam regression"),
            ((32, 0, 255, 1, 1), "glyph clearance regression"),
        ]:
            with self.subTest(reason=reason):
                self.assertEqual(judgment([improved, row], baseline), (f"discard: {reason}", 0))
        self.assertEqual(judgment(baseline, baseline), ("discard: no measured gain", 0))
        self.assertEqual(judgment([improved, baseline[1]], baseline), ("eligible", 1))
