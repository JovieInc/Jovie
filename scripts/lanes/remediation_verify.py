#!/usr/bin/env python3
"""Independent verification of PR repairs (JOV-17524).

A fixer (a lanes seat, the hosted PR Remediation Swarm, Hyperagent) announces each repair with a
durable `🤖 lane claim kind=fix sha=<H0> host=<fixer>` comment on the head it is repairing. The
fixer never decides whether the repair worked. This verifier does, from a different identity:

  - the required checks that were red on H0 must have run again on the PR's new head H1 and passed,
  - H1 must carry no other red required check and must not conflict with main.

The re-run on H1 is the CI GitHub starts for the push, never a result the fixer reports. A required
check that was cancelled on H1 (superseded, runner loss) is re-requested here, once per sweep, so a
repair is never left unverified because its proof run died.

The verdict is one PR comment, `🤖 remediation verdict ...`, written with the workflow's own
GITHUB_TOKEN (author `github-actions`). No fixer writes with that identity, and the scale gate
(shipping_scale_gate.py) counts only verdicts by VERIFIER_LOGIN, so a fixer cannot mark its own work
verified even by posting the same text. A claim whose host is the verifier's own host is refused.

api-budget: github-app-graphql 120/hr - one single-PR read (~2 points) per Source Validation completion on a PR
api-budget: github-actions-token 10/hr - one verdict comment per repaired head, one rerun per cancelled proof run
"""
from __future__ import annotations

import json
import os
import re
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = os.environ.get("GITHUB_REPOSITORY", "JovieInc/Jovie")
VERIFIER_HOST = "gha-remediation-verify"
VERIFIER_LOGIN = "github-actions"
VERDICT_PREFIX = "🤖 remediation verdict "
REQUIRED_CHECKS = frozenset({"PR Ready", "Migration Guard", "Fork PR Gate", "PR Size Guard",
                             "check-vercel-function-size", "Company Guards"})
RED = frozenset({"FAILURE", "TIMED_OUT", "STARTUP_FAILURE", "ERROR", "ACTION_REQUIRED"})
GREEN = frozenset({"SUCCESS", "NEUTRAL", "SKIPPED"})
RERUNNABLE = frozenset({"CANCELLED", "STALE"})
MAX_RERUNS = 5
CLAIM_RE = re.compile(r"^🤖 lane (?:claim|released) (?P<fields>.*kind=fix.*)$", re.M)
CONTEXTS = """statusCheckRollup{contexts(first:100){nodes{__typename
... on CheckRun{name status conclusion startedAt completedAt checkSuite{workflowRun{databaseId}}}
... on StatusContext{context state createdAt}}}}"""
PR_QUERY = """query($owner:String!,$name:String!,$number:Int!){repository(owner:$owner,name:$name){
pullRequest(number:$number){number state isDraft merged mergedAt headRefOid mergeable isCrossRepository baseRefName
comments(last:60){nodes{author{login} body createdAt}}
commits(last:1){nodes{commit{oid committedDate %s}}}}}}""" % CONTEXTS
COMMIT_QUERY = """query($owner:String!,$name:String!,$oid:GitObjectID!){repository(owner:$owner,name:$name){
object(oid:$oid){... on Commit{oid %s}}}}""" % CONTEXTS


def epoch(stamp) -> float | None:
    try:
        return datetime.fromisoformat(str(stamp).replace("Z", "+00:00")).timestamp()
    except (TypeError, ValueError):
        return None


def iso(when: float) -> str:
    return datetime.fromtimestamp(when, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def fields(line: str) -> dict:
    return dict(part.split("=", 1) for part in line.split() if "=" in part)


def author(comment: dict) -> str:
    return str((comment.get("author") or {}).get("login") or "")


def fix_claims(comments: list[dict]) -> list[dict]:
    """Every fix claim (live or released) as {sha, host, at}, oldest first."""
    rows = []
    for comment in comments or []:
        for match in CLAIM_RE.finditer(str(comment.get("body") or "")):
            data = fields(match.group("fields"))
            sha, at = data.get("sha", ""), epoch(data.get("at")) or epoch(comment.get("createdAt"))
            if re.fullmatch(r"[0-9a-f]{40}", sha) and at is not None:
                rows.append({"sha": sha, "host": data.get("host", "unknown"), "at": at})
    return sorted(rows, key=lambda row: row["at"])


def verdicts(comments: list[dict]) -> list[dict]:
    """Verdicts written by the verifier identity only; anything else is not evidence."""
    rows = []
    for comment in comments or []:
        body = str(comment.get("body") or "")
        if author(comment) == VERIFIER_LOGIN and body.startswith(VERDICT_PREFIX):
            rows.append({**fields(body.splitlines()[0]), "createdAt": comment.get("createdAt")})
    return rows


def latest_checks(nodes) -> dict[str, dict]:
    """{required check: newest run} by completion time; SUCCESS wins a tie with a red (JOV-8492)."""
    latest: dict = {}
    for node in nodes or []:
        if not isinstance(node, dict):
            continue
        name = node.get("name") or node.get("context")
        if name not in REQUIRED_CHECKS:
            continue
        status = str(node.get("status") or "COMPLETED").upper()
        state = str(node.get("conclusion") or node.get("state") or "").upper()
        # A closed-head skip is no proof, even while the same SHA reopens.
        if name == "PR Ready" and state == "SKIPPED":
            state = "UNPROVEN"
        if status != "COMPLETED" or state in ("PENDING", "EXPECTED", ""):
            state = "PENDING"
        at = node.get("completedAt") or node.get("startedAt") or node.get("createdAt") or ""
        run = ((node.get("checkSuite") or {}).get("workflowRun") or {}).get("databaseId")
        prior = latest.get(name)
        if prior is None or at > prior["at"] or (at == prior["at"] and prior["state"] in RED and state not in RED):
            latest[name] = {"state": state, "at": at, "run": run}
    return latest


def red(checks: dict[str, dict]) -> list[str]:
    return sorted(name for name, row in checks.items() if row["state"] in RED)


def target(pr: dict, claims: list[dict]) -> dict | None:
    """The newest repair whose head has since moved: the claim on H0 and the PR's head H1."""
    head = pr.get("headRefOid")
    moved = [claim for claim in claims if claim["sha"] != head]
    return moved[-1] if moved and head else None


def decide(pr: dict, claim: dict, before: dict[str, dict], after: dict[str, dict]) -> dict:
    """pass | fail | pending | rerun | refused for one repair, from checks on H0 and H1. Pure."""
    head = pr["headRefOid"]
    base = {"pr": pr["number"], "from": claim["sha"], "to": head, "fixer": claim["host"], "verifier": VERIFIER_HOST}
    if claim["host"] == VERIFIER_HOST:
        return {**base, "verdict": "refused", "reason": "fixer-is-verifier"}
    failed_before = red(before)
    watched = failed_before or sorted(after)
    if after.get("PR Ready", {}).get("state") == "UNPROVEN":
        return {**base, "verdict": "pending", "checks": ["PR Ready"]}
    if pr.get("merged"):
        return {**base, "verdict": "pass", "outcome": "landed", "checks": failed_before}
    rerun = sorted({after[name]["run"] for name in watched
                    if name in after and after[name]["state"] in RERUNNABLE and after[name]["run"]})
    if red(after):
        return {**base, "verdict": "fail", "outcome": "still-red", "checks": red(after)}
    if str(pr.get("mergeable") or "").upper() == "CONFLICTING":
        return {**base, "verdict": "fail", "outcome": "conflicting", "checks": failed_before}
    if rerun:
        return {**base, "verdict": "rerun", "runs": rerun, "checks": failed_before}
    missing = [name for name in failed_before if name not in after or after[name]["state"] not in GREEN]
    if missing or not after or any(row["state"] not in GREEN for row in after.values()):
        return {**base, "verdict": "pending", "checks": missing or failed_before}
    return {**base, "verdict": "pass", "outcome": "repaired", "checks": failed_before}


def verdict_body(result: dict, now: float) -> str:
    keys = ("pr", "from", "to", "verdict", "outcome", "fixer", "verifier")
    line = " ".join(f"{key}={result[key]}" for key in keys if result.get(key) not in (None, ""))
    checks = ",".join(result.get("checks") or []) or "-"
    run = os.environ.get("GITHUB_RUN_ID", "")
    return (f"{VERDICT_PREFIX}{line} checks={checks.replace(' ', '_')} at={iso(now)} run={run}\n\n"
            "Independent check of a repair: required checks were re-read on the new head by the verifier, "
            "not reported by the fixer (JOV-17524).")


def gh(args: list[str], *, write: bool = False) -> subprocess.CompletedProcess:
    """Reads go through the shared budgeted client on the Jovie Bot read token; writes use the
    workflow GITHUB_TOKEN so the verdict's author is the verifier identity."""
    if str(HERE.parent) not in sys.path:
        sys.path.insert(0, str(HERE.parent))
    from apiclient.gh import run_gh  # noqa: PLC0415  (the one client layer)
    token = os.environ.get("GH_TOKEN") if write else os.environ.get("GH_READ_TOKEN") or os.environ.get("GH_TOKEN")
    done = run_gh(list(args), priority="repair", env={**os.environ, "GH_TOKEN": token} if token else None)
    return subprocess.CompletedProcess(args, done["code"], done["stdout"], done["stderr"])


def graphql(query: str, **variables) -> dict | None:
    owner, name = REPO.split("/", 1)
    args = ["api", "graphql", "-f", f"query={query}"]
    if "$owner" in query:
        args += ["-F", f"owner={owner}", "-F", f"name={name}"]
    for key, value in variables.items():
        args += ["-F" if isinstance(value, int) else "-f", f"{key}={value}"]
    read = gh(args)
    try:
        body = json.loads(read.stdout or "") if read.returncode == 0 else None
    except ValueError:
        return None
    return None if not isinstance(body, dict) or body.get("errors") else body.get("data")


def contexts(commit: dict | None) -> list:
    return (((commit or {}).get("statusCheckRollup") or {}).get("contexts") or {}).get("nodes") or []


def verify(number: int, *, apply: bool, now: float, read=graphql, write=gh) -> dict:
    data = read(PR_QUERY, number=number)
    pr = ((data or {}).get("repository") or {}).get("pullRequest")
    if not pr:
        return {"pr": number, "verdict": "unreadable"}
    if pr.get("isCrossRepository") or pr.get("baseRefName") != "main":
        return {"pr": number, "verdict": "out-of-scope"}
    comments = (pr.get("comments") or {}).get("nodes") or []
    claim = target(pr, fix_claims(comments))
    if claim is None:
        return {"pr": number, "verdict": "no-repair"}
    if any(row.get("from") == claim["sha"] and row.get("to") == pr["headRefOid"] for row in verdicts(comments)):
        return {"pr": number, "verdict": "already-verified", "to": pr["headRefOid"]}
    old = read(COMMIT_QUERY, oid=claim["sha"])
    before = latest_checks(contexts(((old or {}).get("repository") or {}).get("object")))
    head_commit = (((pr.get("commits") or {}).get("nodes") or [{}])[0] or {}).get("commit")
    result = decide(pr, claim, before, latest_checks(contexts(head_commit)))
    if not apply:
        return {**result, "applied": False}
    if result["verdict"] == "rerun":
        for run in result["runs"][:MAX_RERUNS]:
            write(["api", "-X", "POST", f"repos/{REPO}/actions/runs/{run}/rerun-failed-jobs"], write=True)
    elif result["verdict"] in ("pass", "fail"):
        posted = write(["api", f"repos/{REPO}/issues/{number}/comments", "-f",
                        f"body={verdict_body(result, now)}"], write=True)
        result["applied"] = posted.returncode == 0
    return result


def event_pr() -> int | None:
    path = os.environ.get("GITHUB_EVENT_PATH")
    try:
        run = json.loads(Path(path).read_text()).get("workflow_run") or {} if path else {}
        return int((run.get("pull_requests") or [{}])[0].get("number"))
    except (OSError, ValueError, TypeError, AttributeError):
        return None


def main(argv: list[str]) -> int:
    import argparse
    parser = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0])
    parser.add_argument("--pr", type=int, help="PR number (default: the workflow_run event's PR)")
    parser.add_argument("--apply", action="store_true", help="post the verdict / rerun (default: print only)")
    args = parser.parse_args(argv)
    number = args.pr or event_pr()
    if number is None:
        print(json.dumps({"verdict": "no-pr"}))
        return 0
    import time
    print(json.dumps(verify(number, apply=args.apply, now=time.time()), sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
