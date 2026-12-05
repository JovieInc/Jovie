import unittest
from unittest import mock

import prod_errors as pe
from test_prod_errors import FakeLinear


class SentryIntakeTest(unittest.TestCase):
    def test_intake_distinguishes_unavailable_event_from_event_without_exception(self):
        for response, error, expected in (
            ({}, RuntimeError("private upstream error"), "Latest Sentry event could not be retrieved"),
            ({"entries": [{"type": "message", "data": {}}]}, None, "Latest Sentry event has no exception data"),
        ):
            with self.subTest(expected=expected):
                sentry = pe.Sentry.__new__(pe.Sentry)
                sentry.org = "jovie"
                with mock.patch.object(sentry, "_call", return_value=response, side_effect=error):
                    issue = {"id": "7872804607", "title": "jovie-web production error rate (errors/hour)",
                             "userCount": 0, "count": 3}
                    linear = FakeLinear()
                    self.assertEqual(pe.handle_issue(issue, {}, sentry, linear, [], pe.now()), "opened")

                body = linear.created[0]["body"]
                self.assertIn(expected, body)
                self.assertNotIn("private upstream error", body)
