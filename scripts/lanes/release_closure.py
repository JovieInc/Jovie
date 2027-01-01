"""Runtime files a lane release must stage beside scripts/lanes.

A release self-test runs inside scripts/lanes plus RELEASE_EXTRAS. A lanes
module that launches a repo file outside that set passes in the checkout and
fails only in the merge group (JOV-18537: ci_pr_class.py runs
scripts/lib/ci-pr-class.mjs). Derive those files from the release revision so a
stale host checkout cannot drop a Path load or .mjs import that exists on main.
"""
from __future__ import annotations

import re
import subprocess
from pathlib import Path

PATH_JOIN = re.compile(
    r"""Path\(__file__\)\.resolve\(\)\.parents\[(\d+)\]((?:\s*/\s*['"][^'"]+['"])+)"""
)
JOIN_PART = re.compile(r"""['"]([^'"]+)['"]""")
NODE_IMPORT = re.compile(r"""(?m)(?:\bfrom\s*|^\s*import\s+)['"](\.{1,2}/[^'"]+)['"]""")
# Constant repo files a shipped script names (credentials_spend.HEADROOM_SCRIPT,
# credentials-spend-check INVENTORY_PATH = resolve(REPO_ROOT, 'ops/...')).
ASSIGNED_REPO_FILE = re.compile(
    r"""(?:HEADROOM_SCRIPT|SCRIPT|[A-Z][A-Z0-9_]*(?:PATH|SCRIPT))\s*=\s*"""
    r"""(?:resolve\(\s*(?:REPO_ROOT|HERE\.parents\[\d+\]|HERE|ROOT)\s*,\s*)?"""
    r"""['"]((?:scripts|ops|packages|apps)/[^'"]+)['"]""",
    re.DOTALL,
)
RESOLVE_REPO_ROOT = re.compile(
    r"""resolve\(\s*REPO_ROOT\s*,\s*['"]([^'"]+)['"]""",
    re.DOTALL,
)


def _git(repo: Path, *args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(["git", *args], cwd=repo, capture_output=True, text=True)


def _lane_python(root: Path) -> list[Path]:
    lanes = root / "scripts" / "lanes"
    if not lanes.is_dir():
        return []
    return sorted(
        path
        for path in lanes.rglob("*.py")
        if path.is_file() and "__pycache__" not in path.parts
    )


def _join_relative(file_relative: str, parents: int, parts: list[str]) -> str | None:
    base = Path(file_relative).parents[parents]
    target = base.joinpath(*parts).as_posix()
    if target.startswith("../") or target == "..":
        return None
    return target


def _join_from_file(path: Path, root: Path, parents: int, parts: list[str]) -> str | None:
    relative = _join_relative(path.resolve().relative_to(root.resolve()).as_posix(), parents, parts)
    if relative and (root / relative).is_file():
        return relative
    return None


def _resolve_import(from_relative: str, spec: str) -> str | None:
    parts: list[str] = []
    for part in (Path(from_relative).parent / spec).parts:
        if part in ("", "."):
            continue
        if part == "..":
            if not parts:
                return None
            parts.pop()
            continue
        parts.append(part)
    return "/".join(parts) if parts else None


def _strip_js(code: str) -> str:
    code = re.sub(r"/\*.*?\*/", "", code, flags=re.DOTALL)
    return re.sub(r"//.*$", "", code, flags=re.MULTILINE)


def _collect(found: set[str], sources: list[tuple[str, str]], read, exists) -> set[str]:
    for relative, text in sources:
        for parents, joined in PATH_JOIN.findall(text):
            target = _join_relative(relative, int(parents), JOIN_PART.findall(joined))
            if target and exists(target):
                found.add(target)
    pending = [name for name in found if name.endswith((".mjs", ".js"))]
    seen = set(pending)
    while pending:
        relative = pending.pop()
        code = read(relative)
        if code is None:
            continue
        for spec in NODE_IMPORT.findall(_strip_js(code)):
            child = _resolve_import(relative, spec)
            if child and exists(child) and child not in seen:
                seen.add(child)
                found.add(child)
                if child.endswith((".mjs", ".js")):
                    pending.append(child)
    return {name for name in found if not name.startswith("scripts/lanes/")}


def referenced_runtime_files(root: Path, revision: str | None = None) -> set[str]:
    """Repo files lanes modules load, plus the Node import closure of those files.

    With `revision`, read lanes sources and imported modules from that git
    revision. The host working tree may lag origin/main.
    """
    root = Path(root)
    if revision is None:
        sources = []
        for path in _lane_python(root):
            sources.append((path.relative_to(root).as_posix(), path.read_text(encoding="utf-8")))

        def read(relative: str) -> str | None:
            path = root / relative
            return path.read_text(encoding="utf-8") if path.is_file() else None

        def exists(relative: str) -> bool:
            return (root / relative).is_file()

        return _collect(set(), sources, read, exists)

    listing = _git(root, "ls-tree", "-r", "--name-only", revision, "--", "scripts/lanes")
    sources = []
    for relative in listing.stdout.splitlines():
        if not relative.endswith(".py") or "__pycache__" in relative.split("/"):
            continue
        shown = _git(root, "show", f"{revision}:{relative}")
        if shown.returncode == 0:
            sources.append((relative, shown.stdout))

    def read(relative: str) -> str | None:
        shown = _git(root, "show", f"{revision}:{relative}")
        return shown.stdout if shown.returncode == 0 else None

    def exists(relative: str) -> bool:
        return _git(root, "cat-file", "-e", f"{revision}:{relative}").returncode == 0

    return _collect(set(), sources, read, exists)


def unstaged_runtime_files(root: Path, extras: list[str] | tuple[str, ...]) -> list[str]:
    """Runtime files the lanes sources load that the staged extras omit."""
    shipped = set(extras)
    return sorted(name for name in referenced_runtime_files(root) if name not in shipped)


def _constant_runtime_sources(root: Path, extras: list[str] | tuple[str, ...]) -> list[Path]:
    """Lanes Python plus non-test extras that can name a repo file by constant."""
    root = Path(root)
    sources = [path for path in (root / "scripts" / "lanes").glob("*.py") if path.is_file()]
    for extra in extras:
        if extra.startswith("scripts/tests/"):
            continue
        path = root / extra
        if path.suffix in {".py", ".mjs", ".js", ".ts"} and path.is_file():
            sources.append(path)
    return sources


def referenced_constant_runtime_files(root: Path, extras: list[str] | tuple[str, ...]) -> set[str]:
    """Repo files shipped scripts name via SCRIPT, *_PATH, HEADROOM_SCRIPT, or resolve(REPO_ROOT, ...)."""
    root = Path(root)
    found: set[str] = set()
    for path in _constant_runtime_sources(root, extras):
        text = path.read_text(encoding="utf-8")
        found.update(ASSIGNED_REPO_FILE.findall(text))
        found.update(RESOLVE_REPO_ROOT.findall(text))
    return {name for name in found if (root / name).is_file() and not name.startswith("scripts/lanes/")}


def unstaged_constant_runtime_files(root: Path, extras: list[str] | tuple[str, ...]) -> list[str]:
    """Constant runtime files a shipped script reads that the staged extras omit."""
    shipped = set(extras)
    return sorted(name for name in referenced_constant_runtime_files(root, extras) if name not in shipped)
