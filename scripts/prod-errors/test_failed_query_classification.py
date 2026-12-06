import unittest

import prod_errors as pe


class FailedQueryClassificationTest(unittest.TestCase):
    def test_failed_user_query_does_not_trigger_checkout_or_stripe_gate(self):
        title = ('Error: Failed query: select "id", "better_auth_user_id", '
                 '"stripe_customer_id", "stripe_subscription_id", "stripe_price_id", ...')
        issue = {"title": title, "culprit": "/app/admin/people"}
        trace = title + "\nCaused by: Connection terminated unexpectedly"

        self.assertIsNone(pe.golden_flow(issue))
        self.assertIsNone(pe.human_gate(issue, trace))

    def test_failed_query_preserves_checkout_route_and_config_error_in_trace(self):
        query = 'Failed query: select "id", "stripe_price_id" from "users"'
        issue = {"title": query, "culprit": "/api/checkout"}

        self.assertEqual(pe.golden_flow(issue), "checkout")
        self.assertIsNone(pe.human_gate(issue, query))
        self.assertEqual(pe.human_gate(issue, query + "\nNo such price"), "stripe-config")
