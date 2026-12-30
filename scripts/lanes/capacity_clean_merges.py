"""Clean-merge denominator and tokens per clean merge (read-only).

A clean merge entered the merge queue once and is not a review-escapes origin.
tokensPerCleanMerge divides receipt tokens by that denominator. GitHub
timelineItems.totalCount ignores itemTypes, so admission counts use
AddedToMergeQueueEvent nodes, never totalCount.

api-budget: github-user-graphql 20/hr - one 7d merged-PR GraphQL search, up to 7 pages of 100, per CLI report
"""
from __future__ import annotations

import argparse
import json
import math
import os
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

WINDOW_DAYS = 7
DAY_S = 86400
QUEUE_ADD_CAP = 20
REPO_ROOT = Path(__file__).resolve().parents[2]
SCRIPTS = Path(__file__).resolve().parents[1]
DEFAULT_ESCAPES = REPO_ROOT / "docs/metrics/review-escapes-latest.json"
ADMISSION_QUERY = """query($q:String!,$after:String){
  search(query:$q,type:ISSUE,first:100,after:$after){
    issueCount pageInfo{hasNextPage endCursor}
    nodes{... on PullRequest{
      number title url author{login} mergedBy{login} headRefName headRefOid
      mergeCommit{oid} baseRefName createdAt updatedAt mergedAt body
      adds: timelineItems(itemTypes:[ADDED_TO_MERGE_QUEUE_EVENT], first:20){
        nodes{... on AddedToMergeQueueEvent{createdAt}}
      }
    }}
  }
}"""


def _epoch(value) -> float | None:
    if not isinstance(value, str):
        return None
    try:
        normalized = value.replace("Z", "+00:00")
        return datetime.fromisoformat(normalized).timestamp()
    except ValueError:
        return None


def _nonneg_number(value) -> float | None:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or value < 0:
        return None
    return float(value)


def receipt_tokens(row: dict) -> int | None:
    """Token count from a lane receipt, or None when the receipt does not record tokens."""
    if not isinstance(row, dict):
        return None
    sources = [row]
    for key in ("cost", "usage"):
        nested = row.get(key)
        if isinstance(nested, dict):
            sources.append(nested)
    for source in sources:
        tokens = source.get("tokens")
        if isinstance(tokens, int) and not isinstance(tokens, bool) and tokens >= 0:
            return tokens
        inp = source.get("inputTokens", source.get("input_tokens"))
        out = source.get("outputTokens", source.get("output_tokens"))
        inp_n, out_n = _nonneg_number(inp), _nonneg_number(out)
        if inp_n is None or out_n is None:
            continue
        cached = source.get("cachedTokens", source.get("cacheTokens", source.get("cache_read_input_tokens", 0)))
        cached_n = _nonneg_number(cached)
        if cached_n is None:
            return None
        return int(inp_n + out_n + cached_n)
    return None


def receipt_model(row: dict) -> str | None:
    model = row.get("model") if isinstance(row, dict) else None
    if isinstance(model, str) and model.strip():
        return model.strip()
    return None


def admission_count(row: dict) -> int | None:
    """Queue-add count from AddedToMergeQueueEvent nodes. Never GitHub totalCount."""
    if not isinstance(row, dict):
        return None
    nodes = None
    adds = row.get("adds")
    if isinstance(adds, dict) and isinstance(adds.get("nodes"), list):
        nodes = adds["nodes"]
    elif isinstance(row.get("queueAdds"), list):
        nodes = row["queueAdds"]
    if nodes is not None:
        if len(nodes) >= QUEUE_ADD_CAP:
            return None
        stamps = []
        for node in nodes:
            if not isinstance(node, dict) or _epoch(node.get("createdAt")) is None:
                return None
            stamps.append(node["createdAt"])
        return len(stamps)
    count = row.get("admissionCount")
    if isinstance(count, int) and not isinstance(count, bool) and count >= 0:
        return count
    return None


def escaped_origins(escapes) -> set[int]:
    origins = set()
    rows = escapes.get("escapes") if isinstance(escapes, dict) else escapes
    if not isinstance(rows, list):
        return origins
    for row in rows:
        origin = row.get("originPr") if isinstance(row, dict) else row
        if isinstance(origin, int) and not isinstance(origin, bool) and origin > 0:
            origins.add(origin)
    return origins


def _pr_number(row: dict) -> int | None:
    number = row.get("number") if isinstance(row, dict) else None
    if isinstance(number, int) and not isinstance(number, bool) and number > 0:
        return number
    return None


def _receipt_pr(row: dict) -> int | None:
    if not isinstance(row, dict):
        return None
    raw = row.get("pr")
    if raw is None and isinstance(row.get("result"), dict):
        raw = row["result"].get("pr")
    if isinstance(raw, int) and not isinstance(raw, bool) and raw > 0:
        return raw
    if isinstance(raw, str) and raw.isdigit() and int(raw) > 0:
        return int(raw)
    return None


def clean_merge_figures(merged_rows: list[dict], escapes, receipts: list[dict] | None, *,
                        repository: str = "JovieInc/Jovie", since: float | None = None,
                        until: float | None = None) -> dict:
    """Clean-merge denominator and tokens per clean merge. Missing evidence stays null."""
    escaped = escaped_origins(escapes)
    merged, first, reentered, unknown, escaped_merged, clean = [], [], [], [], [], []
    for row in merged_rows or []:
        number = _pr_number(row)
        if number is None:
            unknown.append(row)
            continue
        if row.get("baseRefName") not in (None, "main"):
            continue
        merged.append(number)
        count = admission_count(row)
        if count is None:
            unknown.append(number)
            continue
        if count == 1:
            first.append(number)
        else:
            reentered.append(number)
            continue
        if number in escaped:
            escaped_merged.append(number)
            continue
        clean.append(number)
    clean_set = set(clean)
    tokens_total = 0
    tokens_missing = 0
    receipts_in_window = 0
    by_model: dict[str, dict] = {}
    creating_model: dict[int, str] = {}
    for row in receipts or []:
        if not isinstance(row, dict) or row.get("repository") not in (None, repository):
            continue
        started = _epoch(row.get("startedAt"))
        if since is not None and (started is None or started < since):
            continue
        if until is not None and started is not None and started > until:
            continue
        receipts_in_window += 1
        model = receipt_model(row) or "unlabeled"
        bucket = by_model.setdefault(model, {"receipts": 0, "tokens": 0, "tokensMissing": 0,
                                             "cleanMerges": 0, "tokensPerCleanMerge": None})
        bucket["receipts"] += 1
        tokens = receipt_tokens(row)
        if tokens is None:
            tokens_missing += 1
            bucket["tokensMissing"] += 1
        else:
            tokens_total += tokens
            bucket["tokens"] += tokens
        pr = _receipt_pr(row)
        category = (row.get("attribution") or {}).get("category") if isinstance(row.get("attribution"), dict) else None
        if pr in clean_set and (category in (None, "autonomous-created") or pr not in creating_model):
            creating_model.setdefault(pr, model)
    unlabeled_clean = 0
    for pr in clean:
        model = creating_model.get(pr)
        if model is None:
            unlabeled_clean += 1
            continue
        by_model.setdefault(model, {"receipts": 0, "tokens": 0, "tokensMissing": 0,
                                    "cleanMerges": 0, "tokensPerCleanMerge": None})
        by_model[model]["cleanMerges"] += 1
    tokens_complete = receipts is not None and tokens_missing == 0
    tokens = tokens_total if tokens_complete else None
    denominator = len(clean)
    ratio = round(tokens / denominator, 3) if tokens is not None and denominator else None
    for model, bucket in by_model.items():
        model_tokens = None if bucket["tokensMissing"] else bucket["tokens"]
        bucket["tokens"] = model_tokens
        bucket["tokensPerCleanMerge"] = (
            round(model_tokens / bucket["cleanMerges"], 3)
            if model_tokens is not None and bucket["cleanMerges"] else None
        )
    if unlabeled_clean:
        by_model.setdefault("unlabeled", {"receipts": 0, "tokens": 0 if tokens_complete else None,
                                          "tokensMissing": 0, "cleanMerges": 0, "tokensPerCleanMerge": None})
        by_model["unlabeled"]["cleanMerges"] += unlabeled_clean
    return {
        "merged": len(merged),
        "firstQueueAttempt": len(first),
        "reentered": len(reentered),
        "unknownAdmission": len(unknown),
        "escaped": len(escaped_merged),
        "cleanMerges": denominator,
        "tokens": tokens,
        "tokensMissingReceipts": tokens_missing if receipts is not None else None,
        "receiptsInWindow": receipts_in_window if receipts is not None else None,
        "tokensPerCleanMerge": ratio,
        "tokensBasis": "receipt-tokens" if tokens_complete else ("receipts-missing" if receipts is None else "incomplete-receipt-tokens"),
        "byModel": dict(sorted(by_model.items())),
        "cleanMergePrs": clean,
        "definition": "merged on the first queue attempt with no escape in review-escapes",
    }


def load_escapes(path: Path | None = None, *, days: int = WINDOW_DAYS, run=subprocess.run) -> dict:
    """Live review-escapes report. Falls back to the committed snapshot only when the scan fails."""
    script = REPO_ROOT / "scripts/review-escapes.mjs"
    try:
        result = run(["node", str(script), "report", "--days", str(days)],
                     capture_output=True, text=True, timeout=120, cwd=str(REPO_ROOT))
        if result.returncode == 0:
            payload = json.loads(result.stdout)
            if isinstance(payload, dict) and payload.get("schema") == "jovie-review-escapes/v1":
                return payload
    except (OSError, subprocess.SubprocessError, ValueError, TypeError):
        pass
    snapshot = Path(path) if path else DEFAULT_ESCAPES
    try:
        payload = json.loads(snapshot.read_text())
    except (OSError, ValueError):
        return {"incomplete": "review-escapes-unreadable"}
    if isinstance(payload, dict) and payload.get("schema") == "jovie-review-escapes/v1":
        return {**payload, "snapshot": True}
    return {"incomplete": "review-escapes-unreadable"}


def collect_queue_admissions(repository: str, since: float, until: float, *, fetch_page=None,
                             timeout_s: float = 180) -> dict:
    """Merged PRs with queue-add nodes. Incomplete GitHub reads return incomplete, never guessed counts."""
    deadline = time.monotonic() + timeout_s
    rows, pages, after = {}, 0, None
    query_since = datetime.fromtimestamp(since, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    query_until = datetime.fromtimestamp(until, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    search = f"repo:{repository} is:pr is:merged merged:{query_since}..{query_until}"

    def remote(cursor):
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise TimeoutError()
        if str(SCRIPTS) not in sys.path:
            sys.path.insert(0, str(SCRIPTS))
        from apiclient.gh import run_gh
        args = ["api", "graphql", "-f", "query=" + ADMISSION_QUERY, "-f", "q=" + search]
        if cursor:
            args.extend(["-f", "after=" + cursor])
        response = run_gh(args, priority="report")
        if response.get("code"):
            raise RuntimeError("github_read_failed")
        data = json.loads(response.get("stdout") or "")
        if not isinstance(data, dict) or data.get("errors"):
            raise RuntimeError("github_graphql_errors")
        return data["data"]["search"]

    fetch = fetch_page or remote
    while True:
        if pages >= 20:
            return {"complete": False, "reason": "max_pages_reached", "prs": list(rows.values())}
        try:
            page = fetch(after)
        except (OSError, ValueError, KeyError, TypeError, RuntimeError, TimeoutError, subprocess.SubprocessError):
            return {"complete": False, "reason": "fetch_failed", "prs": list(rows.values())}
        pages += 1
        if not isinstance(page, dict) or not isinstance(page.get("nodes"), list):
            return {"complete": False, "reason": "malformed_page", "prs": list(rows.values())}
        for node in page["nodes"]:
            if not isinstance(node, dict) or _pr_number(node) is None:
                continue
            merged_at = _epoch(node.get("mergedAt"))
            if merged_at is None or not (since <= merged_at < until):
                continue
            nodes = ((node.get("adds") or {}) if isinstance(node.get("adds"), dict) else {}).get("nodes")
            row = {k: node.get(k) for k in
                   ("number", "title", "url", "author", "mergedBy", "headRefName", "headRefOid",
                    "baseRefName", "createdAt", "updatedAt", "mergedAt", "body")}
            row["adds"] = {"nodes": nodes if isinstance(nodes, list) else None}
            count = admission_count(row)
            if count is not None:
                row["admissionCount"] = count
            rows[node["number"]] = row
        info = page.get("pageInfo") if isinstance(page.get("pageInfo"), dict) else {}
        if not info.get("hasNextPage"):
            break
        after = info.get("endCursor")
        if not after:
            return {"complete": False, "reason": "malformed_page", "prs": list(rows.values())}
    return {"complete": True, "reason": None, "prs": [rows[n] for n in sorted(rows)]}


def load_receipts(state_dir: Path | None = None) -> list[dict] | None:
    state = Path(state_dir or os.environ.get("LANES_STATE") or Path.home() / ".local/state/jovie-lanes")
    path = state / "runs" / "ledger.jsonl"
    if not path.exists():
        return None
    from capacity_metrics import read_ledger_tail
    return read_ledger_tail(path)


def _window_rows(merged_rows: list[dict], since: float, until: float) -> list[dict]:
    kept = []
    for row in merged_rows or []:
        merged_at = _epoch(row.get("mergedAt")) if isinstance(row, dict) else None
        if merged_at is None or since <= merged_at < until:
            kept.append(row)
    return kept


def report_windows(now: float | None = None, *, repository: str = "JovieInc/Jovie",
                   admissions=None, escapes=None, receipts=None, state_dir: Path | None = None) -> dict:
    now = time.time() if now is None else now
    receipt_rows = load_receipts(state_dir) if receipts is None else receipts
    seven_since = now - WINDOW_DAYS * DAY_S
    if admissions is None:
        evidence = collect_queue_admissions(repository, seven_since, now)
    elif callable(admissions):
        evidence = admissions(repository, seven_since, now)
    else:
        evidence = admissions
    escape_report = escapes if isinstance(escapes, dict) else load_escapes(days=WINDOW_DAYS)
    windows = {}
    for label, seconds in (("24h", DAY_S), ("7d", WINDOW_DAYS * DAY_S)):
        since = now - seconds
        if isinstance(evidence, dict) and evidence.get("complete") is False:
            windows[label] = {"incomplete": evidence.get("reason") or "admissions-incomplete",
                              "cleanMerges": None, "tokensPerCleanMerge": None}
            continue
        merged_rows = evidence.get("prs") if isinstance(evidence, dict) else evidence
        if isinstance(escape_report, dict) and escape_report.get("incomplete"):
            windows[label] = {"incomplete": escape_report["incomplete"], "cleanMerges": None, "tokensPerCleanMerge": None}
            continue
        figures = clean_merge_figures(_window_rows(merged_rows or [], since, now), escape_report, receipt_rows,
                                      repository=repository, since=since, until=now)
        figures["window"] = {"since": datetime.fromtimestamp(since, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                             "until": datetime.fromtimestamp(now, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")}
        if isinstance(escape_report, dict) and escape_report.get("snapshot"):
            figures["escapesSource"] = "docs/metrics/review-escapes-latest.json"
        else:
            figures["escapesSource"] = "scripts/review-escapes.mjs"
        windows[label] = figures
    return {"schema": "jovie.capacity-clean-merges/v1", "repository": repository,
            "readAt": datetime.fromtimestamp(now, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "windows": windows}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Print cost metrics plus the clean-merge denominator.")
    parser.add_argument("--repository", default="JovieInc/Jovie")
    parser.add_argument("--state", default=os.environ.get("LANES_STATE"))
    args = parser.parse_args(argv)
    report = report_windows(repository=args.repository, state_dir=Path(args.state) if args.state else None)
    json.dump(report, sys.stdout, indent=2, sort_keys=True)
    sys.stdout.write("\n")
    incomplete = any(isinstance(window, dict) and window.get("incomplete") for window in report["windows"].values())
    return 1 if incomplete else 0


if __name__ == "__main__":
    sys.exit(main())
