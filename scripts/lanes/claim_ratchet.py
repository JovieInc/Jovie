#!/usr/bin/env python3
"""Claim ratchet (JOV-17473, JOV-INV-052): duplicate-key open PRs and over-budget repair heads only shrink.

Two classes from the 2026-12-17 doctrine audit share one fix point, pr-open and the claim system:
44 PRs closed as superseded or duplicate in a month (123 Linear keys with more than one PR), and
one PR took 95 fix claims on a single head SHA. pr-open now refuses a second open PR on a Linear
key (linear_claim) and the lanes refuse a fourth fix claim on one head (repair_budget).
This module measures what is still open against `claim-ratchet.json`:

  duplicateLinearKeys    open PRs beyond the first that hold the same Linear key (branch or title;
                         PR bodies are left out because GitHub times out on them past page one)
  headsOverRepairBudget  open PRs whose current head carries more than REPAIR_CLAIMS_PER_HEAD fix claims

The doctor observes it at most hourly and raises `claim-ratchet` when either count passes its
baseline. `paydown` lowers a baseline to the live count; nothing ever raises one.

api-budget: github-user-graphql 8/hr - doctor observation, one paginated open-PR read (<=8 pages of 25, no PR bodies) per hour
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from atomic_state import atomic_write_text  # noqa: E402
import linear_claim  # noqa: E402
import repair_budget  # noqa: E402

BASELINE_PATH = HERE / "claim-ratchet.json"
SCHEMA = "jovie-claim-ratchet/v1"
METRICS = ("duplicateLinearKeys", "headsOverRepairBudget")
CACHE_FILE = "claim-ratchet.json"
OBSERVE_TTL_S = 3600
ALERT_KEY = "claim-ratchet"
CLAIM_PREFIX = "🤖 lane claim "
QUERY = ("query($endCursor:String){repository(owner:\"JovieInc\",name:\"Jovie\"){pullRequests("
         "states:OPEN,first:25,after:$endCursor){pageInfo{hasNextPage endCursor} nodes{number title "
         "headRefName baseRefName headRefOid createdAt comments(last:100){nodes{body}}}}}}")


def head_claims(pr: dict) -> int:
    """Fix claims on the PR's current head among its last 100 comments."""
    head, count = pr.get("headRefOid"), 0
    for node in ((pr.get("comments") or {}).get("nodes") or []):
        body = str((node or {}).get("body") or "")
        if not body.startswith(CLAIM_PREFIX):
            continue
        fields = dict(part.split("=", 1) for part in body.splitlines()[0].split()[3:] if "=" in part)
        if fields.get("kind") == "fix" and head and fields.get("sha") == head:
            count += 1
    return count


def census(prs: list[dict]) -> dict:
    """Pure: duplicate Linear-key holders and over-budget heads among open PRs. A stack shares
    one key, so a PR whose base is another holder's branch is not a duplicate."""
    holders: dict[str, list[dict]] = {}
    for pr in prs:
        key = linear_claim.linear_key_of(pr)
        if key:
            holders.setdefault(key, []).append(pr)
    duplicates = {}
    for key, rows in holders.items():
        branches = {row.get("headRefName") for row in rows}
        roots = [row for row in rows if row.get("baseRefName") not in branches]
        if len(roots) > 1:
            duplicates[key] = sorted(int(row["number"]) for row in roots)
    over = []
    for pr in prs:
        claims = head_claims(pr)
        if claims > repair_budget.REPAIR_CLAIMS_PER_HEAD:
            over.append({"pr": int(pr["number"]), "head": pr.get("headRefOid"), "claims": claims})
    over.sort(key=lambda row: (-row["claims"], row["pr"]))
    return {
        "duplicateLinearKeys": sum(len(numbers) - 1 for numbers in duplicates.values()),
        "headsOverRepairBudget": len(over),
        "duplicates": dict(sorted(duplicates.items())),
        "overBudget": over,
    }


def load_baseline(path: Path = BASELINE_PATH) -> dict:
    data = json.loads(Path(path).read_text())
    if data.get("schema") != SCHEMA or any(type(data.get(metric)) is not int for metric in METRICS):
        raise ValueError(f"{path}: not a {SCHEMA} baseline")
    return data


def regressions(live: dict, baseline: dict) -> list[str]:
    return [f"{metric} {live[metric]} > baseline {baseline[metric]}"
            for metric in METRICS if live[metric] > baseline[metric]]


def paydown(live: dict, baseline: dict) -> dict:
    """Lower each baseline to the live count; a ratchet never raises."""
    return {**baseline, **{metric: min(baseline[metric], live[metric]) for metric in METRICS}}


def fetch_open_prs(run_gh=None) -> list[dict] | None:
    if run_gh is None:
        sys.path.insert(0, str(HERE.parent))
        from apiclient import run_gh  # noqa: PLC0415  (the one client layer)
    result = run_gh(["api", "graphql", "--paginate", "-f", f"query={QUERY}",
                     "--jq", ".data.repository.pullRequests.nodes[] | tojson"], priority="report")
    if result.get("code") != 0:
        return None
    try:
        # split on newlines only: PR bodies can carry U+2028, which str.splitlines() also splits on
        return [json.loads(line) for line in (result.get("stdout") or "").split("\n") if line.strip()]
    except ValueError:
        return None


def observe(state: Path, now: float, *, fetch=None, fetch_remote: bool = True) -> dict:
    """Doctor observation: the cached census, refreshed at most once per OBSERVE_TTL_S."""
    path = Path(state) / CACHE_FILE
    try:
        cached = json.loads(path.read_text())
    except (OSError, ValueError):
        cached = {}
    fresh = isinstance(cached, dict) and cached.get("at") is not None and now - float(cached["at"]) < OBSERVE_TTL_S
    if fresh or not fetch_remote:
        return {"claimRatchet": cached if isinstance(cached, dict) else {}}
    prs = (fetch or fetch_open_prs)()
    if prs is None:
        block = {**(cached if isinstance(cached, dict) else {}), "error": "open-prs-unreadable", "at": now}
    else:
        live = census(prs)
        try:
            baseline = load_baseline()
            block = {**live, "baseline": {metric: baseline[metric] for metric in METRICS},
                     "regressions": regressions(live, baseline), "at": now}
        except (OSError, ValueError) as error:
            block = {**live, "error": f"baseline-unreadable: {error}", "at": now}
    try:
        atomic_write_text(path, json.dumps(block))
    except OSError:
        pass
    return {"claimRatchet": block}


def judge(obs: dict) -> dict[str, str]:
    block = obs.get("claimRatchet") or {}
    if block.get("regressions"):
        sample = ", ".join(f"{key}: {' '.join(f'#{n}' for n in numbers)}"
                           for key, numbers in list((block.get("duplicates") or {}).items())[:4])
        heads = ", ".join(f"#{row['pr']} ({row['claims']} claims)" for row in (block.get("overBudget") or [])[:4])
        detail = "; ".join(part for part in (sample and f"duplicates {sample}", heads and f"over budget {heads}") if part)
        return {ALERT_KEY: f"claim ratchet regressed (JOV-17473): {'; '.join(block['regressions'])}"
                           + (f"; {detail}" if detail else "")}
    if str(block.get("error") or "").startswith("baseline-unreadable"):
        return {ALERT_KEY: f"claim ratchet cannot judge: {block['error']}"}
    return {}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("cmd", choices=("report", "check", "paydown"))
    args = parser.parse_args(argv)
    prs = fetch_open_prs()
    if prs is None:
        print(json.dumps({"error": "open-prs-unreadable"}))
        return 75
    live, baseline = census(prs), load_baseline()
    if args.cmd == "paydown":
        lowered = paydown(live, baseline)
        if lowered != baseline:
            atomic_write_text(BASELINE_PATH, json.dumps({**lowered, "measuredAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())},
                                                indent=2) + "\n")
        print(json.dumps({metric: lowered[metric] for metric in METRICS}))
        return 0
    found = regressions(live, baseline)
    print(json.dumps({**live, "baseline": {metric: baseline[metric] for metric in METRICS}, "regressions": found}, indent=2))
    return 1 if args.cmd == "check" and found else 0


if __name__ == "__main__":
    sys.exit(main())
