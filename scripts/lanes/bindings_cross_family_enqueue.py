# api-budget: github-app-core 60/hr - up to two paginated REST reads (issue comments, reviews) per enqueue attempt
# api-budget: github-app-graphql 60/hr - one reviewThreads GraphQL read per enqueue attempt
"""Cross-family Capy admission before bindings maintenance enqueue (JOV-18541)."""
from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

_CROSS_FAMILY_GATE = (
    Path(__file__).resolve().parents[1] / "lib" / "lane-bindings-cross-family-gate.mjs"
)
_REVIEW_THREADS_QUERY = (
    'query($owner:String!,$name:String!,$number:Int!){repository(owner:$owner,name:$name){'
    'pullRequest(number:$number){reviewThreads(first:100){nodes{isResolved isOutdated '
    'comments(first:1){nodes{body author{login} originalCommit{oid}}}}}}}}'
)


def _github_json(lane, args: list[str]):
    inject = getattr(lane, "_bindings_cross_family_gh", None)
    if callable(inject):
        listed = inject(args)
    else:
        scripts = str(Path(__file__).resolve().parents[1])
        if scripts not in sys.path:
            sys.path.insert(0, scripts)
        from apiclient.gh import run_gh

        token = os.environ.get("GH_READ_TOKEN")
        env = {**os.environ, "GH_TOKEN": token} if token else None
        done = run_gh(list(args), priority="repair", env=env)
        listed = subprocess.CompletedProcess(
            args, done["code"], done["stdout"], done["stderr"]
        )
    if listed.returncode:
        return None
    try:
        return json.loads(listed.stdout or "null")
    except ValueError:
        return None


def _flatten_github_pages(payload):
    if not isinstance(payload, list):
        return []
    if payload and isinstance(payload[0], list):
        return [row for page in payload for row in page if isinstance(row, dict)]
    return [row for row in payload if isinstance(row, dict)]


def cross_family_enqueue_evidence(lane, binding, pr: dict) -> dict | None:
    owner, name = binding.slug.split("/", 1)
    number = pr["number"]
    comments_raw = _github_json(
        lane, ["api", f"repos/{owner}/{name}/issues/{number}/comments", "--paginate", "--slurp"]
    )
    reviews_raw = _github_json(
        lane, ["api", f"repos/{owner}/{name}/pulls/{number}/reviews", "--paginate", "--slurp"]
    )
    threads_raw = _github_json(
        lane,
        [
            "api", "graphql", "-f", f"query={_REVIEW_THREADS_QUERY}",
            "-F", f"owner={owner}", "-F", f"name={name}", "-F", f"number={number}",
        ],
    )
    if comments_raw is None or reviews_raw is None or threads_raw is None:
        return None
    repository = (threads_raw.get("data") or {}).get("repository") if isinstance(threads_raw, dict) else None
    pull_request = (repository or {}).get("pullRequest") if isinstance(repository, dict) else None
    review_threads = (pull_request or {}).get("reviewThreads") if isinstance(pull_request, dict) else None
    thread_nodes = (review_threads or {}).get("nodes") if isinstance(review_threads, dict) else []
    return {
        "headRefName": pr.get("headRefName") or "",
        "headRefOid": pr.get("headRefOid") or "",
        "body": pr.get("body") or "",
        "authorLogin": pr.get("author") or "",
        "comments": [
            {
                "body": comment.get("body") or "",
                "authorLogin": ((comment.get("user") or {}).get("login")) or "",
                "createdAt": comment.get("created_at") or "",
                "updatedAt": comment.get("updated_at") or "",
            }
            for comment in _flatten_github_pages(comments_raw)
        ],
        "reviews": _flatten_github_pages(reviews_raw),
        "reviewThreadNodes": thread_nodes if isinstance(thread_nodes, list) else [],
    }


def cross_family_allows_enqueue(lane, binding, pr: dict) -> bool:
    evidence = cross_family_enqueue_evidence(lane, binding, pr)
    if evidence is None:
        return False
    gate_script = binding.repo / "scripts" / "lib" / "lane-bindings-cross-family-gate.mjs"
    if not gate_script.is_file():
        gate_script = _CROSS_FAMILY_GATE
    if not gate_script.is_file():
        return False
    completed = subprocess.run(
        ["node", str(gate_script)],
        input=json.dumps(evidence),
        cwd=str(binding.repo),
        capture_output=True,
        text=True,
        check=False,
    )
    return completed.returncode == 0