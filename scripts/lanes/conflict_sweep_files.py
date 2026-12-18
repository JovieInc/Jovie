"""Conflict sweep files resolved whole rather than hunk by hunk, without a checkout.

- package.json: two PRs that bump adjacent dependencies conflict line by line in git,
  but not key by key. Every side must be the repo's canonical 2-space JSON so the
  merge rewrites nothing else; a key (or list) both sides changed differently stays a
  conflict for the ladder or an agent.
- A generated file main stopped committing (fix_red_source_edits.RETIRED_GENERATED):
  a branch that still edits it takes main's deletion.
"""
from __future__ import annotations

import json
import os
import subprocess
import tempfile
from pathlib import Path

from fix_red_source_edits import RETIRED_GENERATED

NOT_WHOLE = object()


_MISSING = object()


def merge_json_values(base, main, head):
    """Key-level three-way merge: each side's change to a different key survives.

    Objects recurse; any other value (lists included) is atomic. Returns _MISSING for a
    key both sides leave deleted, and raises ValueError when one key changed differently
    on both sides. Key order is main's, with head-only keys after their head predecessor.
    """
    if _same(main, head):
        return main
    if _same(base, main):
        return head
    if _same(base, head):
        return main
    if not all(isinstance(value, dict) for value in (base, main, head)):
        raise ValueError("both sides changed the same value")
    merged = {}
    for key in [*main, *(k for k in head if k not in main), *(k for k in base if k not in main and k not in head)]:
        value = merge_json_values(base.get(key, _MISSING), main.get(key, _MISSING), head.get(key, _MISSING))
        if value is not _MISSING:
            merged[key] = value
    order = [key for key in main if key in merged]
    head_keys = list(head)
    for index, key in enumerate(head_keys):
        if key in merged and key not in order:
            before = next((k for k in reversed(head_keys[:index]) if k in order), None)
            order.insert(order.index(before) + 1 if before is not None else 0, key)
    return {key: merged[key] for key in order}


def _same(a, b) -> bool:
    """JSON equality (Python's would equate true with 1 and 1 with 1.0)."""
    if a is _MISSING or b is _MISSING:
        return a is b
    return json.dumps(a, sort_keys=True) == json.dumps(b, sort_keys=True)


def _canonical_json(text: str):
    """The parsed object when `text` is exactly its own 2-space JSON rendering, else None."""
    try:
        value = json.loads(text)
    except ValueError:
        return None
    return value if isinstance(value, dict) and _render_json(value) == text else None


def _render_json(value) -> str:
    return json.dumps(value, indent=2, ensure_ascii=False) + "\n"


def resolve_package_json(repo: Path, path: str, head: str, main_sha: str, *, git_only) -> str | None:
    """Merge a package.json conflict key by key (dependency bumps on adjacent lines).

    Every side must be canonical 2-space JSON (the repo's package.json format) and there
    must be one merge base; a key both sides changed differently stays unresolved.
    """
    bases = git_only(["git", "merge-base", "--all", main_sha, head], cwd=repo).stdout.split()
    if len(bases) != 1:
        return None
    sides = []
    for ref in (bases[0], main_sha, head):
        shown = git_only(["git", "show", f"{ref}:{path}"], cwd=repo)
        value = _canonical_json(shown.stdout) if shown.returncode == 0 else None
        if value is None:
            return None
        sides.append(value)
    try:
        return _render_json(merge_json_values(*sides))
    except ValueError:
        return None


def resolve_whole_file(repo: Path, path: str, head: str, main_sha: str, *, git_only):
    """((mode, bytes) or None to delete, class); None when unresolvable; NOT_WHOLE otherwise."""
    if path in RETIRED_GENERATED and git_only(["git", "cat-file", "-e", f"{main_sha}:{path}"],
                                              cwd=repo).returncode:
        return None, "retired-generated"
    if Path(path).name != "package.json":
        return NOT_WHOLE
    merged = resolve_package_json(repo, path, head, main_sha, git_only=git_only)
    return None if merged is None else (("100644", merged.encode()), "json-keys")


def write_tree(repo: Path, tree: str, resolved: dict, *, git_only) -> str | None:
    """`tree` with each resolved path replaced (or removed when its value is None)."""
    with tempfile.TemporaryDirectory() as tmp:
        env = {**os.environ, "GIT_INDEX_FILE": str(Path(tmp) / "index")}
        if git_only(["git", "read-tree", tree], cwd=repo, env=env).returncode:
            return None
        for path, entry in resolved.items():
            if entry is None:
                if git_only(["git", "update-index", "--force-remove", "--", path], cwd=repo, env=env).returncode:
                    return None
                continue
            mode, text = entry
            blob = subprocess.run(["git", "hash-object", "-w", "--stdin", "--no-filters"], cwd=repo,
                                  input=text, capture_output=True, check=False)
            sha = blob.stdout.decode().strip()
            if blob.returncode or git_only(["git", "update-index", "--cacheinfo", f"{mode},{sha},{path}"],
                                           cwd=repo, env=env).returncode:
                return None
        return git_only(["git", "write-tree"], cwd=repo, env=env).stdout.strip() or None
