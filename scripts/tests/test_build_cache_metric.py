"""Hermetic tests for the build-cache hit-rate metric (JOV-17651): no gh, no network, own temp state."""
from __future__ import annotations

import json
import sys
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lanes"))
import build_cache_metric as M  # noqa: E402
import throughput_sentinel as S  # noqa: E402

NOW = datetime(2026, 12, 19, 17, 30, tzinfo=timezone.utc).timestamp()
HASH = "d927186ba56bf0dd"
KEY = "Linux-next-build-web-v1-2d46801146b484fea02b7be01a5b48802f8158dcdee3151ee4e6b1aa79f0d06a"


def iso(ago: float) -> str:
    return datetime.fromtimestamp(NOW - ago, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def build_log(requested: str, restored: str | None, turbo_hash: str = HASH, disabled: str = "by flags") -> str:
    ts = "2026-12-19T12:33:01.1646237Z "
    lines = [
        ts + '\x1b[36;1m  echo "turbo-cache: backend=legacy (no Cloudflare credentials)"\x1b[0m',
        ts + "turbo-cache: backend=cloudflare-r2 role=ro signed=no",
        ts + "##[group]Run actions/cache/restore@55cc8345863c7cc4c66a329aec7e433d2d1c52a9",
        ts + "  path: apps/web/.next/cache/turbopack",
        ts + f"  key: {KEY}-{requested}",
        ts + f"  restore-keys: {KEY}-",
    ]
    if restored:
        lines.append(ts + f"Cache restored from key: {KEY}-{restored}")
    else:
        lines.append(ts + f"Cache not found for input keys: {KEY}-{requested}, {KEY}-")
    lines += [ts + f"   \x1b[2m\u2022\x1b[0m Remote caching disabled ({disabled})",
              ts + f"cache miss, executing {turbo_hash}", ts + "Cached:    0 cached, 1 total"]
    return "\n".join(lines)


def job(job_id: int, name: str, ago: float, steps: list[dict] | None = None, conclusion: str = "success") -> dict:
    return {"id": job_id, "name": name, "started_at": iso(ago), "conclusion": conclusion, "steps": steps or []}


def step(name: str, start_ago: float, seconds: float, conclusion: str = "success") -> dict:
    return {"name": name, "started_at": iso(start_ago), "completed_at": iso(start_ago - seconds), "conclusion": conclusion}


class FakeGh:
    """Routes gh api paths to canned JSON or logs and records every call."""

    def __init__(self, runs: dict, jobs: dict, logs: dict, old_gh: bool = False):
        self.runs, self.jobs, self.logs, self.old_gh, self.calls = runs, jobs, logs, old_gh, []

    def __call__(self, args, **_):
        self.calls.append(list(args))
        path = args[1]
        if self.old_gh and "--allow-escape-sequences" in args:
            return SimpleNamespace(returncode=1, stdout="", stderr="unknown flag: --allow-escape-sequences")
        if "/logs" in path:
            job_id = int(path.split("/jobs/")[1].split("/")[0])
            return SimpleNamespace(returncode=0, stdout=self.logs.get(job_id, ""), stderr="")
        if "/runs/" in path and "/jobs" in path:
            run_id = int(path.split("/runs/")[1].split("/")[0])
            return SimpleNamespace(returncode=0, stdout=json.dumps({"jobs": self.jobs.get(run_id, [])}), stderr="")
        for workflow, rows in self.runs.items():
            if f"/workflows/{workflow}/runs" in path:
                return SimpleNamespace(returncode=0, stdout=json.dumps({"workflow_runs": rows}), stderr="")
        return SimpleNamespace(returncode=1, stdout="", stderr=f"unexpected {path}")


def fixture(old_gh: bool = False) -> FakeGh:
    runs = {
        "ci.yml": [{"id": 1, "name": "CI", "event": "merge_group", "conclusion": "success", "created_at": iso(3000)},
                   {"id": 2, "name": "CI", "event": "merge_group", "conclusion": "success", "created_at": iso(2000)}],
        "source-validation.yml": [{"id": 3, "name": "Source Validation", "event": "pull_request",
                                   "conclusion": "success", "created_at": iso(1500)}],
        "next-build-cache-warm.yml": [
            {"id": 4, "name": "Next Build Cache Warm", "event": "push", "conclusion": "success",
             "created_at": iso(5000), "run_started_at": iso(5000), "updated_at": iso(4700)},
            {"id": 5, "name": "Next Build Cache Warm", "event": "push", "conclusion": "success",
             "created_at": iso(4000), "run_started_at": iso(4000), "updated_at": iso(3970)}],
    }
    jobs = {
        1: [job(11, M.BUILD_JOB, 2900, [step(M.BUILD_STEP, 2800, 129)]), job(12, "ci-fast (typecheck)", 2900)],
        2: [job(21, M.BUILD_JOB, 1900, [step(M.BUILD_STEP, 1800, 210)]),
            job(22, M.BUILD_JOB + " retry", 1900, conclusion="skipped")],
        3: [job(31, "Source Validation (types)", 1400), job(32, "Migration Guard", 1400),
            job(33, "Affected Unit Tests (1/8)", 1400, conclusion="skipped")],
        4: [job(41, M.WARM_JOB, 4990, [step(M.WARM_BUILD_STEP, 4900, 203), step(M.WARM_SAVE_STEP, 4690, 20)])],
    }
    logs = {
        11: build_log("2026121917", "2026121917"),
        21: build_log("2026121917", "2026121915", turbo_hash="0123456789abcdef"),
        31: "turbo-cache: backend=cloudflare-r2 role=ro signed=no\n \u2022 Remote caching enabled\nCached:    2 cached, 3 total",
        41: "turbo-cache: backend=legacy (no Cloudflare credentials)\ncache miss, executing " + HASH + "\nCached:    0 cached, 1 total",
    }
    return FakeGh(runs, jobs, logs, old_gh)


class ParseTest(unittest.TestCase):
    def test_turbopack_restore_is_exact_stale_or_miss_from_the_requested_and_restored_keys(self):
        self.assertEqual(M.parse_next_restore(build_log("2026121917", "2026121917")),
                         {"nextRestore": "exact", "nextRestoreAgeH": 0, "nextRestoredHour": "2026121917"})
        self.assertEqual(M.parse_next_restore(build_log("2026121917", "2026121914")),
                         {"nextRestore": "stale", "nextRestoreAgeH": 3, "nextRestoredHour": "2026121914"})
        self.assertEqual(M.parse_next_restore(build_log("2026121917", None))["nextRestore"], "miss")
        self.assertEqual(M.parse_next_restore("no cache step ran")["nextRestore"], None)

    def test_turbo_parse_skips_echoed_shell_and_reads_disable_reason_counts_and_hashes(self):
        turbo = M.parse_turbo(build_log("2026121917", "2026121917"))
        self.assertEqual((turbo["backend"], turbo["role"]), ("cloudflare-r2", "ro"))
        self.assertEqual((turbo["remoteDisabled"], turbo["remoteDisabledReason"]), (True, "by flags"))
        self.assertEqual((turbo["turboCached"], turbo["turboTotal"], turbo["turboHashes"]), (0, 1, [HASH]))


class SampleTest(unittest.TestCase):
    def test_sample_reads_build_turbo_and_warmer_jobs_and_publishes_the_readout(self):
        gh = fixture()
        with tempfile.TemporaryDirectory() as tmp:
            row, error = M.sample(tmp, NOW, run=gh)
            self.assertIsNone(error)
            s = row["last24h"]
            self.assertEqual({k: s["turbopack"][k] for k in ("jobs", "exact", "stale", "miss", "exactRate")},
                             {"jobs": 2, "exact": 1, "stale": 1, "miss": 0, "exactRate": 0.5})
            self.assertEqual(s["turbopack"]["buildP50SByRestore"], {"exact": 129.0, "stale": 210.0, "miss": None})
            self.assertEqual((s["turbopack"]["freshest"], s["turbopack"]["freshestOf"]), (1, 2),
                             "job 21 restored hour 15 after the warmer had saved hour 16")
            self.assertEqual(s["turbo"], {"jobs": 1, "cached": 2, "total": 3, "hitRate": 0.667},
                             "Build + Layout is local-only on purpose and stays out of the Turbo rate")
            self.assertEqual(s["webOutputReuse"], {"jobs": 2, "wouldHit": 1, "wouldHitRate": 0.5})
            self.assertEqual((s["warmer"]["builds"], s["warmer"]["saves"]), (1, 1))
            self.assertEqual(s["remoteDisabledJobs"], 0)
            self.assertEqual(list(row["perDay"]), ["2026-12-19"])
            self.assertIn("Turbopack exact-hour 50% of 2 Build + Layout jobs", M.readout_line(row))
            log_calls = [c for c in gh.calls if c[1].endswith("/logs")]
            self.assertEqual(sorted(int(c[1].split("/jobs/")[1].split("/")[0]) for c in log_calls), [11, 21, 31, 41],
                             "ci-fast, non-turbo, skipped and lookup-only warmer jobs cost no log read")
            self.assertTrue(all("--allow-escape-sequences" in c for c in log_calls))
            self.assertNotIn("rows", M.public(row))

            calls = len(gh.calls)
            M.sample(tmp, NOW + 60, run=gh)
            self.assertEqual(len(gh.calls), calls, "a fresh readout is served from state")
            later, _ = M.sample(tmp, NOW + M.REFRESH_S + 1, run=gh)
            self.assertEqual(len(later["rows"]), len(row["rows"]), "a job already sampled is never read twice")

    def test_old_gh_without_the_escape_flag_falls_back(self):
        gh = fixture(old_gh=True)
        with tempfile.TemporaryDirectory() as tmp:
            row, error = M.sample(tmp, NOW, run=gh)
            self.assertIsNone(error)
            self.assertEqual(row["last24h"]["turbopack"]["jobs"], 2)

    def test_a_failed_sample_keeps_rows_retries_after_the_backoff_and_goes_stale(self):
        with tempfile.TemporaryDirectory() as tmp:
            M.sample(tmp, NOW, run=fixture())
            broken = FakeGh({}, {}, {})
            row, error = M.sample(tmp, NOW + M.REFRESH_S + 1, run=broken)
            self.assertIn("unexpected", error)
            self.assertEqual((row["observedAt"], len(row["rows"])), (NOW, 4))
            calls = len(broken.calls)
            M.sample(tmp, NOW + M.REFRESH_S + 60, run=broken)
            self.assertEqual(len(broken.calls), calls, "retries wait RETRY_S after a failure")
            self.assertEqual(set(M.alerts(row, NOW + M.STALE_S + 1)), {"build-cache-readout-stale"})


class AlertTest(unittest.TestCase):
    def row(self, rows: list[dict], first_ago: float = 2 * M.DAY_S) -> dict:
        return {"firstAttemptedAt": NOW - first_ago, "observedAt": NOW, "lastError": None,
                "last24h": M.summarize(rows, NOW - M.DAY_S, NOW + 1)}

    def builds(self, restore: str, n: int = 3) -> list[dict]:
        return [{"kind": "build", "job": M.BUILD_JOB, "at": NOW - 3600 * (i + 1), "nextRestore": restore,
                 "buildS": 200.0, "backend": "cloudflare-r2", "remoteDisabled": True, "turboHashes": [HASH],
                 "turboCached": 0, "turboTotal": 1} for i in range(n)]

    def turbo(self, cached: int, n: int = 3, disabled: bool = False) -> list[dict]:
        return [{"kind": "turbo", "job": "Source Validation (types)", "runId": 9, "at": NOW - 600 * (i + 1),
                 "backend": "cloudflare-r2", "remoteDisabled": disabled, "remoteDisabledReason": "by flags" if disabled else None,
                 "turboCached": cached, "turboTotal": 4} for i in range(n)]

    def test_zero_exact_hour_restores_for_a_full_day_alarms(self):
        alerts = M.alerts(self.row(self.builds("stale") + self.turbo(1)), NOW)
        self.assertEqual(set(alerts), {"build-cache-turbopack-exact-zero"})
        self.assertIn("0 of 3 sampled Build + Layout jobs", alerts["build-cache-turbopack-exact-zero"])
        self.assertEqual(M.alerts(self.row(self.builds("exact") + self.turbo(1)), NOW), {})

    def test_zero_turbo_hits_alarm_and_build_layout_local_only_never_counts(self):
        self.assertEqual(set(M.alerts(self.row(self.builds("exact") + self.turbo(0)), NOW)), {"build-cache-turbo-zero"})

    def test_remote_selected_but_disabled_alarms_at_once_except_documented_local_only_jobs(self):
        alerts = M.alerts(self.row(self.builds("exact") + self.turbo(1, n=1, disabled=True), first_ago=600), NOW)
        self.assertEqual(set(alerts), {"build-cache-remote-disabled"})
        self.assertIn("Source Validation (types) run 9 (by flags)", alerts["build-cache-remote-disabled"])

    def test_zero_rate_alarms_wait_for_a_full_day_and_enough_jobs(self):
        self.assertEqual(M.alerts(self.row(self.builds("stale") + self.turbo(0), first_ago=3600), NOW), {})
        self.assertEqual(M.alerts(self.row(self.builds("stale", n=2) + self.turbo(0, n=2)), NOW), {})
        self.assertEqual(M.alerts(None, NOW), {})


class SentinelWiringTest(unittest.TestCase):
    def test_sentinel_observes_the_public_readout_and_judge_routes_its_alerts(self):
        with tempfile.TemporaryDirectory() as tmp:
            obs = S.observe(Path(tmp), NOW, [], {}, run=fixture(), fetch_remote=False)
            self.assertIsNone(obs["buildCaches"], "self-test hosts never sample")
            row, _ = M.sample(tmp, NOW, run=fixture())
            stale = {"now": NOW + M.STALE_S + 1, "sentinel": {"buildCaches": M.public(row)}}
            self.assertIn("build-cache-readout-stale", S.judge(stale))


if __name__ == "__main__":
    unittest.main()
