"""Alert routing: an alert about an existing Linear issue must not file a second issue.

Dec 5 backlog triage closed 13 `[prod-errors] claim-expired` issues that each duplicated the
source issue they named. claim-expired, claim-parked, human-gate, checkout and reopened alerts
now pass `about=` and are journaled and relayed only."""
import tempfile
import unittest
from pathlib import Path

import prod_errors as pe


class RecordingLinear:
    def __init__(self):
        self.created = []

    def find_by_label(self, name, open_only=False):
        return next((c for c in self.created if name in c), None)

    def create(self, title, body, labels, priority):
        self.created.append(labels)
        return f"JOV-{len(self.created)}"


class AlertRoutingTest(unittest.TestCase):
    def setUp(self):
        self.dir, self.l = Path(tempfile.mkdtemp()), RecordingLinear()

    def test_alert_about_an_issue_files_no_second_issue_but_is_still_journaled(self):
        for _ in range(3):
            pe.alert("claim-expired", "No PR for Sentry 7 (JOV-42) within claim window.", False, self.l, self.dir,
                     about="JOV-42")
        self.assertEqual(self.l.created, [])
        self.assertEqual(len((self.dir / "alerts.jsonl").read_text().splitlines()), 3)

    def test_alert_without_a_source_issue_still_files_exactly_one(self):
        for _ in range(2):
            pe.alert("missed-run", "ci has not completed a run on main within 2x its schedule.", False, self.l,
                     self.dir)
        self.assertEqual(len(self.l.created), 1)

    def test_every_alert_that_names_an_issue_passes_it(self):
        here = Path(pe.__file__).parent
        src = (here / "prod_errors.py").read_text() + (here / "claim_parking.py").read_text()
        for kind in ("claim-expired", "claim-parked", "human-gate", "checkout", "reopened"):
            call = src[src.index(f'alert("{kind}"'):]
            self.assertIn("about=", call[:call.index("\n\n") if "\n\n" in call else 400][:400], kind)


if __name__ == "__main__":
    unittest.main()
