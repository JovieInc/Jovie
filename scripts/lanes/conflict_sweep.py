"""Repair PRs that a landing on main just made conflicting, with no model.

2026-11-29: 23 of 47 ready PRs conflicted with main at once, while the merge queue
itself merged 49 of 54 entries. The repair loop, not the queue, was the bottleneck:
conflicts emit no CI failure, so nothing woke a fixer, and the lane host repairs one
PR per pass. Most of those conflicts were two PRs each adding an entry to the same
registry (a packed test-path line in scripts/ci-fast-lanes.mjs, a file-to-route block
in .github/scripts/pr-visual-capture-surfaces.mjs).

Lane Fix Relay runs this on every push to main, for every open, ready,
same-repository PR:
1. Tree tier, no checkout: `git merge-tree` with diff3 markers and histogram
   alignment, then per hunk: two insertions over an empty base are unioned (main
   first); a hunk that only touches comments takes main; any other hunk goes to the
   lane text resolvers (quoted lists, packed test paths). Every hunk must resolve and
   the file must still parse (json, compile(), node --check), or the PR is left alone.
2. Inside a time budget, for what is left: when the root pnpm-lock.yaml is the only
   conflicted file, take main's lockfile and run the pinned pnpm with
   `install --lockfile-only` over the merged manifests (hosted runs too; a failure
   leaves the PR with reason lockfile-regen-failed). Otherwise the lane worktree ladder
   (&& chains, identifier lists, node:test blocks, contained-by-main edits). The
   hosted run passes --tree-only: the ladder needs a full checkout, and the lane host
   runs it for every PR left labeled `lane-fix-conflict`.

Safety:
- Resolver code comes from trusted main and PR code never runs: git only (no hooks,
  no regenerators), and the syntax checks only parse. The one exception, the lockfile
  regen, runs the version-pinned pnpm with --ignore-scripts and --ignore-pnpmfile in a
  temp dir holding only manifests, workspace, patches and main's lockfile, with no
  tokens in its environment, and only when .npmrc and .pnpmfile.cjs match main's.
- No union for generated state, migrations or manifests (NO_UNION_PATHS), or when
  both sides add the same line.
- The push is a plain fast-forward of the PR branch (never forced), and a live lane
  claim on the head skips it, so a worker's commits are never overwritten.
- The merged head runs the PR's full CI before it can queue.
- A PR nothing here can merge keeps `lane-fix-conflict` (pr_events labels it in
  the same run), so the lane host or its owner still has it.

Usage: conflict_sweep.py --repo DIR --prs prs.json [--tree-only | --budget-seconds N] [--push] [--receipt F]
prs.json is `gh pr list --json number,headRefName,headRefOid,isDraft,
isCrossRepository,labels,baseRefName` output, and origin/main must be fetched.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import fix_red_classes  # noqa: E402
from atomic_state import atomic_write_text  # noqa: E402
import fix_red_source_edits  # noqa: E402
from fix_red_conflict_resolvers import merge_additive_quoted_entries  # noqa: E402

HOLD_LABELS = frozenset({"do-not-ready", "queue-poison", "wip-override", "needs-outside-review"})
CONFLICT_LABEL = "lane-fix-conflict"

_TEST_PATH = r"[\w@.()\[\]/-]+\.(?:test|spec)\.[cm]?[jt]sx?"
_PATH_RUN = re.compile(rf"(?<![\w@.()\[\]/-])(?P<paths>{_TEST_PATH}(?: {_TEST_PATH})*)(?![\w@.()\[\]/-])")


def _split_path_line(line: str):
    """(prefix, [paths], suffix) around the first run of space-joined test paths."""
    match = _PATH_RUN.search(line)
    if match is None:
        return None
    return line[:match.start()], match.group("paths").split(" "), line[match.end():]


def merge_space_joined_paths(ours: str, theirs: str) -> str | None:
    """Union one hunk whose lines differ only in a run of space-joined test paths.

    `'a.test.mjs b.test.mjs',` catalog rows and `vitest run a.test.mjs b.test.mjs --flags`
    commands pack several paths on one line, so two PRs that each add a test always
    collide there. Main's order stays, then head-only paths. Lines must pair up one
    to one with the same text around the paths; anything else returns None."""
    if not str(ours or "").endswith("\n") or not str(theirs or "").endswith("\n"):
        return None
    head, main = ours[:-1].split("\n"), theirs[:-1].split("\n")
    if len(head) != len(main):
        return None
    merged, changed = [], False
    for left, right in zip(head, main):
        if left == right:
            merged.append(right)
            continue
        a, b = _split_path_line(left), _split_path_line(right)
        if a is None or b is None or a[0] != b[0] or a[2] != b[2]:
            return None
        if len(set(a[1])) != len(a[1]) or len(set(b[1])) != len(b[1]):
            return None
        if [p for p in a[1] if p in b[1]] != [p for p in b[1] if p in a[1]]:
            return None  # a reordered shared path needs review
        merged.append(b[0] + " ".join(dict.fromkeys([*b[1], *a[1]])) + b[2])
        changed = True
    return "\n".join(merged) + "\n" if changed else None


# The space-joined merge goes first: it is the narrowest, and the quoted-entry merge
# would keep both packed rows whole and run their shared paths twice.
HUNK_RESOLVERS = (
    merge_space_joined_paths,
    merge_additive_quoted_entries,
    fix_red_classes.merge_additive_quoted_path_line,
)


def resolve_hunks_text(text: str) -> str | None:
    """Resolve every conflict hunk in a file, each by the first hunk resolver that reads it."""
    hunk_re = fix_red_classes._NARROWED_HUNK  # noqa: SLF001 - one shared marker grammar
    if "<<<<<<<" not in str(text or ""):
        return None
    hunks = list(hunk_re.finditer(text))
    rest = hunk_re.sub("", text)
    if not hunks or "<<<<<<<" in rest or ">>>>>>>" in rest or "\n=======\n" in "\n" + rest:
        return None
    pieces, last = [], 0
    for hunk in hunks:
        merged = next((out for fn in HUNK_RESOLVERS
                       if (out := fn(hunk.group("ours"), hunk.group("theirs"))) is not None), None)
        if merged is None:
            return None
        pieces += [text[last:hunk.start()], merged]
        last = hunk.end()
    pieces.append(text[last:])
    return "".join(pieces)


def git_only(args, cwd=None, timeout=600, env=None, log=None, **_):
    """The resolvers' command runner: git only, never a push, never PR code."""
    if not args or Path(args[0]).name != "git" or "push" in args[1:3]:
        return subprocess.CompletedProcess(args, 1, "", "conflict sweep runs git only")
    return subprocess.run(["git", "-c", "core.hooksPath=/dev/null", *args[1:]], cwd=cwd,
                          timeout=timeout, env=env, text=True, capture_output=True, check=False)


# ---------------------------------------------------------------- tree tier (no worktree)

# merge-tree with diff3 markers and histogram alignment: two PRs that each insert a block at
# the same spot come back as whole blocks over an empty base, which a union merges exactly.
MERGE_TREE = ["git", "-c", "merge.conflictStyle=diff3", "merge-tree", "--write-tree", "--no-messages",
              "-X", "diff-algorithm=histogram"]
_DIFF3_HUNK = re.compile(
    r"^<<<<<<< [^\n]*\n(?P<main>.*?)^\|\|\|\|\|\|\| [^\n]*\n(?P<base>.*?)^=======\n(?P<head>.*?)^>>>>>>> [^\n]*(?:\n|\Z)",
    re.M | re.S)
# Files a union could leave valid but wrong: generated state, migrations, dependency manifests.
NO_UNION_PATHS = re.compile(
    r"(?:^|/)(?:drizzle|migrations?|__snapshots__)/|(?:^|/)package\.json$|lock|\.gen\.|\.snap$|snapshot", re.I)
UNION_SUFFIXES = (".mjs", ".js", ".cjs", ".ts", ".tsx", ".jsx", ".mts", ".py", ".json", ".md")
_TRIVIAL_LINE = re.compile(r"^[\W_]*$|^(?:continue|break|return);$")
_COMMENT_LINE = re.compile(r"^\s*(?://|#(?!!)|/?\*|\*/)")


def _shared_content_lines(main: str, head: str) -> bool:
    """True when both inserted blocks carry the same non-trivial line (a duplicate entry or key)."""
    seen = {line.strip() for line in main.splitlines() if not _TRIVIAL_LINE.match(line.strip())}
    return any(line.strip() in seen for line in head.splitlines() if not _TRIVIAL_LINE.match(line.strip()))


def _comment_only(*sides: str) -> bool:
    lines = [line for side in sides for line in side.splitlines() if line.strip()]
    return bool(lines) and all(_COMMENT_LINE.match(line) for line in lines)


def _balanced(text: str) -> bool:
    """Brackets balance outside quotes and line comments (a regex literal can only make this fail closed)."""
    depth, quote, i, pairs = [], None, 0, {")": "(", "]": "[", "}": "{"}
    while i < len(text):
        ch = text[i]
        if quote:
            if ch == "\\":
                i += 1
            elif ch == quote or (ch == "\n" and quote != "`"):
                quote = None
        elif ch in "'\"`":
            quote = ch
        elif text.startswith("//", i) or (ch == "#" and text[i - 1:i] in ("", "\n", " ")):
            nl = text.find("\n", i)
            i = len(text) if nl < 0 else nl
            continue
        elif ch in "([{":
            depth.append(ch)
        elif ch in ")]}":
            if not depth or depth.pop() != pairs[ch]:
                return False
        i += 1
    return not depth and quote is None


def resolve_diff3_hunk(main: str, base: str, head: str, path: str = "") -> tuple[str, str] | None:
    """(merged text, class) for one diff3 hunk, or None when it needs review."""
    if not base:
        if main == head:
            return main, "same-insert"
        prose = path.endswith(".md")
        if (main.endswith("\n") and head.endswith("\n") and (prose or (_balanced(main) and _balanced(head)))
                and not _shared_content_lines(main, head)):
            return main + head, "insert-union"
        return None
    if _comment_only(main, base, head):
        return main, "comment-only"
    for fn in HUNK_RESOLVERS:  # the lane text resolvers read (head, main) and keep main's order
        merged = fn(head, main)
        if merged is not None:
            return merged, fn.__name__
    return None


def _syntax_ok(path: str, text: str) -> bool:
    """Parse, never run: json.loads, compile(), node --check. No checker means brackets only."""
    if path.endswith(".json"):
        try:
            json.loads(text)
            return True
        except ValueError:
            return False
    if path.endswith(".py"):
        try:
            compile(text, path, "exec", dont_inherit=True)
            return True
        except (SyntaxError, ValueError):
            return False
    if path.endswith((".mjs", ".js", ".cjs")) and shutil.which("node"):
        with tempfile.TemporaryDirectory() as tmp:
            probe = Path(tmp) / Path(path).name
            atomic_write_text(probe, text)
            return subprocess.run(["node", "--check", str(probe)], capture_output=True,
                                  timeout=60, check=False).returncode == 0
    return path.endswith(".md") or _balanced(text)


def resolve_file_text(path: str, text: str) -> tuple[str, set[str]] | None:
    hunks = list(_DIFF3_HUNK.finditer(text))
    rest = _DIFF3_HUNK.sub("", text)
    if not hunks or any(m in rest for m in ("<<<<<<< ", ">>>>>>> ", "||||||| ")):
        return None
    pieces, last, used = [], 0, set()
    for hunk in hunks:
        out = resolve_diff3_hunk(hunk.group("main"), hunk.group("base"), hunk.group("head"), path)
        if out is None:
            return None
        if out[1] == "insert-union" and (NO_UNION_PATHS.search(path) or not path.endswith(UNION_SUFFIXES)):
            return None
        pieces += [text[last:hunk.start()], out[0]]
        last = hunk.end()
        used.add(out[1])
    pieces.append(text[last:])
    merged = "".join(pieces)
    return (merged, used) if _syntax_ok(path, merged) else None


def tree_merge(repo: Path, head: str, main: str = "origin/main") -> tuple[str, list[str]] | None:
    """(tree with markers, conflicted paths) from merge-tree; None on error, (tree, []) when clean."""
    out = git_only([*MERGE_TREE, "--name-only", main, head], cwd=repo)
    if out.returncode not in (0, 1):
        return None
    lines = out.stdout.splitlines()
    return lines[0], [line for line in lines[1:] if line]


def resolve_tree(repo: Path, head: str, main_sha: str, message: str) -> tuple[str, list[str]] | None:
    """A merge commit (parents head, main) that resolves every conflict hunk, or None."""
    merged = tree_merge(repo, head, main_sha)
    if merged is None or not merged[1]:
        return None
    tree, files = merged
    resolved, used = {}, set()
    for path in files:
        listed = git_only(["git", "ls-tree", tree, "--", path], cwd=repo).stdout.split()
        if len(listed) < 4 or listed[1] != "blob" or listed[0] not in ("100644", "100755"):
            return None  # deleted, renamed or binary on one side: not a text hunk
        blob = subprocess.run(["git", "cat-file", "blob", listed[2]], cwd=repo, capture_output=True, check=False)
        try:
            text = blob.stdout.decode("utf-8")
        except UnicodeDecodeError:
            return None
        if text.startswith("version https://git-lfs"):
            return None  # an LFS pointer: the content lives elsewhere
        out = resolve_file_text(path, text)
        if out is None:
            return None
        resolved[path] = (listed[0], out[0])
        used |= out[1]
    sha = _commit_merge(repo, tree, resolved, head, main_sha,
                        f"{message}\n\nConflict sweep (no model): {', '.join(sorted(used))} in {', '.join(files)}")
    return (sha, sorted(used)) if sha else None


def _commit_merge(repo: Path, tree: str, resolved: dict, head: str, main_sha: str, message: str) -> str | None:
    """A merge commit (parents head, main): the merge-tree output with each conflicted path replaced."""
    with tempfile.TemporaryDirectory() as tmp:
        env = {**os.environ, "GIT_INDEX_FILE": str(Path(tmp) / "index")}
        if git_only(["git", "read-tree", tree], cwd=repo, env=env).returncode:
            return None
        for path, (mode, text) in resolved.items():
            blob = subprocess.run(["git", "hash-object", "-w", "--stdin", "--no-filters"], cwd=repo,
                                  input=text.encode(), capture_output=True, check=False)
            sha = blob.stdout.decode().strip()
            if blob.returncode or git_only(["git", "update-index", "--cacheinfo", f"{mode},{sha},{path}"],
                                           cwd=repo, env=env).returncode:
                return None
        new_tree = git_only(["git", "write-tree"], cwd=repo, env=env).stdout.strip()
    commit = git_only(["git", "commit-tree", new_tree, "-p", head, "-p", main_sha, "-m", message], cwd=repo)
    sha = commit.stdout.strip()
    return sha if commit.returncode == 0 and sha else None


# Generated files with a known regenerate step. Only the root pnpm lockfile qualifies today:
# `pnpm install --lockfile-only` is the repo's own way to write it. A conflict that touches
# anything else (source, migrations, Drizzle snapshots, other generated files) never comes here.
LOCKFILE = "pnpm-lock.yaml"
# What a lockfile-only install reads: the workspace, every manifest, settings and patches.
_LOCKFILE_INPUTS = re.compile(r"^(?:pnpm-workspace\.yaml|\.npmrc|(?:[^/]+/)*package\.json|patches/.+)$")
# Files that steer the registry or run code inside pnpm: a PR's copy must match main's.
_LOCKFILE_TRUSTED = (".npmrc", ".pnpmfile.cjs")
# pnpm sees only these variables: no tokens, no NODE_OPTIONS.
_PNPM_ENV = ("PATH", "HOME", "LANG", "LC_ALL", "TMPDIR", "PNPM_HOME", "XDG_CACHE_HOME", "XDG_DATA_HOME")
LOCKFILE_TIMEOUT = 240


def _blob_at(repo: Path, spec: str) -> bytes | None:
    out = subprocess.run(["git", "cat-file", "blob", spec], cwd=repo, capture_output=True, check=False)
    return out.stdout if out.returncode == 0 else None


def regenerate_lockfile(repo: Path, tree: str, main_sha: str) -> tuple[str | None, str]:
    """(new lockfile, "") from main's lockfile plus the merged manifests, or (None, why not)."""
    for path in _LOCKFILE_TRUSTED:
        if _blob_at(repo, f"{tree}:{path}") != _blob_at(repo, f"{main_sha}:{path}"):
            return None, f"{path} differs from main"
    inputs = {}
    for line in git_only(["git", "ls-tree", "-r", "--full-tree", tree], cwd=repo).stdout.splitlines():
        meta, _, path = line.partition("\t")
        mode, kind, sha = meta.split()
        if kind == "blob" and mode in ("100644", "100755") and _LOCKFILE_INPUTS.match(path):
            inputs[path] = sha
    # A blobless clone fetches each missing blob on first read: ask for them all in one round trip.
    git_only(["git", "fetch", "-q", "--no-tags", "--no-write-fetch-head", "origin", *sorted(set(inputs.values()))],
             cwd=repo)
    try:
        pin = json.loads(_blob_at(repo, f"{tree}:package.json") or b"{}").get("packageManager", "")
    except ValueError:
        pin = ""
    if not pin.startswith("pnpm@"):
        return None, "no pnpm pin in package.json"
    version = pin[len("pnpm@"):].split("+")[0]
    main_lock = _blob_at(repo, f"{main_sha}:{LOCKFILE}")
    if main_lock is None:
        return None, "main has no lockfile"
    pnpm = os.environ.get("CONFLICT_SWEEP_PNPM", "pnpm")
    env = {key: os.environ[key] for key in _PNPM_ENV if key in os.environ}
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        for path, sha in inputs.items():
            data = _blob_at(repo, sha)
            if data is None:
                return None, f"unreadable {path}"
            (root / path).parent.mkdir(parents=True, exist_ok=True)
            (root / path).write_bytes(data)
        (root / LOCKFILE).write_bytes(main_lock)
        try:
            found = subprocess.run([pnpm, "--version"], cwd=root, env=env, text=True, capture_output=True,
                                   check=False, timeout=60).stdout.strip()
            if found != version:
                return None, f"pnpm {found or 'missing'} is not the pinned {version}"
            out = subprocess.run([pnpm, "install", "--lockfile-only", "--ignore-scripts", "--ignore-pnpmfile",
                                  "--no-frozen-lockfile"], cwd=root, env=env, text=True, capture_output=True,
                                 check=False, timeout=LOCKFILE_TIMEOUT)
        except (OSError, subprocess.TimeoutExpired) as error:
            return None, f"pnpm: {type(error).__name__}"
        if out.returncode:
            return None, f"pnpm exited {out.returncode}"
        text = (root / LOCKFILE).read_text(encoding="utf-8")
    if re.search(r"^(<<<<<<<|=======|>>>>>>>)", text, re.M):
        return None, "markers left in lockfile"
    return text, ""


def resolve_lockfile(repo: Path, head: str, main_sha: str, message: str) -> tuple[str | None, str]:
    """A merge commit whose only conflict, the root lockfile, is regenerated; else (None, why not)."""
    merged = tree_merge(repo, head, main_sha)
    if merged is None or merged[1] != [LOCKFILE]:
        return None, "not a lockfile-only conflict"
    tree = merged[0]
    listed = git_only(["git", "ls-tree", tree, "--", LOCKFILE], cwd=repo).stdout.split()
    if len(listed) < 4 or listed[1] != "blob":
        return None, "lockfile deleted on one side"
    text, why = regenerate_lockfile(repo, tree, main_sha)
    if text is None:
        return None, why
    sha = _commit_merge(repo, tree, {LOCKFILE: (listed[0], text)}, head, main_sha,
                        f"{message}\n\nConflict sweep (no model): {LOCKFILE} regenerated from main's copy "
                        "with pnpm install --lockfile-only")
    return (sha, "") if sha else (None, "commit failed")



def _ladder():
    """Resolver classes in try order. Each gets a fresh merge from the PR head."""
    import lane_runner  # heavy; loaded only when a PR conflicts

    lane_runner.sh = git_only  # the lane resolvers push through lane_runner.sh

    def additive(worktree, branch, log):
        return fix_red_source_edits.resolve_additive_list_conflict(
            worktree, branch, log, sh=git_only, merge_entries=resolve_hunks_text, push=False)

    return (
        ("additive-list", additive),
        ("and-chain", lane_runner.resolve_and_chain_conflict),
        ("identifier-list", lane_runner.resolve_identifier_list_conflict),
        ("narrowed-preflight", lane_runner.resolve_narrowed_preflight_conflict),
        ("contained-by-main", lane_runner.resolve_contained_by_main_conflict),
    )


def eligible(pr: dict) -> bool:
    labels = {label.get("name") for label in pr.get("labels") or []}
    return (not pr.get("isDraft") and not pr.get("isCrossRepository")
            and pr.get("baseRefName", "main") == "main" and not labels & HOLD_LABELS)


def conflicted_files(repo: Path, head: str) -> list[str] | None:
    """Files that conflict when `head` merges origin/main; [] when clean, None on error."""
    out = git_only(["git", "merge-tree", "--write-tree", "--name-only", "--no-messages",
                    "origin/main", head], cwd=repo)
    if out.returncode == 0:
        return []
    if out.returncode != 1:
        return None
    return [line for line in out.stdout.splitlines()[1:] if line]


def _markers_left(worktree: Path) -> bool:
    out = git_only(["git", "grep", "-l", "-E", "^(<<<<<<<|>>>>>>>) ", "HEAD", "--"], cwd=worktree)
    return out.returncode == 0 and bool(out.stdout.strip())


def _push(cwd: Path, commit: str, branch: str) -> bool:
    """A plain fast-forward of the PR branch: a head that moved since the read rejects it."""
    return subprocess.run(
        ["git", "-c", "core.hooksPath=/dev/null", "push", "-q", "origin", f"{commit}:refs/heads/{branch}"],
        cwd=cwd, text=True, capture_output=True, check=False, timeout=300).returncode == 0


def _deliver(cwd: Path, pr: dict, commit: str, cls: str, files: list[str], *, push: bool, claimed) -> dict:
    row = {"pr": pr["number"], "result": "resolved", "class": cls, "files": files, "pushed": False, "commit": commit}
    if not push:
        return row
    if claimed(pr):  # a live lane claim owns this head: leave the merge to that worker
        return {**row, "result": "claimed"}
    pushed = _push(cwd, commit, pr["headRefName"])
    return {**row, "result": "resolved" if pushed else "push-rejected", "pushed": pushed}


def repair(repo: Path, pr: dict, log, *, push: bool, claimed=lambda _pr: False, ladder: bool = True,
           regen: bool = True) -> dict:
    """Tree tier first (no checkout, about a second); then a lockfile regen or the worktree ladder when asked."""
    number, branch, sha = pr["number"], pr["headRefName"], pr["headRefOid"]
    files = conflicted_files(repo, sha)
    if files is None:
        return {"pr": number, "result": "error", "detail": "merge-tree failed"}
    if not files:
        return {"pr": number, "result": "clean"}
    main_sha = git_only(["git", "rev-parse", "origin/main"], cwd=repo).stdout.strip()
    tree = resolve_tree(repo, sha, main_sha, f"Merge origin/main into {branch}")
    if tree is not None:
        return _deliver(repo, pr, tree[0], "tree:" + "+".join(tree[1]), files, push=push, claimed=claimed)
    if files == [LOCKFILE]:
        # The ladder has nothing for a lockfile; regenerating it needs the network, so pass 1 skips it.
        if not regen:
            return {"pr": number, "result": "unresolved", "files": files}
        commit, why = resolve_lockfile(repo, sha, main_sha, f"Merge origin/main into {branch}")
        if commit is None:
            log.write(f"pr {number}: lockfile regen failed: {why}\n")
            return {"pr": number, "result": "unresolved", "files": files,
                    "reason": "lockfile-regen-failed", "detail": why}
        return _deliver(repo, pr, commit, "regen:" + LOCKFILE, files, push=push, claimed=claimed)
    if not ladder:
        return {"pr": number, "result": "unresolved", "files": files}
    worktree = repo.parent / f"conflict-sweep-{number}"
    git_only(["git", "worktree", "remove", "--force", str(worktree)], cwd=repo)
    if git_only(["git", "worktree", "add", "--detach", str(worktree), sha], cwd=repo).returncode:
        return {"pr": number, "result": "error", "detail": "worktree", "files": files}
    try:
        for name, resolver in _ladder():
            git_only(["git", "merge", "--abort"], cwd=worktree)
            git_only(["git", "reset", "-q", "--hard", sha], cwd=worktree)
            try:
                ok = resolver(worktree, branch, log)
            except Exception as error:  # noqa: BLE001 - one class failing must not end the ladder
                log.write(f"pr {number}: {name} raised {error!r}\n")
                ok = False
            head = git_only(["git", "rev-parse", "HEAD"], cwd=worktree).stdout.strip()
            if not ok or head == sha or _markers_left(worktree):
                continue
            parents = git_only(["git", "rev-list", "--parents", "-n1", "HEAD"], cwd=worktree).stdout.split()
            if parents[1:] != [sha, main_sha]:
                continue
            return _deliver(worktree, pr, "HEAD", name, files, push=push, claimed=claimed)
        return {"pr": number, "result": "unresolved", "files": files}
    finally:
        git_only(["git", "worktree", "remove", "--force", str(worktree)], cwd=repo)


def lane_claimed(pr: dict) -> bool:
    """pr_events.claim_active: an unexpired lane claim on this exact head (unreadable blocks)."""
    import pr_events  # needs GH_TOKEN; loaded only before a push

    return pr_events.claim_active(int(pr["number"]), pr.get("headRefOid"), pr_events.run)


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--repo", type=Path, required=True)
    parser.add_argument("--prs", type=Path, required=True)
    parser.add_argument("--budget-seconds", type=float, default=420,
                        help="wall clock for the worktree ladder after the tree tier has run on every PR")
    parser.add_argument("--tree-only", action="store_true", help="skip the worktree ladder (hosted runs)")
    parser.add_argument("--push", action="store_true")
    parser.add_argument("--receipt", type=Path)
    args = parser.parse_args(argv)
    started = time.monotonic()
    prs = [pr for pr in json.loads(args.prs.read_text()) if eligible(pr)]
    prs.sort(key=lambda pr: -int(pr["number"]))  # newest first: freshest work, likeliest to land
    claimed = lane_claimed if args.push else (lambda _pr: False)

    def note(row):
        print(json.dumps(row, sort_keys=True), file=sys.stderr, flush=True)
        return row

    # Pass 1: the tree tier on every conflicting PR (no checkout), so one slow PR never starves the rest.
    first = [note(repair(args.repo, pr, sys.stderr, push=args.push, claimed=claimed, ladder=False, regen=False))
             for pr in prs]
    results = [row for row in first if row["result"] != "clean"]
    # Pass 2, newest first, inside the budget: lockfile-only conflicts are regenerated (no
    # worktree, so hosted runs too); the lane ladder (needs a worktree) takes the rest.
    by_number = {pr["number"]: pr for pr in prs}
    for index, row in enumerate(results):
        if row["result"] != "unresolved" or (args.tree_only and row.get("files") != [LOCKFILE]):
            continue
        if time.monotonic() - started > args.budget_seconds:
            results[index] = {**row, "result": "deferred"}
            continue
        results[index] = note(repair(args.repo, by_number[row["pr"]], sys.stderr, push=args.push, claimed=claimed,
                                     ladder=not args.tree_only))
    for row in results:
        print(json.dumps(row, sort_keys=True))
    if args.receipt:
        atomic_write_text(args.receipt, json.dumps(results, indent=2, sort_keys=True) + "\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
