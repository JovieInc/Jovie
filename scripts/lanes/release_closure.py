"""Runtime files a lane release must stage beside scripts/lanes.

A release self-test runs inside scripts/lanes plus RELEASE_EXTRAS. A lanes
module that launches a repo file outside that set passes in the checkout and
fails only in the merge group (JOV-18537: ci_pr_class.py runs
scripts/lib/ci-pr-class.mjs). Derive those files from the lanes sources so the
bundle cannot drift, and name any runtime file the staged set left out.
"""
from __future__ import annotations

import re
from pathlib import Path

PATH_JOIN = re.compile(
    r"""Path\(__file__\)\.resolve\(\)\.parents\[(\d+)\]((?:\s*/\s*['"][^'"]+['"])+)"""
)
JOIN_PART = re.compile(r"""['"]([^'"]+)['"]""")
NODE_IMPORT = re.compile(r"""(?m)(?:\bfrom\s*|^\s*import\s+)['"](\.{1,2}/[^'"]+)['"]""")


def _lane_python(root: Path) -> list[Path]:
    lanes = root / "scripts" / "lanes"
    if not lanes.is_dir():
        return []
    return sorted(
        path
        for path in lanes.rglob("*.py")
        if path.is_file() and "__pycache__" not in path.parts
    )


def _join_from_file(path: Path, root: Path, parents: int, parts: list[str]) -> str | None:
    base = path.resolve().parents[parents]
    target = base.joinpath(*parts)
    try:
        relative = target.resolve().relative_to(root.resolve()).as_posix()
    except ValueError:
        return None
    return relative if target.is_file() else None


def referenced_runtime_files(root: Path) -> set[str]:
    """Repo files lanes modules load, plus the Node import closure of those files."""
    root = Path(root)
    found: set[str] = set()
    for path in _lane_python(root):
        text = path.read_text(encoding="utf-8")
        for parents, joined in PATH_JOIN.findall(text):
            relative = _join_from_file(path, root, int(parents), JOIN_PART.findall(joined))
            if relative:
                found.add(relative)
    pending = [name for name in found if name.endswith((".mjs", ".js"))]
    seen = set(pending)
    while pending:
        relative = pending.pop()
        source = root / relative
        if not source.is_file():
            continue
        code = re.sub(r"/\*.*?\*/", "", source.read_text(encoding="utf-8"), flags=re.DOTALL)
        code = re.sub(r"//.*$", "", code, flags=re.MULTILINE)
        for spec in NODE_IMPORT.findall(code):
            resolved = (source.parent / spec).resolve()
            try:
                child = resolved.relative_to(root.resolve()).as_posix()
            except ValueError:
                continue
            if resolved.is_file() and child not in seen:
                seen.add(child)
                found.add(child)
                if child.endswith((".mjs", ".js")):
                    pending.append(child)
    return {name for name in found if not name.startswith("scripts/lanes/")}


def unstaged_runtime_files(root: Path, extras: list[str] | tuple[str, ...]) -> list[str]:
    """Runtime files the lanes sources load that the staged extras omit."""
    shipped = set(extras)
    return sorted(name for name in referenced_runtime_files(root) if name not in shipped)
