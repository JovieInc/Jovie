"""Python API client adapters against the fake provider: GitHub, Linear, legacy bridges, gh, status."""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))

from apiclient import __main__ as cli  # noqa: E402
from apiclient.client import ApiClient, ApiError  # noqa: E402
from apiclient.fake import FakeClock, FakeProvider  # noqa: E402
from apiclient.gh import gh_shape, run_gh, split_included  # noqa: E402
from apiclient.github import GitHubClient, pull_request_field  # noqa: E402
from apiclient.legacy import GithubBudgetHooks  # noqa: E402
from apiclient.linear import LinearClient, issue_field, linear_scope  # noqa: E402
from apiclient.policy import credential_state  # noqa: E402
from apiclient.store import FileLedgerStore, MemoryLedgerStore  # noqa: E402

GH = "https://api.github.com"


def quiet(_event):
    return None


class Harness:
    def __init__(self, style="github", store=None, clock=None, **extra):
        self.clock = clock or FakeClock()
        self.fake = FakeProvider(style, self.clock)
        self.events = []
        provider = {"github": "github", "linear": "linear"}.get(style, "vercel")
        self.store = store or MemoryLedgerStore()
        self.client = ApiClient(provider, "cred-a", store=self.store, transport=self.fake, now=self.clock.read,
                                sleep=self.clock.sleep, random=lambda: 0.5, log=self.events.append, **extra)


def tmp(test: unittest.TestCase) -> Path:
    path = Path(tempfile.mkdtemp(prefix="apiclient-"))
    test.addCleanup(shutil.rmtree, path, True)
    return path


class AdapterTest(unittest.TestCase):
    def github(self, handler=None, **extra):
        clock = FakeClock()
        fake = FakeProvider("github", clock, handler=handler)
        client = GitHubClient("t", credential="app-installation:1", store=MemoryLedgerStore(), transport=fake,
                              now=clock.read, sleep=clock.sleep, log=quiet, **extra)
        return clock, fake, client

    def test_github_batches_pr_reads_in_chunks_of_50(self):
        def handler(req):
            aliases = [a.split(":")[0][1:] for a in json.loads(req["body"])["query"].split() if a.startswith("k")]
            return {"body": {"data": {f"k{j}": None if j == "0" else {"n": int(j)} for j in aliases}}}

        _, fake, gh = self.github(handler)
        prs = gh.batch([str(i + 1) for i in range(120)], pull_request_field("JovieInc", "Jovie", "number"))
        self.assertEqual((len(fake.calls), len(prs)), (3, 120))
        self.assertIsNone(prs["1"])

    def test_named_installation_defers_direct_http_without_durable_admission(self):
        clock = FakeClock()
        store = FileLedgerStore(tmp(self), now=clock.read, lock_timeout_ms=0)
        credential = "app-installation:123"
        store.transact("github", lambda ledger: credential_state(ledger, credential, clock.now)["buckets"].update(
            core={"limit": 5000, "remaining": 1, "resetAt": clock.now + 60000, "observedAt": clock.now}))
        lock = store.dir / "github.lock.d"
        lock.mkdir()
        (lock / "owner").write_text("other-process")
        fake = FakeProvider("github", clock)
        github = GitHubClient("rotated-token", credential=credential, store=store, transport=fake, now=clock.read)

        with self.assertRaisesRegex(ApiError, "ledger-admission-unpersisted") as error:
            github.rest("GET", "/repos/o/r/pulls", priority="repair", max_wait_ms=0)
        self.assertEqual((error.exception.exit_code, error.exception.retry_at), (75, clock.now + 1000))
        self.assertEqual(fake.calls, [])
        self.assertEqual((lock / "owner").read_text(), "other-process")
        self.assertEqual(store.read("github")["credentials"][credential]["buckets"]["core"]["remaining"], 1)

    def test_github_paginates_and_reuses_etags(self):
        def handler(req):
            page = int((req["query"].split("page=") + ["1"])[1] or 1)
            headers = {"link": f'<{GH}/repos/o/r/pulls?page={page + 1}>; rel="next"'} if page < 2 else {}
            return {"body": [{"page": page}], "headers": headers}

        _, fake, gh = self.github(handler)
        self.assertEqual(gh.paginate("repos/o/r/pulls"), [{"page": 1}, {"page": 2}])
        gh.paginate("repos/o/r/pulls", priority="poll")
        self.assertEqual([c["status"] for c in fake.calls], [200, 200, 304, 304])

    def test_github_budget_file_is_read_and_written(self):
        root = tmp(self)
        clock = FakeClock()
        path = root / "github-budget.json"
        path.write_text(json.dumps({"remaining": 100, "resetAt": clock.now // 1000 + 600, "observedAt": clock.now / 1000}))
        fake = FakeProvider("github", clock)
        gh = GitHubClient("t", store=MemoryLedgerStore(), transport=fake, now=clock.read, sleep=clock.sleep,
                          log=quiet, hooks=GithubBudgetHooks(root))
        with self.assertRaises(ApiError):
            gh.graphql("{ a }", priority="poll")
        self.assertEqual(fake.calls, [])
        gh.graphql("{ a }", priority="merge")
        written = json.loads(path.read_text())
        self.assertEqual(written["remaining"], fake.budget("graphql")["remaining"])
        self.assertEqual(written["resetAt"], fake.budget("graphql")["resetAt"] // 1000)

    def linear(self, root, handler=None):
        clock = FakeClock()
        fake = FakeProvider("linear", clock, handler=handler)
        n = [0]

        def authorization(rejected=None):
            n[0] += 1
            return f"Bearer {n[0]}"

        client = LinearClient("linear-app:client-1", authorization, legacy_state_root=root, store=MemoryLedgerStore(),
                              transport=fake, now=clock.read, sleep=clock.sleep, log=quiet)
        return clock, fake, client

    def test_linear_publishes_cooldown_and_budget_projection(self):
        root = tmp(self)
        _, fake, client = self.linear(root)
        client.graphql("{ viewer { id } }")
        snapshot = json.loads((root / "api-budget.json").read_text())
        self.assertEqual((snapshot["schema"], snapshot["limit"]), (1, 5000))
        self.assertEqual(snapshot["dimensions"]["complexity"]["limit"], 3_000_000)
        fake.set_remaining("requests", 0)
        with self.assertRaises(ApiError):
            client.graphql("{ viewer { id } }", max_wait_ms=0)
        records = os.listdir(root / "linear-cooldown" / linear_scope("linear-app:client-1"))
        self.assertEqual(len(records), 1)

    def test_linear_honors_foreign_cooldown_without_network(self):
        root = tmp(self)
        clock, fake, client = self.linear(root)
        directory = root / "linear-cooldown" / client.scope
        directory.mkdir(parents=True)
        (directory / f"{clock.now + 60_000}-00000000-0000-0000-0000-000000000000.json").write_text('{"schema":1}')
        with self.assertRaises(ApiError):
            client.graphql("{ a }", priority="poll")
        with self.assertRaises(ApiError) as caught:
            client.graphql("{ a }", max_wait_ms=0)
        self.assertEqual(caught.exception.kind, "budget")
        self.assertEqual(fake.calls, [])

    def test_linear_reminted_after_401_and_batches(self):
        def handler(req):
            if req["headers"].get("authorization") == "Bearer 1":
                return {"status": 401, "body": {"errors": [{"message": "expired"}]}}
            count = json.loads(req["body"])["query"].count(": issue(")
            return {"body": {"data": {f"k{j}": {"identifier": f"JOV-{j}"} for j in range(count)}}}

        _, fake, client = self.linear(tmp(self), handler)
        issues = client.batch(["JOV-1", "JOV-2", "JOV-1"], issue_field("identifier"))
        self.assertEqual(len(issues), 2)
        self.assertEqual(len(fake.calls), 2)

    def test_lanes_scope_matches(self):
        import hashlib
        expected = hashlib.sha256(b"https://api.linear.app/graphql\0lin_key").hexdigest()
        self.assertEqual(linear_scope("lin_key"), expected)


class GhTest(unittest.TestCase):
    LOG_ARGS = ["run", "view", "--repo", "o/r", "--job", "12", "--attempt", "2", "--log"]

    def test_free_probe_preserves_the_full_secondary_backoff_at_core_zero(self):
        for reset_seconds, retry_seconds in ((120, 60), (60, 120)):
            with self.subTest(reset_seconds=reset_seconds, retry_seconds=retry_seconds):
                clock, store, calls = FakeClock(), MemoryLedgerStore(), []
                started = clock.now
                reset = started // 1000 + reset_seconds

                def transport(args, env):
                    calls.append(args)
                    if len(calls) == 1:
                        return 1, (f"HTTP/2.0 403 Forbidden\nX-Ratelimit-Limit: 5000\n"
                                   f"X-Ratelimit-Remaining: 0\nX-Ratelimit-Reset: {reset}\n"
                                   f"Retry-After: {retry_seconds}\n\n"
                                   '{"message":"You have exceeded a secondary rate limit"}'), ""
                    return 0, ("HTTP/2.0 200 OK\nX-Ratelimit-Limit: 5000\n"
                               f"X-Ratelimit-Remaining: 0\nX-Ratelimit-Reset: {clock.now // 1000 + 900}\n\n{{}}"), ""

                options = dict(priority="poll", store=store, credential="free-probe", run=transport,
                               now=clock.read, sleep=clock.sleep, log=quiet, max_wait_ms=0)
                self.assertEqual(run_gh(["api", "rate_limit"], **options)["code"], 75)
                self.assertEqual(run_gh(["api", "rate_limit"], **options)["code"], 75)
                self.assertEqual(len(calls), 1)
                clock.now = started + max(reset_seconds, retry_seconds) * 1000 - 1
                self.assertEqual(run_gh(["api", "rate_limit"], **options)["code"], 75)
                self.assertEqual(len(calls), 1)
                clock.now += 1
                self.assertEqual(run_gh(["api", "rate_limit"], **options)["code"], 0)
                self.assertEqual(len(calls), 2)
                self.assertEqual(run_gh(["api", "repos/o/r"], **options)["code"], 75)
                self.assertEqual(len(calls), 2)

    def test_only_safe_github_quota_reads_are_primary_free(self):
        for target in ("rate_limit", "/rate_limit", "https://api.github.com/rate_limit"):
            self.assertEqual(gh_shape(["api", target]).get("cost"), 0)
        for suffix in (["-XPOST"], ["--method=POST"], ["-ffield=x"], ["-Ffield=x"],
                       ["--field=field=x"], ["--raw-field=field=x"], ["--input=body.json"],
                       ["--hostname", "example.com"], ["--hostname=example.com"]):
            with self.subTest(suffix=suffix):
                self.assertNotEqual(gh_shape(["api", "rate_limit", *suffix]).get("cost"), 0)

    def test_quota_free_refresh_observes_only_the_active_credential(self):
        clock, store = FakeClock(), MemoryLedgerStore()
        reset = clock.now + 60000
        def seed(ledger):
            credential_state(ledger, "c", clock.now)["buckets"]["core"] = {
                "limit": 5000, "remaining": 0, "resetAt": reset, "observedAt": clock.now}
            credential_state(ledger, "other-installation", clock.now)["buckets"]["core"] = {
                "limit": 5000, "remaining": 123, "resetAt": reset, "observedAt": clock.now}
        store.transact("github", seed)
        payload = {"resources": {name: {"limit": 5000, "remaining": remaining, "reset": reset // 1000}
                                  for name, remaining in (("core", 0), ("graphql", 37), ("search", 9))}}
        result = run_gh(["api", "rate_limit"], priority="report", store=store, credential="c",
                        now=clock.read, max_wait_ms=0, log=quiet,
                        run=lambda args, env: (0, json.dumps(payload), ""))
        self.assertEqual(result["code"], 0)
        states = store.read("github")["credentials"]
        self.assertEqual({name: row["remaining"] for name, row in states["c"]["buckets"].items()},
                         {"core": 0, "graphql": 37, "search": 9})
        self.assertEqual(states["other-installation"]["buckets"]["core"]["remaining"], 123)
        self.assertEqual(gh_shape(["api", "-X", "GET", "/rate_limit"])["cost"], 0)
        for args in (["api", "rate_limit", "-f", "x=y"], ["api", "-X", "POST", "rate_limit"],
                     ["api", "repos/o/r/rate_limit"], ["api", "https://untrusted.test/rate_limit"]):
            self.assertNotEqual(gh_shape(args).get("cost"), 0)

    def test_concurrent_responses_do_not_restore_another_admission_debit(self):
        for order in ((0, 1), (1, 0)):
            with self.subTest(order=order):
                clock, root = FakeClock(), tmp(self)
                store = FileLedgerStore(root, now=clock.read)
                reset = clock.now + 60000
                store.transact("github", lambda ledger: credential_state(ledger, "c", clock.now)["buckets"].update(
                    core={"limit": None, "remaining": 2, "resetAt": reset, "observedAt": clock.now}))
                entered, releases = [threading.Event() for _ in range(2)], [threading.Event() for _ in range(2)]
                results = [None, None]
                def request(index):
                    def transport(args, env):
                        entered[index].set()
                        self.assertTrue(releases[index].wait(5))
                        return 0, (f"HTTP/2.0 200 OK\nX-Ratelimit-Remaining: {1-index}\n"
                                   f"X-Ratelimit-Reset: {reset // 1000}\n\n[]"), ""
                    results[index] = run_gh(["api", "repos/o/r/pulls"], priority="repair", store=store,
                                            credential="c", run=transport, now=clock.read, log=quiet, max_wait_ms=0)
                threads = [threading.Thread(target=request, args=(i,)) for i in range(2)]
                for index in range(2):
                    threads[index].start()
                    self.assertTrue(entered[index].wait(5))
                try:
                    releases[order[0]].set()
                    threads[order[0]].join(5)
                    denied = run_gh(["api", "repos/o/r/pulls"], priority="repair", store=store,
                                    credential="c", now=clock.read, log=quiet, max_wait_ms=0,
                                    run=lambda args, env: self.fail("reserved quota spent twice"))
                    self.assertEqual(denied["code"], 75)
                finally:
                    releases[order[1]].set()
                    for thread in threads:
                        thread.join(5)
                self.assertEqual([result["code"] for result in results], [0, 0])
                self.assertEqual(store.read("github")["credentials"]["c"]["buckets"]["core"]["remaining"], 0)
                clock.now = reset
                refreshed = run_gh(["api", "rate_limit"], store=store, credential="c", now=clock.read,
                                   log=quiet, max_wait_ms=0, run=lambda args, env: (0, json.dumps({"resources": {
                                       "core": {"limit": 5000, "remaining": 5000, "reset": reset // 1000 + 3600}}}), ""))
                self.assertEqual(refreshed["code"], 0)
                self.assertEqual(store.read("github")["credentials"]["c"]["buckets"]["core"]["remaining"], 5000)

    def test_unpersisted_admission_does_not_call_transport(self):
        clock, root = FakeClock(), tmp(self)
        store = FileLedgerStore(root, now=clock.read, lock_timeout_ms=0)
        store.transact("github", lambda ledger: credential_state(ledger, "c", clock.now)["buckets"].update(
            core={"limit": None, "remaining": 2, "resetAt": clock.now + 60000, "observedAt": clock.now}))
        lock = store.dir / "github.lock.d"
        lock.mkdir()
        (lock / "owner").write_text("other-process")
        result = run_gh(["api", "repos/o/r/pulls"], store=store, credential="c", log=quiet, now=clock.read,
                        run=lambda args, env: self.fail("transport must wait for durable admission"))
        self.assertEqual((result["code"], result["deferred"]), (75, True))
        self.assertEqual(store.read("github")["credentials"]["c"]["buckets"]["core"]["remaining"], 2)
        self.assertEqual((lock / "owner").read_text(), "other-process")

    def test_refresh_prefers_headers_and_ignores_malformed_resource_evidence(self):
        clock, store = FakeClock(), MemoryLedgerStore()
        reset = clock.now // 1000 + 60
        body = json.dumps({"resources": {"core": {"limit": 100, "remaining": 90, "reset": reset},
                                        "graphql": {"limit": 100, "remaining": True, "reset": reset},
                                        "search": {"limit": 100, "remaining": 101, "reset": reset}}})
        result = run_gh(["api", "rate_limit"], store=store, credential="c", now=clock.read, log=quiet,
                        run=lambda args, env: (0, f"HTTP/2.0 200 OK\nX-Ratelimit-Limit: 100\n"
                                                   f"X-Ratelimit-Remaining: 0\nX-Ratelimit-Reset: {reset}\n\n{body}", ""))
        self.assertEqual(result["code"], 0)
        buckets = store.read("github")["credentials"]["c"]["buckets"]
        self.assertEqual(list(buckets), ["core"])
        self.assertEqual(buckets["core"]["remaining"], 0)

    def test_safe_job_log_shape_is_bounded_and_costed_as_rest(self):
        expected = {"resource": "core", "write": False, "idempotent": True, "cost": 5}
        self.assertEqual(gh_shape(self.LOG_ARGS), expected)
        self.assertEqual(gh_shape(self.LOG_ARGS[:2] + self.LOG_ARGS[4:]), expected)
        for args in (self.LOG_ARGS[:-1], [*self.LOG_ARGS, "--log-failed"],
                     [*self.LOG_ARGS[:5], "0", *self.LOG_ARGS[6:]],
                     [*self.LOG_ARGS[:7], "-1", "--log"], ["run", "view", "12", "--log"]):
            with self.subTest(args=args):
                self.assertNotIn("cost", gh_shape(args))

    def test_bounded_per_job_full_and_failed_logs_use_rest_core(self):
        expected = {"resource": "core", "write": False, "idempotent": True, "cost": 5}
        for log_flag in ("--log", "--log-failed"):
            for attempt in ([], ["--attempt", "2"]):
                args = ["run", "view", "--job", "12", *attempt, log_flag]
                for argv in (args, [*args[:2], "--repo", "o/r", *args[2:]]):
                    with self.subTest(args=argv):
                        self.assertEqual(gh_shape(argv), expected)
        for args in (
            ["run", "view", "--repo", "o/r", "--job", "0", "--log-failed"],
            ["run", "view", "--repo", "o/r", "--job", "-1", "--log-failed"],
            ["run", "view", "--job", "12", "--attempt", "0", "--log-failed"],
            ["run", "view", "--job", "12", "--attempt", "--log-failed"],
            ["run", "view", "--job", "12", "--log", "--log-failed"],
            ["run", "view", "--repo", "invalid", "--job", "12", "--log-failed"],
            ["run", "view", "12", "--log-failed"],
            ["run", "view", "--job", "12"],
            ["pr", "view", "12"],
        ):
            with self.subTest(args=args):
                self.assertEqual(gh_shape(args), {"resource": "graphql", "write": False, "idempotent": True})

    def test_failed_job_logs_obey_core_independently_of_graphql_budget(self):
        args = ["run", "view", "--repo", "o/r", "--job", "12", "--log-failed"]
        for core, graphql, expected_calls in ((5, 0, 1), (4, 100, 0), (0, 100, 0)):
            with self.subTest(core=core, graphql=graphql):
                clock, store, calls = FakeClock(), MemoryLedgerStore(), []
                def seed(ledger):
                    state = credential_state(ledger, "c", clock.now)
                    for resource, remaining in (("core", core), ("graphql", graphql)):
                        state["buckets"][resource] = {"limit": None, "remaining": remaining,
                                                       "resetAt": clock.now + 60000, "observedAt": clock.now}
                store.transact("github", seed)
                def execute(argv, env):
                    calls.append(argv)
                    return 0, "failed job log", ""
                result = run_gh(args, priority="repair", store=store, credential="c", run=execute,
                                now=clock.read, sleep=clock.sleep, random=lambda: 0, log=quiet,
                                max_attempts=1, max_wait_ms=0)
                self.assertEqual(calls, [args] if expected_calls else [])
                self.assertEqual(result["code"], 0 if expected_calls else 75)
                self.assertEqual(result["deferred"], not expected_calls)
                self.assertEqual(clock.now, FakeClock().now, "admission never waits")
                remaining = store.transact("github", lambda ledger: {
                    resource: ledger["credentials"]["c"]["buckets"][resource]["remaining"]
                    for resource in ("core", "graphql")})
                self.assertEqual(remaining, {"core": core - expected_calls * 5, "graphql": graphql})

    def test_safe_job_log_reserves_five_core_reads_before_execution(self):
        for remaining, expected_calls in ((4, 0), (5, 1)):
            with self.subTest(remaining=remaining):
                clock, store, calls = FakeClock(), MemoryLedgerStore(), []
                def seed(ledger):
                    state = credential_state(ledger, "c", clock.now)
                    state["buckets"]["core"] = {"limit": None, "remaining": remaining,
                                                   "resetAt": clock.now + 60000, "observedAt": clock.now}
                store.transact("github", seed)
                def execute(args, env):
                    calls.append(args)
                    return 0, "safe log", ""
                result = run_gh(self.LOG_ARGS, priority="repair", store=store, credential="c", run=execute,
                                now=clock.read, sleep=clock.sleep, log=quiet, max_attempts=1, max_wait_ms=0)
                self.assertEqual(len(calls), expected_calls)
                self.assertEqual(result["code"], 0 if expected_calls else 75)
                self.assertEqual(clock.now, FakeClock().now, "admission never waits")
                if calls:
                    self.assertEqual(calls, [self.LOG_ARGS])
                    self.assertEqual(store.transact("github", lambda ledger:
                                     ledger["credentials"]["c"]["buckets"]["core"]["remaining"]), 0)

    def test_shape_and_include_parsing(self):
        self.assertEqual(gh_shape(["api", "repos/o/r/pulls"]), {"resource": "core", "write": False, "idempotent": True})
        self.assertTrue(gh_shape(["api", "-X", "PATCH", "repos/o/r/pulls/1", "-f", "state=closed"])["write"])
        self.assertTrue(gh_shape(["api", "repos/o/r/issues/1/comments", "-f", "body=x"])["write"])
        self.assertEqual(gh_shape(["api", "-X", "GET", "search/issues", "-f", "q=x"])["resource"], "search")
        self.assertTrue(gh_shape(["api", "graphql", "-f", "query=mutation { x }"])["write"])
        self.assertFalse(gh_shape(["pr", "list"])["write"])
        self.assertTrue(gh_shape(["pr", "merge", "1"])["write"])
        self.assertEqual(split_included('HTTP/2.0 200 OK\nX-Ratelimit-Remaining: 7\n\n{"a":1}'),
                         ({"x-ratelimit-remaining": "7"}, '{"a":1}'))
        self.assertIsNone(split_included('{"a":1}'))

    def test_secondary_retry_then_poll_deferred_below_reserve(self):
        clock = FakeClock()
        start = clock.now
        replies = [(1, "", "gh: You have exceeded a secondary rate limit (HTTP 403)"),
                   (0, f"HTTP/2.0 200 OK\nX-Ratelimit-Limit: 1000\nX-Ratelimit-Remaining: 200\n"
                       f"X-Ratelimit-Reset: {clock.now // 1000 + 900}\nX-Ratelimit-Resource: core\n\n[]", "")]
        seen = []

        def run(args, env):
            seen.append(args)
            return replies.pop(0) if replies else (0, "[]", "")

        base = dict(store=MemoryLedgerStore(), credential="c", run=run, now=clock.read, sleep=clock.sleep,
                    random=lambda: 0, log=quiet)
        first = run_gh(["api", "repos/o/r/pulls"], priority="merge", **base)
        self.assertEqual((first["code"], first["stdout"], first["deferred"]), (0, "[]", False))
        self.assertEqual(seen[0][:2], ["api", "--include"])
        self.assertGreaterEqual(clock.now - start, 60_000)
        poll = run_gh(["api", "repos/o/r/pulls"], priority="poll", **base)
        self.assertEqual((poll["code"], poll["deferred"]), (75, True))

    def test_real_failures_pass_through_once(self):
        calls = []

        def run(args, env):
            calls.append(args)
            return 1, "", "GraphQL: Could not resolve to a PullRequest with the number of 9."

        clock = FakeClock()
        result = run_gh(["pr", "view", "9"], store=MemoryLedgerStore(), credential="c", run=run, now=clock.read,
                        sleep=clock.sleep, log=quiet)
        self.assertEqual((result["code"], result["deferred"], len(calls)), (1, False, 1))


class StatusTest(unittest.TestCase):
    def test_summary_and_cross_language_read(self):
        root = tmp(self)
        clock = FakeClock(int(time.time() * 1000))
        h = Harness(store=FileLedgerStore(root, clock.read), clock=clock)
        h.client.request(f"{GH}/repos/o/r")
        summary = cli.status(h.store, clock.now)
        cred = summary["providers"]["github"]["credentials"]["cred-a"]
        self.assertEqual(cred["buckets"]["core"]["remaining"], 4999)
        self.assertEqual(cred["breaker"], {"state": "closed", "openUntil": None, "reason": ""})
        self.assertEqual(cred["usage"]["default"]["attempts"], 1)
        self.assertIn("github cred-a breaker=closed core 4999/5000", cli.text(summary))
        cli_ts = ROOT / "packages/api-client/cli.ts"
        if not shutil.which("node") or not cli_ts.exists():
            self.skipTest("node or the TS client is unavailable")
        out = subprocess.run(["node", str(cli_ts), "status", "--json"],
                             env={**os.environ, "JOVIE_API_STATE_DIR": str(root)}, capture_output=True, text=True,
                             check=True)
        from_ts = json.loads(out.stdout)["providers"]["github"]["credentials"]["cred-a"]
        self.assertEqual(from_ts["buckets"], cred["buckets"])
        self.assertEqual(from_ts["usage"], cred["usage"])

    def test_cli_usage_errors(self):
        self.assertEqual(cli.main(["bogus"]), 2)
        self.assertEqual(cli.main(["gh", "--priority", "urgent", "--", "pr", "list"]), 2)


if __name__ == "__main__":
    unittest.main()
