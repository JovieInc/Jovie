"""Repair PRs that a landing on main just made conflicting, with no model.

2026-11-29: 23 of 47 ready PRs conflicted with main at once, while the merge queue
itself merged 49 of 54 entries. The repair loop, not the queue, was the bottleneck:
conflicts emit no CI failure, so nothing woke a fixer, and the lane host repairs one
PR per pass. Most of those conflicts were two PRs each adding an entry to the same
registry (a packed test-path line in scripts/ci-fast-lanes.mjs, a file-to-route block
in .github/scripts/pr-visual-capture-surfaces.mjs).

Serialized Land (scripts/lanes/serialized_land.py, JOV-17522) runs the tree tier on
the next rebase-needed PR on every push to main; the lane host runs the full ladder:
1. Tree tier, no checkout: `git merge-tree` with diff3 markers and histogram
   alignment, then per hunk: two insertions over an empty base are unioned (main
   first); a hunk that only touches comments takes main; any other hunk goes to the
   lane text resolvers (quoted lists, packed test paths). The press-state ratchet
   instead merges its whole ID set, keeping deletions made by either parent.
   Every hunk must resolve and the file must still parse (json, compile(),
   node --check), or the PR is left alone. package.json and retired generated
   files resolve whole (conflict_sweep_files); pnpm-lock.yaml regenerates last,
   from main's copy against the merged manifests (conflict_sweep_lockfiles).
2. The lane worktree ladder (&& chains, identifier lists, node:test blocks,
   contained-by-main edits) for what is left, inside a time budget, on the lane host
   for every PR left labeled `lane-fix-conflict` (hosted runs pass --tree-only).

Safety:
- Resolver code comes from trusted main. The lockfile resolver runs pinned pnpm
  with scripts and pnpmfile hooks disabled in a temporary metadata-only workspace.
  Other resolvers use git without hooks, and syntax checks only parse.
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
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import fix_red_classes  # noqa: E402
import checkout_capacity, checkout_recovery  # noqa: E402
from atomic_state import atomic_write_text  # noqa: E402
from conflict_sweep_files import NOT_WHOLE, resolve_whole_file, write_tree  # noqa: E402
from conflict_sweep_lockfiles import regenerate_lockfiles  # noqa: E402
import fix_red_source_edits  # noqa: E402
from fix_red_conflict_resolvers import merge_additive_quoted_entries  # noqa: E402
from press_state_merge import PRESS_STATE_BASELINE, resolve_press_state_baseline  # noqa: E402

HOLD_LABELS = frozenset({"do-not-ready", "queue-poison", "wip-override", "needs-outside-review"})
CONFLICT_LABEL = "lane-fix-conflict"
# These writers need a PR build or curated registry input, respectively.
GENERATED_WITHOUT_SWEEP_INPUTS = frozenset({
    "apps/web/scripts/route-js-budgets.json",
    "docs/design-system/cert-screens.json",
})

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
    out = git_only([*MERGE_TREE, "--name-only", "-z", main, head], cwd=repo)
    if out.returncode not in (0, 1):
        return None
    tree, _, paths = out.stdout.partition("\0")
    return (tree, [path for path in paths.split("\0") if path]) if tree else None


def resolve_paths(repo: Path, tree: str, files: list[str], head: str, main_sha: str):
    """({path: (mode, bytes) or None to delete}, classes) resolving every file, or None."""
    resolved, used = {}, set()
    for path in files:
        whole = resolve_whole_file(repo, path, head, main_sha, git_only=git_only)
        if whole is None:
            return None
        if whole is not NOT_WHOLE:
            resolved[path], cls = whole
            used.add(cls)
            continue
        listed = git_only(["git", "ls-tree", tree, "--", path], cwd=repo).stdout.split()
        if len(listed) < 4 or listed[1] != "blob" or listed[0] not in ("100644", "100755"):
            return None  # deleted, renamed or binary on one side: not a text hunk
        if path == PRESS_STATE_BASELINE:
            bases = git_only(["git", "merge-base", "--all", main_sha, head], cwd=repo)
            refs = bases.stdout.split()
            if bases.returncode or len(refs) != 1:
                return None
            text = resolve_press_state_baseline(repo, git_only, (refs[0], main_sha, head))
            if text is None:
                return None
            resolved[path] = (listed[0], text.encode())
            used.add("shrink-only-ids")
            continue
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
        resolved[path] = (listed[0], out[0].encode())
        used |= out[1]
    return resolved, used


def resolve_tree(repo: Path, head: str, main_sha: str, message: str,
                 merged: tuple[str, list[str]] | None = None) -> tuple[str, list[str]] | None:
    """A merge commit (parents head, main) that resolves every conflict hunk, or None."""
    merged = merged or tree_merge(repo, head, main_sha)
    out = merged and merged[1] and resolve_paths(repo, merged[0], merged[1], head, main_sha)
    return _commit_resolution(repo, head, main_sha, message, merged[0], *out) if out else None


def _commit_resolution(repo, head, main_sha, message, tree, resolved, used):
    if (new_tree := write_tree(repo, tree, resolved, git_only=git_only)) is None:
        return None
    commit = git_only(["git", "commit-tree", new_tree, "-p", head, "-p", main_sha, "-m",
                       f"{message}\n\nConflict sweep (no model): {', '.join(sorted(used))} in {', '.join(resolved)}"],
                      cwd=repo)
    sha = commit.stdout.strip()
    return (sha, sorted(used)) if commit.returncode == 0 and sha else None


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
           message: str | None = None) -> dict:
    """Tree tier first (no checkout, about a second); the worktree ladder only when asked."""
    number, branch, sha = pr["number"], pr["headRefName"], pr["headRefOid"]
    main_sha = git_only(["git", "rev-parse", "origin/main"], cwd=repo).stdout.strip()
    merged = tree_merge(repo, sha, main_sha)
    if merged is None:
        return {"pr": number, "result": "error", "detail": "merge-tree failed"}
    merged_tree, files = merged
    if not files:
        return {"pr": number, "result": "clean"}
    message = message or f"Merge origin/main into {branch}"
    unresolved = {"pr": number, "result": "unresolved", "files": files}
    if GENERATED_WITHOUT_SWEEP_INPUTS.intersection(files):
        return {**unresolved, "reason": "generated-inputs-unavailable"}
    lockfiles = [path for path in files if Path(path).name == "pnpm-lock.yaml"]
    if lockfiles:  # resolve the rest first, then regenerate each lockfile from main's copy
        out = resolve_paths(repo, merged_tree, [path for path in files if path not in lockfiles], sha, main_sha)
        if out is None:
            return {**unresolved, "reason": "mixed-lockfile-conflict"}
        manifests = write_tree(repo, merged_tree, out[0], git_only=git_only) if out[0] else merged_tree
        regenerated = manifests and regenerate_lockfiles(repo, manifests, sha, main_sha, lockfiles, git_only=git_only)
        used = {"lockfile-regen", *out[1]}
        commit = regenerated and _commit_resolution(repo, sha, main_sha, message, merged_tree,
                                                    {**out[0], **regenerated}, used)
        if commit:
            return _deliver(repo, pr, commit[0], "+".join(sorted(used)), files, push=push, claimed=claimed)
        return {**unresolved, "class": "lockfile-regen", "reason": "lockfile-regen-failed"}
    tree = resolve_tree(repo, sha, main_sha, message, merged)
    if tree is not None:
        return _deliver(repo, pr, tree[0], "tree:" + "+".join(tree[1]), files, push=push, claimed=claimed)
    if not ladder:
        return unresolved
    worktree = repo.parent / f"conflict-sweep-{number}"
    if not checkout_capacity.enabled():
        git_only(["git", "worktree", "remove", "--force", str(worktree)], cwd=repo)
    try:
        checkout_capacity.reserve(repo, worktree)
    except checkout_capacity.CheckoutCapacityError as error:
        return {**unresolved, "reason": str(error)}
    if git_only(["git", "worktree", "add", "--detach", str(worktree), sha], cwd=repo).returncode:
        checkout_capacity.release(repo, worktree)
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
        if checkout_capacity.enabled():
            removed, detail = checkout_recovery.retire(repo, worktree)
            if not removed:
                log.write(f"Gem worktree cleanup held: {detail}\n")
        else:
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

    # Run the tree and lockfile resolvers before spending the worktree ladder budget.
    rows = [repair(args.repo, pr, sys.stderr, push=args.push, claimed=claimed, ladder=False) for pr in prs]
    for index, row in enumerate(rows):
        if args.tree_only or row["result"] != "unresolved" or row.get("reason"):
            continue
        if time.monotonic() - started > args.budget_seconds:
            rows[index] = {**row, "result": "deferred"}
            continue
        rows[index] = repair(args.repo, prs[index], sys.stderr, push=args.push, claimed=claimed)
    for row in rows:
        print(json.dumps(row, sort_keys=True), flush=True)
    results = [row for row in rows if row["result"] != "clean"]
    if args.receipt:
        atomic_write_text(args.receipt, json.dumps(results, indent=2, sort_keys=True) + "\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
