"""Build-cache hit-rate metric and fail-loud alerts (JOV-17651, Tim 2026-12-19).

Tim: "we spin up these solutions and then we don't actually verify that they're set up correctly or
they're working... Then we shouldn't get to call it done." A cache counts as shipped only once this
readout shows it working. The throughput sentinel refreshes it (no new loop) and routes its alerts
through the doctor's Tracker; "python3 scripts/lanes/build_cache_metric.py --refresh" prints it anywhere.

Per sampled job (merge-group Build + Layout, Source Validation turbo jobs, and the warmer's builds):
  Turbopack compile cache   Build + Layout restore of apps/web/.next/cache/turbopack: exact (this
                            hour's key, written by next-build-cache-warm.yml), stale (an older hour)
                            or miss, plus the "Build exact combined head" step seconds.
  Turbo task cache          "Cached: n cached, m total" for jobs that selected the R2 remote cache
                            (LOCAL_ONLY jobs are excluded on purpose).
  Web output reuse (shadow) the @jovie/web build task hash of each Build + Layout job against the
                            hashes the warmer compiled before it: how often replaying a trusted-main
                            build would have skipped the compile. The R2 Worker cannot store the
                            ~260 MB artifact (100 MB request limit), so this measures the payoff
                            before anyone adds a transport.

Alerts (stable key -> one line with evidence):
  build-cache-turbopack-exact-zero  >= 3 Build + Layout jobs in 24 h and none restored this hour's key
  build-cache-turbo-zero            >= 3 R2-backed turbo jobs in 24 h and zero tasks replayed from cache
  build-cache-remote-disabled       a job selected the R2 backend but turbo logged "Remote caching disabled"
  build-cache-readout-stale         the sampler has not produced a readout for 3 h (it is failing)
Zero-rate alerts wait until the metric has observed a full 24 h.

api-budget: github-app-core 28/hr - one refresh per REFRESH_S: three runs pages, <=10 jobs pages, <=12 job logs
"""
from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from throughput_sentinel import _budgeted_gh, _pct  # noqa: E402  (one nearest-rank helper and gh client)

REPO = "JovieInc/Jovie"
STATE_FILE = "build-cache-metric.json"
DEFAULT_STATE = Path.home() / ".local/state/jovie-lanes"
SCHEMA = "jovie-build-cache-metric/v1"
REFRESH_S = 3600
RETRY_S = 900
STALE_S = 3 * 3600
DAY_S = 24 * 3600
KEEP_S = 7 * DAY_S
ALERT_MIN_JOBS = 3
BUILD_RUNS = 6
TURBO_RUNS = 2
MAX_TURBO_LOGS = 4
WARM_RUNS = 2
# A warmer run that compiled takes ~4 min; a lookup-only exit finishes well under this.
WARM_MIN_S = 150
BUILD_JOB = "Build + Layout (combined)"
BUILD_STEP = "Build exact combined head"
WARM_JOB = "Warm Next build cache"
WARM_BUILD_STEP = "Build web for cache"
WARM_SAVE_STEP = "Save Next build cache (trusted main only)"
WARM_WORKFLOW = "next-build-cache-warm.yml"
# Source Validation jobs that run turbo against the R2 cache (ci-fast reuses same-tree verdicts instead).
TURBO_JOB_RE = re.compile(r"^(Source Validation \(|Exact-head Coverage|Affected Unit Tests)")
# Jobs that run turbo local-only on purpose, and why. "Remote caching disabled" anywhere else alarms.
LOCAL_ONLY = {
    BUILD_JOB: "its @jovie/web build artifact (~260 MB) exceeds the R2 Worker's 100 MB request limit "
               "(infra/turbo-cache/README.md)",
}

ANSI_RE = re.compile(r"\x1b\[[0-9;]*[A-Za-z]")
CACHED_RE = re.compile(r"Cached:\s+(\d+) cached, (\d+) total")
BACKEND_RE = re.compile(r"turbo-cache: backend=(\S+)(?: role=(\S+))?")
REMOTE_DISABLED_RE = re.compile(r"Remote caching disabled(?: \(([^)]*)\))?")
TURBO_HASH_RE = re.compile(r"cache (?:miss|hit|bypass)\b[^\n]*?\b([0-9a-f]{16})\b")
NEXT_KEY = r"(\S+-next-build-web-v1-[0-9a-f]+-(\d{10}))"
NEXT_REQUESTED_RE = re.compile(r"\skey: " + NEXT_KEY + r"\s*$", re.M)
NEXT_RESTORED_RE = re.compile(r"Cache restored from key: " + NEXT_KEY)
NEXT_MISS_RE = re.compile(r"Cache not found for input keys: \S*-next-build-web-v1-")


def _epoch(value) -> float | None:
    try:
        return datetime.strptime(str(value)[:19], "%Y-%m-%dT%H:%M:%S").replace(tzinfo=timezone.utc).timestamp()
    except ValueError:
        return None


def _iso(epoch: float) -> str:
    return datetime.fromtimestamp(epoch, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _hour_epoch(stamp: str) -> float:
    return datetime.strptime(stamp, "%Y%m%d%H").replace(tzinfo=timezone.utc).timestamp()


def parse_turbo(log: str) -> dict:
    """Turbo backend, remote-disabled flag, cached/total and task hashes from one job log."""
    text = ANSI_RE.sub("", str(log or ""))
    backend = role = None
    for line in text.splitlines():
        # The composite's shell is echoed before it runs; only real output counts.
        if "echo " in line and "turbo-cache:" in line:
            continue
        match = BACKEND_RE.search(line)
        if match:
            backend, role = match.group(1), match.group(2)
    cached = total = 0
    for match in CACHED_RE.finditer(text):
        cached += int(match.group(1))
        total += int(match.group(2))
    disabled = REMOTE_DISABLED_RE.search(text)
    return {"backend": backend, "role": role, "remoteDisabled": bool(disabled),
            "remoteDisabledReason": (disabled.group(1) if disabled else None),
            "turboCached": cached, "turboTotal": total,
            "turboHashes": list(dict.fromkeys(TURBO_HASH_RE.findall(text)))}


def parse_next_restore(log: str) -> dict:
    """Turbopack compile-cache restore in a Build + Layout log: exact, stale (with age) or miss."""
    text = ANSI_RE.sub("", str(log or ""))
    requested = NEXT_REQUESTED_RE.search(text)
    restored = NEXT_RESTORED_RE.search(text)
    if restored:
        exact = bool(requested) and restored.group(1) == requested.group(1)
        age = None
        if requested:
            age = round((_hour_epoch(requested.group(2)) - _hour_epoch(restored.group(2))) / 3600)
        return {"nextRestore": "exact" if exact else "stale", "nextRestoreAgeH": 0 if exact else age,
                "nextRestoredHour": restored.group(2)}
    if NEXT_MISS_RE.search(text):
        return {"nextRestore": "miss", "nextRestoreAgeH": None, "nextRestoredHour": None}
    return {"nextRestore": None, "nextRestoreAgeH": None, "nextRestoredHour": None}


def _step(job: dict, name: str) -> dict:
    return next((s for s in job.get("steps") or [] if s.get("name") == name), {})


def _step_seconds(job: dict, name: str) -> float | None:
    step = _step(job, name)
    start, end = _epoch(step.get("started_at")), _epoch(step.get("completed_at"))
    return round(end - start, 1) if start is not None and end is not None and end >= start else None


def job_row(run_row: dict, job: dict, log: str) -> dict:
    name = str(job.get("name") or "")
    kind = "build" if name == BUILD_JOB else "warm" if name == WARM_JOB else "turbo"
    turbo = parse_turbo(log)
    row = {"kind": kind, "jobId": job.get("id"), "runId": run_row.get("id"), "job": name,
           "workflow": run_row.get("name"), "event": run_row.get("event"),
           "at": _epoch(job.get("started_at")) or _epoch(run_row.get("created_at")),
           "conclusion": job.get("conclusion"), **turbo}
    if kind == "turbo":
        row.pop("turboHashes")
    if kind == "build":
        row.update(parse_next_restore(log))
        row["buildS"] = _step_seconds(job, BUILD_STEP)
    if kind == "warm":
        row["buildS"] = _step_seconds(job, WARM_BUILD_STEP)
        save = _step(job, WARM_SAVE_STEP)
        row["saved"] = save.get("conclusion") == "success"
        row["savedAt"] = _epoch(save.get("completed_at")) if row["saved"] else None
    return row


def _gh_json(run, path: str):
    result = run(["api", path], capture_output=True, text=True, timeout=60)
    if result.returncode != 0:
        raise RuntimeError((result.stderr or result.stdout or f"exit {result.returncode}").strip()[-160:])
    return json.loads(result.stdout)


def job_log(run, repo: str, job_id) -> str:
    """One job's plain-text log. gh >= 2.106 refuses to print logs carrying ANSI colour codes
    (exit 1) unless --allow-escape-sequences is passed; older gh rejects that flag."""
    path = f"repos/{repo}/actions/jobs/{job_id}/logs"
    result = run(["api", path, "--allow-escape-sequences"], capture_output=True, text=True, timeout=60)
    if result.returncode != 0 and "unknown flag" in str(result.stderr or ""):
        result = run(["api", path], capture_output=True, text=True, timeout=60)
    if result.returncode != 0:
        raise RuntimeError((result.stderr or f"exit {result.returncode}").strip()[-160:])
    return result.stdout


def _runs(run, repo: str, workflow: str, since: float, event: str | None, per_page: int) -> list[dict]:
    query = f"status=completed&per_page={per_page}&created=%3E%3D{_iso(since)}" + (f"&event={event}" if event else "")
    rows = _gh_json(run, f"repos/{repo}/actions/workflows/{workflow}/runs?{query}").get("workflow_runs") or []
    return sorted((r for r in rows if r.get("id") and r.get("conclusion") not in ("skipped", "cancelled")),
                  key=lambda r: str(r.get("created_at")), reverse=True)


def _jobs(run, repo: str, run_id) -> list[dict]:
    return _gh_json(run, f"repos/{repo}/actions/runs/{run_id}/jobs?per_page=100").get("jobs") or []


def collect(run, repo: str, since: float, seen: set) -> list[dict]:
    """New job rows since 'since': Turbo-bearing jobs of the latest sampled runs and the warmer's builds."""
    rows: list[dict] = []
    for run_row in _runs(run, repo, "ci.yml", since, "merge_group", 30)[:BUILD_RUNS]:
        for job in _jobs(run, repo, run_row["id"]):
            if (job.get("name") == BUILD_JOB and job.get("id") not in seen
                    and job.get("conclusion") not in (None, "skipped", "cancelled")):
                rows.append(job_row(run_row, job, job_log(run, repo, job["id"])))
                seen.add(job["id"])
    logs = 0
    for run_row in _runs(run, repo, "source-validation.yml", since, None, 20)[:TURBO_RUNS]:
        for job in _jobs(run, repo, run_row["id"]):
            if logs >= MAX_TURBO_LOGS:
                break
            if (not TURBO_JOB_RE.match(str(job.get("name") or "")) or job.get("id") in seen
                    or job.get("conclusion") in (None, "skipped", "cancelled")):
                continue
            logs += 1
            rows.append(job_row(run_row, job, job_log(run, repo, job["id"])))
            seen.add(job["id"])
    built = [r for r in _runs(run, repo, WARM_WORKFLOW, since, None, 30)
             if (_epoch(r.get("updated_at")) or 0) - (_epoch(r.get("run_started_at") or r.get("created_at")) or 0)
             >= WARM_MIN_S][:WARM_RUNS]
    for run_row in built:
        for job in _jobs(run, repo, run_row["id"]):
            if (job.get("name") != WARM_JOB or job.get("id") in seen
                    or _step(job, WARM_BUILD_STEP).get("conclusion") != "success"):
                continue
            rows.append(job_row(run_row, job, job_log(run, repo, job["id"])))
            seen.add(job["id"])
    return rows


def summarize(rows: list[dict], start: float, end: float) -> dict:
    """Hit rates over [start, end)."""
    inside = [r for r in rows if isinstance(r.get("at"), (int, float)) and start <= r["at"] < end]
    builds = [r for r in inside if r.get("kind") == "build" and r.get("nextRestore")]
    counts = {k: sum(1 for r in builds if r["nextRestore"] == k) for k in ("exact", "stale", "miss")}
    build_s = [r["buildS"] for r in builds if isinstance(r.get("buildS"), (int, float))]
    by_restore = {k: _pct([r["buildS"] for r in builds if r["nextRestore"] == k
                           and isinstance(r.get("buildS"), (int, float))], .5) for k in counts}
    remote = [r for r in inside if r.get("kind") != "warm" and r.get("job") not in LOCAL_ONLY
              and r.get("backend") == "cloudflare-r2" and (r.get("turboTotal") or 0) > 0]
    cached, total = sum(r["turboCached"] for r in remote), sum(r["turboTotal"] for r in remote)
    warms = [r for r in rows if r.get("kind") == "warm"]
    saves = sorted((r for r in warms if isinstance(r.get("savedAt"), (int, float))), key=lambda r: r["savedAt"])
    # Freshest: the restored entry is the newest one the warmer had saved when the job started. On a
    # quiet main an older hour can still be the newest entry, which exact-hour alone counts as stale.
    fresh_known = freshest = 0
    for r in builds:
        newest = next((w for w in reversed(saves) if w["savedAt"] < r["at"]), None)
        if newest is None or not r.get("nextRestoredHour"):
            continue
        fresh_known += 1
        freshest += datetime.fromtimestamp(newest["at"], timezone.utc).strftime("%Y%m%d%H") <= r["nextRestoredHour"]
    hashed = [r for r in inside if r.get("kind") == "build" and r.get("turboHashes")]
    would_hit = 0
    for r in hashed:
        warmed = {h for w in warms if (w.get("at") or 0) < r["at"] for h in w.get("turboHashes") or []}
        would_hit += set(r["turboHashes"]) <= warmed
    in_warm = [w for w in warms if start <= (w.get("at") or 0) < end]
    disabled = [r for r in inside if r.get("backend") == "cloudflare-r2" and r.get("remoteDisabled")
                and r.get("job") not in LOCAL_ONLY]
    return {
        "turbopack": {"jobs": len(builds), **counts,
                      "exactRate": round(counts["exact"] / len(builds), 3) if builds else None,
                      "restoreRate": round((counts["exact"] + counts["stale"]) / len(builds), 3) if builds else None,
                      "buildP50S": _pct(build_s, .5), "buildP95S": _pct(build_s, .95),
                      "buildP50SByRestore": by_restore,
                      "freshest": freshest, "freshestOf": fresh_known,
                      "freshestRate": round(freshest / fresh_known, 3) if fresh_known else None},
        "turbo": {"jobs": len(remote), "cached": cached, "total": total,
                  "hitRate": round(cached / total, 3) if total else None},
        "webOutputReuse": {"jobs": len(hashed), "wouldHit": would_hit,
                           "wouldHitRate": round(would_hit / len(hashed), 3) if hashed else None},
        "warmer": {"builds": len(in_warm), "saves": sum(1 for w in in_warm if w.get("saved")),
                   "buildP50S": _pct([w["buildS"] for w in in_warm if isinstance(w.get("buildS"), (int, float))], .5)},
        "remoteDisabled": [{"job": r.get("job"), "runId": r.get("runId"), "reason": r.get("remoteDisabledReason")}
                           for r in disabled][:5],
        "remoteDisabledJobs": len(disabled),
    }


def per_day(rows: list[dict], now: float, days: int = 7) -> dict:
    today = datetime.fromtimestamp(now, timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0).timestamp()
    out = {}
    for back in range(days):
        start = today - back * DAY_S
        day = summarize(rows, start, start + DAY_S)
        if day["turbopack"]["jobs"] or day["turbo"]["jobs"] or day["warmer"]["builds"]:
            out[datetime.fromtimestamp(start, timezone.utc).strftime("%Y-%m-%d")] = {
                "turbopackExactRate": day["turbopack"]["exactRate"], "turbopackJobs": day["turbopack"]["jobs"],
                "buildP50S": day["turbopack"]["buildP50S"], "turboHitRate": day["turbo"]["hitRate"],
                "turboTasks": day["turbo"]["total"], "webOutputWouldHitRate": day["webOutputReuse"]["wouldHitRate"],
                "warmerSaves": day["warmer"]["saves"]}
    return out


def _load(path: Path) -> dict:
    try:
        data = json.loads(path.read_text())
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def sample(state, now: float, run=None, repo: str = REPO, force: bool = False) -> tuple[dict | None, str | None]:
    """Refresh at most once per REFRESH_S (RETRY_S after a failure); returns (state row, error)."""
    path = Path(state) / STATE_FILE
    cached = _load(path)
    attempted = cached.get("attemptedAt")
    wait = RETRY_S if cached.get("lastError") else REFRESH_S
    if not force and isinstance(attempted, (int, float)) and 0 <= now - attempted < wait:
        return cached, None
    rows = [r for r in cached.get("rows") or [] if isinstance(r, dict)
            and isinstance(r.get("at"), (int, float)) and now - r["at"] <= KEEP_S]
    seen = {r.get("jobId") for r in rows}
    last = cached.get("observedAt")
    since = max(now - DAY_S, (last if isinstance(last, (int, float)) else now - REFRESH_S) - 600)
    error = None
    try:
        rows.extend(collect(run or _budgeted_gh, repo, since, seen))
    except (OSError, ValueError, RuntimeError, subprocess.SubprocessError) as exc:
        error = f"{type(exc).__name__}: {exc}"[:200]
    rows = sorted((r for r in rows if isinstance(r.get("at"), (int, float))), key=lambda r: r["at"])
    row = {"schema": SCHEMA, "attemptedAt": now, "lastError": error,
           "firstAttemptedAt": cached.get("firstAttemptedAt") or now,
           "observedAt": last if error else now,
           "last24h": summarize(rows, now - DAY_S, now + 1), "perDay": per_day(rows, now), "rows": rows}
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps(row, sort_keys=True))
        os.replace(tmp, path)
    except OSError as exc:
        error = error or f"{type(exc).__name__}: {exc}"[:200]
    return row, error


def public(row: dict | None) -> dict | None:
    """The readout without per-job rows, for the doctor's status and the sentinel's observation."""
    return {k: v for k, v in row.items() if k != "rows"} if isinstance(row, dict) else None


def observe(state, now: float, run=None, fetch_remote: bool = True) -> dict:
    """The sentinel's observation keys; self-test hosts (fetch_remote False) never sample."""
    if not fetch_remote:
        return {"buildCaches": None, "buildCachesError": None}
    try:
        row, error = sample(state, now, run)
    except Exception as exc:  # noqa: BLE001  (a readout failure must never stop the sentinel)
        return {"buildCaches": None, "buildCachesError": f"{type(exc).__name__}: {exc}"[:200]}
    return {"buildCaches": public(row), "buildCachesError": error}


def alerts(row: dict | None, now: float) -> dict[str, str]:
    if not isinstance(row, dict) or not isinstance(row.get("firstAttemptedAt"), (int, float)):
        return {}
    out: dict[str, str] = {}
    base = row.get("observedAt") if isinstance(row.get("observedAt"), (int, float)) else row["firstAttemptedAt"]
    if now - base > STALE_S:
        out["build-cache-readout-stale"] = (
            f"stage build-cache readout: no successful sample for {round((now - base) / 3600, 1)} h; last error: "
            f"{row.get('lastError') or 'none recorded'}; run python3 scripts/lanes/build_cache_metric.py --refresh")
        return out
    s = row.get("last24h") or {}
    covered = now - row["firstAttemptedAt"] >= DAY_S
    tp, turbo, warm = s.get("turbopack") or {}, s.get("turbo") or {}, s.get("warmer") or {}
    if covered and (tp.get("jobs") or 0) >= ALERT_MIN_JOBS and tp.get("exact") == 0:
        out["build-cache-turbopack-exact-zero"] = (
            f"stage build: 0 of {tp['jobs']} sampled Build + Layout jobs in 24 h restored this hour's Turbopack compile "
            f"cache ({tp.get('stale')} older hour, {tp.get('miss')} miss; build p50 {tp.get('buildP50S')} s); the warmer "
            f"compiled {warm.get('builds')} time(s) and saved {warm.get('saves')}: check next-build-cache-warm.yml")
    if (covered and (turbo.get("jobs") or 0) >= ALERT_MIN_JOBS and (turbo.get("total") or 0) > 0
            and turbo.get("cached") == 0):
        out["build-cache-turbo-zero"] = (
            f"stage build: 0 of {turbo['total']} Turbo tasks in {turbo['jobs']} sampled R2-backed jobs replayed from "
            "cache in 24 h; check that trusted main pushes still write (turbo-cache: backend=cloudflare-r2 role=rw) "
            "and the Worker's jovie_turbo_cache hit counts")
    if s.get("remoteDisabledJobs"):
        examples = ", ".join(f"{r['job']} run {r['runId']} ({r.get('reason') or 'no reason'})"
                             for r in s.get("remoteDisabled") or [])
        out["build-cache-remote-disabled"] = (
            f"stage build: {s['remoteDisabledJobs']} sampled job(s) in 24 h selected the R2 Turbo backend but turbo "
            f"logged 'Remote caching disabled': {examples}; a step overrides TURBO_CACHE (use env.TURBO_CACHE_READ) "
            "or lacks TURBO_TOKEN/TURBO_TEAM")
    return out


def readout_line(row: dict | None) -> str:
    if not isinstance(row, dict) or not row.get("last24h"):
        return "Build caches: no readout yet."
    s = row["last24h"]
    tp, turbo, reuse = s["turbopack"], s["turbo"], s["webOutputReuse"]

    def rate(value):
        return "n/a" if value is None else f"{round(100 * value)}%"
    return (f"Build caches 24 h: Turbopack exact-hour {rate(tp['exactRate'])} of {tp['jobs']} Build + Layout jobs "
            f"({tp['stale']} older hour, {tp['miss']} miss; newest warmer entry {tp.get('freshest')}/{tp.get('freshestOf')}; "
            f"build p50 {tp['buildP50S']} s, p95 {tp['buildP95S']} s); "
            f"Turbo R2 {turbo['cached']}/{turbo['total']} tasks cached ({rate(turbo['hitRate'])}) over {turbo['jobs']} "
            f"jobs; web output reuse would hit {reuse['wouldHit']}/{reuse['jobs']}; warmer saves {s['warmer']['saves']}; "
            f"remote-disabled jobs {s['remoteDisabledJobs']}.")


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--state", default=str(DEFAULT_STATE))
    parser.add_argument("--refresh", action="store_true", help="sample now instead of reading the last readout")
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args(argv)
    now = datetime.now(timezone.utc).timestamp()
    if args.refresh:
        row, error = sample(args.state, now, force=True)
    else:
        row, error = _load(Path(args.state) / STATE_FILE) or None, None
    print(json.dumps(public(row), indent=2, sort_keys=True) if args.json else readout_line(row))
    for key, line in sorted(alerts(row, now).items()):
        print(f"ALERT {key}: {line}", file=sys.stderr)
    if error:
        print(f"error: {error}", file=sys.stderr)
    return 1 if error else 0


if __name__ == "__main__":
    sys.exit(main())
