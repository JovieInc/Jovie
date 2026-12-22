"""Land rebase-needed PRs one at a time: the serialized replacement for conflict sweep's fan-out.

JOV-17522 (2026-12-18): conflict-sweep.yml merged main into every ready PR it could
resolve on every landing. Each push starts a full PR CI run, so one landing fanned out
into dozens of Source Validation runs, and nothing enqueued in order. About 65 open,
non-draft PRs needed a rebase that morning.

One run per push to main (one concurrency group; a newer main supersedes the run in
flight), and per run:
1. Read the open PR roster once (GraphQL, one page per 100 PRs).
2. In flight = open PRs whose head is a worker merge commit (MARKER) with PR CI still
   pending. At the cap (default 2) the run records the wait and pushes nothing.
3. Candidates are ready, same-repository PRs into main with no hold label, no merge
   queue entry, no red head (lane-fix-red owns those) and no requested changes, in
   priority order: the LAND_NEXT label, then green heads, then oldest first.
4. Walk the candidates. A PR whose merge with main is clean and that GitHub does not
   read BEHIND is left alone (Merge Queue Green Enroll admits it). A conflicted or
   BEHIND PR gets one merge commit of origin/main, resolved with conflict sweep's
   no-model tree resolvers, pushed as a plain fast-forward. Stop when the slots fill.
5. A conflict the resolvers cannot settle gets lane-fix-conflict (the lane repair job)
   and the walk moves on. Every candidate considered gets a receipt row.

The worker never enqueues: a green head wakes Merge Queue Green Enroll, the only
queue writer. Its landing is the next push to main, which wakes this worker again.

`metric` reports Source Validation runs started on worker heads per worker PR merged
over 24h (target close to 1) and exits 1 above 2, beside the fleet-wide ratio.

Usage:
  serialized_land.py land --repo DIR [--cap N] [--push] [--receipt F]
  serialized_land.py metric --bot LOGIN [--receipt F]

api-budget: github-app-graphql 60/hr - roster pages (<=3) plus one worker-merge read per run, ~10 coalesced landings/hr
api-budget: github-app-core 80/hr - lane-claim reads and label writes (<=6) plus two metric reads per run, ~10 runs/hr
api-budget: github-search 10/hr - one fleet merged-PR count per metric run, ~10 runs/hr
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parent))

import conflict_sweep  # noqa: E402
from atomic_state import atomic_write_text  # noqa: E402

REPO_SLUG = os.environ.get("GITHUB_REPOSITORY", "JovieInc/Jovie")
MARKER = "Serialized land: merge origin/main into "
LAND_NEXT = "land-next"
CONFLICT_KIND = "conflict"
DEFAULT_CAP = 2
METRIC_LIMIT = 2.0
PR_CI_WORKFLOW = "source-validation.yml"
RED = frozenset({"FAILURE", "ERROR"})
PENDING = frozenset({None, "PENDING", "EXPECTED"})

ROSTER_QUERY = """
query($owner: String!, $name: String!, $endCursor: String) {
  repository(owner: $owner, name: $name) {
    pullRequests(states: OPEN, baseRefName: "main", first: 40, after: $endCursor) {
      pageInfo { hasNextPage endCursor }
      nodes {
        number headRefName headRefOid isDraft isCrossRepository baseRefName
        mergeStateStatus reviewDecision
        mergeQueueEntry { id }
        labels(first: 50) { nodes { name } }
        commits(last: 1) { nodes { commit { messageHeadline statusCheckRollup { state } } } }
      }
    }
  }
}
"""


def run(args: list[str], timeout: int = 180) -> SimpleNamespace:
    """gh through the shared client layer (budget, breaker, backoff); a deferral is an error, not a verdict."""
    scripts = str(Path(__file__).resolve().parents[1])
    if scripts not in sys.path:
        sys.path.insert(0, scripts)
    from apiclient.gh import run_gh

    done = run_gh(list(args), priority="repair")
    return SimpleNamespace(returncode=done["code"], stdout=done["stdout"], stderr=done["stderr"])


def normalize(node: dict) -> dict:
    commit = ((node.get("commits") or {}).get("nodes") or [{}])[-1].get("commit") or {}
    return {
        "number": node["number"],
        "headRefName": node.get("headRefName"),
        "headRefOid": node.get("headRefOid"),
        "isDraft": bool(node.get("isDraft")),
        "isCrossRepository": bool(node.get("isCrossRepository")),
        "baseRefName": node.get("baseRefName", "main"),
        "mergeStateStatus": node.get("mergeStateStatus"),
        "reviewDecision": node.get("reviewDecision"),
        "queued": bool(node.get("mergeQueueEntry")),
        "labels": [{"name": label.get("name")} for label in (node.get("labels") or {}).get("nodes") or []],
        "headline": commit.get("messageHeadline") or "",
        "rollup": (commit.get("statusCheckRollup") or {}).get("state"),
    }


def read_roster(sh=run, slug: str = REPO_SLUG) -> list[dict]:
    owner, name = slug.split("/", 1)
    out = sh(["api", "graphql", "--paginate", "-f", f"query={ROSTER_QUERY}", "-F", f"owner={owner}",
              "-F", f"name={name}", "--jq", ".data.repository.pullRequests.nodes[] | tojson"])
    if out.returncode != 0:
        raise RuntimeError(f"roster read failed: {out.stderr.strip()[:300]}")
    return [normalize(json.loads(line)) for line in out.stdout.splitlines() if line.strip()]


def label_names(pr: dict) -> set[str]:
    return {label.get("name") for label in pr.get("labels") or []}


def worker_head(pr: dict) -> bool:
    return str(pr.get("headline") or "").startswith(MARKER)


def in_flight(prs: list[dict]) -> list[dict]:
    """Worker-pushed heads whose PR CI has not finished: the runs this worker holds."""
    return [pr for pr in prs if worker_head(pr) and pr.get("rollup") in PENDING and not pr.get("queued")]


def candidates(prs: list[dict]) -> list[dict]:
    """Ready PRs this worker may rebase, in landing priority order."""
    held = {pr["number"] for pr in in_flight(prs)}
    ready = [pr for pr in prs
             if conflict_sweep.eligible(pr) and pr["number"] not in held and not pr.get("queued")
             and pr.get("rollup") not in RED and pr.get("reviewDecision") != "CHANGES_REQUESTED"]
    return sorted(ready, key=lambda pr: (LAND_NEXT not in label_names(pr), pr.get("rollup") != "SUCCESS",
                                         int(pr["number"])))


def fetch(repo: Path, prs: list[dict]) -> bool:
    refs = [f"+refs/pull/{pr['number']}/head:refs/remotes/pr/{pr['number']}" for pr in prs]
    out = conflict_sweep.git_only(["git", "fetch", "-q", "--no-tags", "--filter=blob:none", "origin",
                                   "+refs/heads/main:refs/remotes/origin/main", *refs], cwd=repo)
    return out.returncode == 0


def _merge_behind(repo: Path, pr: dict, tree: str, main_sha: str, message: str, *, push: bool, claimed) -> dict:
    """A clean merge of main into a BEHIND head: one commit, no resolver."""
    commit = conflict_sweep.git_only(["git", "commit-tree", tree, "-p", pr["headRefOid"], "-p", main_sha,
                                      "-m", message], cwd=repo)
    sha = commit.stdout.strip()
    if commit.returncode or not sha:
        return {"pr": pr["number"], "result": "error", "detail": "commit-tree failed"}
    return conflict_sweep._deliver(repo, pr, sha, "behind", [], push=push, claimed=claimed)  # noqa: SLF001


def land_one(repo: Path, pr: dict, *, push: bool, claimed, log=sys.stderr) -> dict:
    """Merge main into one PR when it is conflicted or BEHIND; clean PRs are left alone."""
    message = MARKER + str(pr["headRefName"])
    main_sha = conflict_sweep.git_only(["git", "rev-parse", "origin/main"], cwd=repo).stdout.strip()
    merged = conflict_sweep.tree_merge(repo, pr["headRefOid"], main_sha)
    if merged is None:
        return {"pr": pr["number"], "result": "error", "detail": "merge-tree failed"}
    if merged[1]:
        return conflict_sweep.repair(repo, pr, log, push=push, claimed=claimed, ladder=False, message=message)
    if pr.get("mergeStateStatus") == "BEHIND":
        return _merge_behind(repo, pr, merged[0], main_sha, message, push=push, claimed=claimed)
    return {"pr": pr["number"], "result": "clean"}


def hand_to_repair(pr: dict, row: dict, *, push: bool, sh=None) -> dict:
    """An unresolved conflict always lands on the lane repair queue, never a silent skip."""
    import pr_events  # needs GH_TOKEN; loaded only when a label may be written

    label = pr_events.PREFIX + CONFLICT_KIND
    if label in label_names(pr):
        return {**row, "repair": "already-labeled"}
    if not push:
        return {**row, "repair": "would-label"}
    added = pr_events.add_label(int(pr["number"]), CONFLICT_KIND, sh or pr_events.run)
    return {**row, "repair": "labeled" if added else "label-failed"}


def land(repo: Path, prs: list[dict], *, cap: int, push: bool, claimed, sh=None, log=sys.stderr) -> list[dict]:
    holding = in_flight(prs)
    rows = [{"pr": pr["number"], "result": "in-flight", "rollup": pr.get("rollup")} for pr in holding]
    slots = max(0, cap - len(holding))
    queue = candidates(prs)
    if not queue:
        return rows
    if slots and not fetch(repo, queue):
        return [*rows, {"pr": None, "result": "error", "detail": "fetch failed"}]
    for index, pr in enumerate(queue):
        if not slots:
            rows += [{"pr": rest["number"], "result": "waiting-for-slot"} for rest in queue[index:]
                     if rest.get("mergeStateStatus") in ("DIRTY", "BEHIND")]
            break
        row = land_one(repo, pr, push=push, claimed=claimed, log=log)
        if row["result"] == "clean":
            continue
        if row["result"] == "unresolved":
            row = hand_to_repair(pr, row, push=push, sh=sh)
        elif row["result"] == "resolved":
            slots -= 1
        rows.append(row)
    return rows


# ---------------------------------------------------------------- metric

def _count(out, what: str) -> int:
    if out.returncode != 0:
        raise RuntimeError(f"{what} read failed: {out.stderr.strip()[:300]}")
    return int(out.stdout.strip() or 0)


def ci_runs_per_merge(bot: str, sh=run, now: datetime | None = None, slug: str = REPO_SLUG) -> dict:
    """Source Validation runs on worker heads per worker PR merged, and the fleet ratio, over 24h."""
    now = now or datetime.now(timezone.utc)
    since = (now - timedelta(hours=24)).strftime("%Y-%m-%dT%H:%M:%SZ")
    runs_path = f"repos/{slug}/actions/workflows/{PR_CI_WORKFLOW}/runs"
    window = f"event=pull_request&created=%3E%3D{since}"
    actor = bot.replace("[", "%5B").replace("]", "%5D")
    listed = sh(["api", "--paginate", f"{runs_path}?{window}&actor={actor}&per_page=100", "--jq",
                 '.workflow_runs[] | {message: (.head_commit.message // ""), prs: [.pull_requests[]?.number]} | tojson'])
    if listed.returncode != 0:
        raise RuntimeError(f"worker run read failed: {listed.stderr.strip()[:300]}")
    runs = [json.loads(line) for line in listed.stdout.splitlines() if line.strip()]
    worker_runs = [row for row in runs if str(row.get("message") or "").startswith(MARKER)]
    numbers = sorted({n for row in worker_runs for n in row.get("prs") or []})
    merged = 0
    if numbers:
        owner, name = slug.split("/", 1)
        fields = " ".join(f"p{n}: pullRequest(number: {n}) {{ mergedAt }}" for n in numbers)
        query = f'query {{ repository(owner: "{owner}", name: "{name}") {{ {fields} }} }}'
        merged = _count(sh(["api", "graphql", "-f", f"query={query}", "--jq",
                            f'[.data.repository[] | select(.mergedAt != null and .mergedAt >= "{since}")] | length']),
                        "worker merge")
    fleet_runs = _count(sh(["api", f"{runs_path}?{window}&per_page=1", "--jq", ".total_count"]), "fleet run")
    fleet_merged = _count(sh(["api", "-X", "GET", "search/issues", "-f", f"q=repo:{slug} is:pr is:merged merged:>={since}",
                              "-F", "per_page=1", "--jq", ".total_count"]), "fleet merge")
    ratio = len(worker_runs) / merged if merged else None
    breach = len(worker_runs) > METRIC_LIMIT * max(merged, 1)
    return {
        "schema": "jovie-serialized-land-metric/v1",
        "windowStart": since,
        "workerCiRuns": len(worker_runs),
        "workerPrs": len(numbers),
        "workerMergedPrs": merged,
        "workerCiRunsPerMergedPr": None if ratio is None else round(ratio, 2),
        "fleetCiRuns": fleet_runs,
        "fleetMergedPrs": fleet_merged,
        "fleetCiRunsPerMergedPr": round(fleet_runs / fleet_merged, 2) if fleet_merged else None,
        "limit": METRIC_LIMIT,
        "breach": breach,
    }


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    sub = parser.add_subparsers(dest="command", required=True)
    land_args = sub.add_parser("land")
    land_args.add_argument("--repo", type=Path, required=True)
    land_args.add_argument("--cap", type=int, default=DEFAULT_CAP)
    land_args.add_argument("--push", action="store_true")
    land_args.add_argument("--receipt", type=Path)
    metric_args = sub.add_parser("metric")
    metric_args.add_argument("--bot", required=True)
    metric_args.add_argument("--receipt", type=Path)
    args = parser.parse_args(argv)
    if args.command == "metric":
        result = ci_runs_per_merge(args.bot)
        print(json.dumps(result, sort_keys=True))
        if args.receipt:
            atomic_write_text(args.receipt, json.dumps(result, indent=2, sort_keys=True) + "\n")
        return 1 if result["breach"] else 0
    started = time.monotonic()
    claimed = conflict_sweep.lane_claimed if args.push else (lambda _pr: False)
    rows = land(args.repo, read_roster(), cap=args.cap, push=args.push, claimed=claimed)
    for row in rows:
        print(json.dumps(row, sort_keys=True), flush=True)
    print(f"serialized land: {len(rows)} rows in {time.monotonic() - started:.1f}s", file=sys.stderr)
    if args.receipt:
        atomic_write_text(args.receipt, json.dumps(rows, indent=2, sort_keys=True) + "\n")
    return 1 if any(row["result"] == "error" for row in rows) else 0


if __name__ == "__main__":
    raise SystemExit(main())
