#!/usr/bin/env python3
"""Index the company canon into GBrain so agents can find Jovie's own rules and decisions.

The knowledge eval of 2026-11-29 found that models answered 0% of questions about Jovie
closed-book and 46% with GBrain search, and that most misses were canon that GBrain never
held (ci canon/AUTOMATION.md, for one, had no page). This copies each canon Markdown file
from the repos below into one GBrain page per file, under knowledge/canon/<repo>/.

The lanes tick on the corpus-owner host (YC_CORPUS_OWNER, default gem) starts one detached
refresh at most every 10 minutes, so a canon edit merged to main reaches GBrain within about
that long. Reads go through the shared GitHub client (ETag cache, so an unchanged directory is
a free 304). A file is rewritten only when its blob sha changes. A file removed from a repo
gets a short "removed" page in place of its old text, so a stale rule can't keep answering.
A listing, fetch or GBrain failure is kept in the state file and raises the doctor's
canon-corpus-refresh alert; it is retried on the next run.

api-budget: github-user-core 24/hr - one canon directory listing per repo (2) every 10 minutes, mostly ETag 304s; plus one file read per changed canon file
api-budget: gbrain 2/hr - a put and a read-back per changed canon file; the first run writes each file once (about 25)
"""
from __future__ import annotations

import argparse
import base64
import json
import re
import subprocess
import sys
import time
import urllib.parse
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

SCHEMA = "jovie.gbrain.company-canon/v1"
STATE_SCHEMA = "jovie.canon-corpus-refresh/v1"
STATE_FILE = "canon-corpus.json"
REFRESH_INTERVAL_S = 10 * 60
RETRY_S = 30 * 60
SLUG_PREFIX = "knowledge/canon/"
# (label, repository, directory). Order matters only for the report.
REPOS = (("jovie", "JovieInc/jovie", "canon"), ("ci", "JovieInc/ci", "canon"))
MAX_BYTES = 400_000


def gh_fetch(path: str):
    """One GitHub REST read through the shared client (budget, breaker, ETag cache). Polling
    priority, so it is shed before any merge or repair work. Refused under the release self-test."""
    import yc_corpus
    yc_corpus.refuse_in_selftest(f"network fetch: github {path}")
    scripts = str(Path(__file__).resolve().parents[1])
    if scripts not in sys.path:
        sys.path.insert(0, scripts)
    from apiclient.gh import run_gh
    done = run_gh(["api", path], priority="poll")
    if done["code"] != 0:
        raise RuntimeError(((done.get("stderr") or done.get("stdout") or "").strip()[-160:]) or f"gh exit {done['code']}")
    return json.loads(done["stdout"] or "null")


def slug_for(label: str, path: str) -> str:
    stem = path.rsplit("/", 1)[-1].rsplit(".", 1)[0]
    rest = path.split("/", 1)[1].rsplit(".", 1)[0] if "/" in path else stem
    return SLUG_PREFIX + label + "/" + re.sub(r"[^a-z0-9/]+", "-", rest.lower()).strip("-/")


def title_of(text: str, path: str) -> str:
    match = re.search(r"^#\s+(.+?)\s*$", text, re.M)
    return match.group(1) if match else path


def render(label: str, repo: str, entry: dict, text: str, day: str) -> tuple[str, str, str]:
    path, day = entry["path"], day[:10]
    title = title_of(text, path)
    values = {
        "schema": SCHEMA, "type": "company-canon", "record_kind": "canon-copy",
        "repository": repo, "path": path, "blob_sha": entry["sha"],
        "source_url": entry.get("html_url") or f"https://github.com/{repo}/blob/main/{path}",
        "retrieved_at": day, "tags": ["canon", "jovie-company", label],
    }
    frontmatter = "\n".join(f"{key}: {json.dumps(value, ensure_ascii=False)}" for key, value in values.items())
    body = (f"---\n{frontmatter}\n---\n\n"
            f"> Company canon: {repo} {path}, version {entry['sha'][:12]}, copied {day}. "
            "The repository file is the source of truth; this page is its search copy.\n\n"
            f"{text.strip()}\n")
    return slug_for(label, path), title, body


def render_removed(label: str, repo: str, path: str, title: str, day: str) -> tuple[str, str, str]:
    day = day[:10]
    values = {"schema": SCHEMA, "type": "company-canon", "record_kind": "canon-removed",
              "repository": repo, "path": path, "removed_at": day, "tags": ["canon", "jovie-company", label]}
    frontmatter = "\n".join(f"{key}: {json.dumps(value, ensure_ascii=False)}" for key, value in values.items())
    body = (f"---\n{frontmatter}\n---\n\n# Removed canon: {title}\n\n"
            f"{repo} {path} was removed from the canon by {day}. Don't rely on its earlier text.\n")
    return slug_for(label, path), f"Removed canon: {title}", body


def decode(entry: dict) -> str:
    if entry.get("encoding") != "base64" or entry.get("content") is None:
        raise RuntimeError(f"unexpected content encoding {entry.get('encoding')!r}")
    return base64.b64decode(entry["content"]).decode("utf-8")


def refresh(state: dict, *, put, fetch=gh_fetch, day: str) -> dict:
    """Bring knowledge/canon/ in line with each repo's canon directory. `day` is the run's ISO
    time. `state` is updated in place (repo:path -> blob sha and slug). Returns changed/unchanged/removed counts and failures;
    a GitHub or GBrain failure is reported, never skipped, and the file is retried next run."""
    files = state.setdefault("files", {})
    changed = unchanged = removed = 0
    failures: list[str] = []
    for label, repo, directory in REPOS:
        quoted = urllib.parse.quote(directory)
        try:
            listing = fetch(f"repos/{repo}/contents/{quoted}?ref=main")
            if not isinstance(listing, list):
                raise RuntimeError("canon listing is not a directory")
        except Exception as error:
            failures.append(f"canon:{label}: listing {type(error).__name__}: {error}"[:300])
            continue
        seen = set()
        for entry in sorted(listing, key=lambda item: item.get("path", "")):
            path = entry.get("path", "")
            if entry.get("type") != "file" or not path.lower().endswith(".md"):
                continue
            key = f"{repo}:{path}"
            seen.add(key)
            previous = files.get(key, {})
            if previous.get("sha") == entry.get("sha") and previous.get("status") == "indexed":
                unchanged += 1
                continue
            if (entry.get("size") or 0) > MAX_BYTES:
                failures.append(f"canon:{label}: {path} is {entry['size']} bytes, over {MAX_BYTES}")
                continue
            try:
                text = decode(fetch(f"repos/{repo}/contents/{urllib.parse.quote(path)}?ref=main"))
            except Exception as error:
                failures.append(f"canon:{label}: {path} fetch {type(error).__name__}: {error}"[:300])
                continue
            slug, title, body = render(label, repo, entry, text, day)
            ok, error = put(slug, title, body)
            if not ok:
                failures.append(f"canon:{label}: {slug}: gbrain write failed: {error}"[:300])
                continue
            files[key] = {"sha": entry["sha"], "slug": slug, "title": title, "status": "indexed", "at": day}
            changed += 1
        for key, record in list(files.items()):
            if not key.startswith(repo + ":") or key in seen or record.get("status") != "indexed":
                continue
            path = key.split(":", 1)[1]
            slug, title, body = render_removed(label, repo, path, record.get("title") or path, day)
            ok, error = put(slug, title, body)
            if not ok:
                failures.append(f"canon:{label}: {slug}: gbrain write failed: {error}"[:300])
                continue
            files[key] = {**record, "status": "removed", "at": day}
            removed += 1
    result = {"status": "failed" if failures else "ok", "changed": changed, "unchanged": unchanged,
              "removed": removed, "failures": failures[:20]}
    return result


def run_once(state_path: Path, *, put=None, fetch=gh_fetch, now: float | None = None) -> dict:
    import yc_corpus
    now = now or time.time()
    state = yc_corpus.read_state_schema(state_path, STATE_SCHEMA)
    result = refresh(state, put=put or yc_corpus.gbrain_put, fetch=fetch, day=yc_corpus.now_iso(now))
    state["lastRun"] = {**result, "at": yc_corpus.now_iso(now)}
    state["nextAttemptAt"] = now + (RETRY_S if result["failures"] else REFRESH_INTERVAL_S)
    yc_corpus.write_state(state_path, state)
    return result


def tick(state_dir: Path, spawn=None, now: float | None = None) -> dict:
    """Same contract as yc_corpus.tick: at most one detached refresh per interval, never under
    the release self-test, and a spawn failure is written to the state file, then raised."""
    import lifecycle
    import yc_corpus
    if spawn is None:
        if yc_corpus.selftest():
            return {"status": "selftest-skipped"}
        spawn = subprocess.Popen
    now = now or time.time()
    path = state_dir / STATE_FILE
    state = yc_corpus.read_state_schema(path, STATE_SCHEMA)
    if now < float(state.get("nextAttemptAt", 0)):
        return {"status": "current", "lastRun": state.get("lastRun"), "nextAttemptAt": state.get("nextAttemptAt")}
    state["scheduledAt"] = yc_corpus.now_iso(now)
    state["nextAttemptAt"] = now + RETRY_S  # a refresh that never finishes is retried, not lost
    yc_corpus.write_state(path, state)
    try:
        spawn([sys.executable, str(Path(__file__)), "refresh", "--state", str(path)], stdin=subprocess.DEVNULL,
              stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True,
              **lifecycle.spawn_kwargs())
    except Exception as error:
        state["lastRun"] = {"status": "failed", "at": yc_corpus.now_iso(now),
                            "failures": [f"spawn: {type(error).__name__}: {error}"]}
        yc_corpus.write_state(path, state)
        raise
    return {"status": "scheduled", "scheduledAt": state["scheduledAt"], "lastRun": state.get("lastRun")}


def knowledge_ticks(state_dir: Path, host: str) -> dict:
    """The lanes tick's knowledge refreshers on the corpus-owner host: the YC corpus (daily) and the
    company canon (10 minutes). Each reports under its own key; one failing never stops the other."""
    import os
    import yc_corpus
    owner = os.environ.get("YC_CORPUS_OWNER", "gem").split(".")[0]
    out: dict = {}
    for key, run in (("ycCorpus", yc_corpus.tick), ("canonCorpus", tick)):
        try:
            out[key] = run(state_dir) if host == owner else {"status": "not-owner", "owner": owner}
        except Exception as error:
            out[key + "Error"] = f"{type(error).__name__}: {error}"[:200]
    return out


def main(argv: list[str] | None = None) -> int:
    import lifecycle
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    sub = parser.add_subparsers(dest="command", required=True)
    command = sub.add_parser("refresh")
    command.add_argument("--state", type=Path, default=Path.home() / ".local/state/jovie-lanes" / STATE_FILE)
    args = parser.parse_args(argv)
    try:
        with lifecycle.Guard(args.state.parent):
            result = run_once(args.state)
            print(json.dumps(result, indent=2))
            return 0 if result["status"] == "ok" else 1
    except lifecycle.AdmissionHeld as error:
        print(f"lifecycle admission held: {error}", file=sys.stderr)
        return 75


if __name__ == "__main__":
    sys.exit(main())
