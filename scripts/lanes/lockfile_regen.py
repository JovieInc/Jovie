"""Regenerate the known pnpm projects' lockfiles without checking out PR code."""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import tempfile
import time
from pathlib import Path, PurePosixPath


LOCKFILE = "pnpm-lock.yaml"
LOCKFILES = frozenset({LOCKFILE, f"apps/eve-pilot/{LOCKFILE}", f".github/ci-harness/typecheck-native-tools/{LOCKFILE}"})
_REGULAR_MODES = {"100644", "100755"}
_SETTINGS = (".npmrc", "pnpm-workspace.yaml")
_DEPENDENCIES = {"dependencies", "devDependencies", "optionalDependencies", "peerDependencies"}
_NAME = re.compile(r"(?:@[a-z0-9._-]+/)?[a-z0-9._-]+", re.I | re.ASCII)
_VERSION = re.compile(r"(?:[~^]|[<>]=?)?\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?", re.ASCII)
_NPM_ALIAS = re.compile(rf"npm:{_NAME.pattern}@{_VERSION.pattern}", re.I | re.ASCII)
_WORKSPACE = re.compile(r"workspace:(?:[*~^]|[~^]?\d+\.\d+\.\d+)", re.ASCII)
_PIN = re.compile(r"pnpm@(\d+\.\d+\.\d+)(?:\+sha\d+\.[\da-f]+)?", re.ASCII)
_TIMEOUT = 180


def is_pnpm_lockfile(path: str) -> bool:
    return PurePosixPath(path).name == LOCKFILE


def _entries(repo, tree, git):
    output = git(["git", "ls-tree", "-rz", "--full-tree", tree], cwd=repo)
    if output.returncode:
        raise ValueError("could not read tree")
    entries = {}
    for record in output.stdout.rstrip("\0").split("\0"):
        meta, path = record.split("\t", 1)
        mode, _, sha = meta.split()
        entries[path] = (mode, sha)
    return entries


def _blob(repo, entry, git):
    mode, sha = entry
    if mode not in _REGULAR_MODES:
        raise ValueError("non-regular lockfile input")
    output = git(["git", "cat-file", "blob", sha], cwd=repo, text=False)
    if output.returncode:
        raise ValueError("could not read lockfile input")
    return output.stdout


def _valid_manifest(main: dict, merged: dict) -> bool:
    if not isinstance(main, dict) or not isinstance(merged, dict):
        return False
    if {k: v for k, v in main.items() if k not in _DEPENDENCIES} != {
        k: v for k, v in merged.items() if k not in _DEPENDENCIES
    }:
        return False
    for key in _DEPENDENCIES:
        before, after = main.get(key, {}), merged.get(key, {})
        if not isinstance(before, dict) or not isinstance(after, dict):
            return False
        for name, spec in after.items():
            if name in before and before[name] == spec:
                continue
            if not _NAME.fullmatch(name) or not isinstance(spec, str):
                return False
            if not (_VERSION.fullmatch(spec) or _NPM_ALIAS.fullmatch(spec) or _WORKSPACE.fullmatch(spec)):
                return False
    return True


def _inputs(entries, prefix):
    if prefix:
        paths = (f"{prefix}{name}" for name in ("package.json", *_SETTINGS))
    else:
        standalone = tuple(path.removesuffix(LOCKFILE) for path in LOCKFILES if path != LOCKFILE)
        paths = (path for path in entries if not path.startswith(standalone) and (
            PurePosixPath(path).name == "package.json" or path.startswith("patches/") or path in _SETTINGS
        ))
    return {path: entries[path] for path in paths if path in entries}


def _materialize(repo, root, prefix, main, merged, git):
    trusted, candidate = _inputs(main, prefix), _inputs(merged, prefix)
    if trusted.keys() != candidate.keys():
        raise ValueError("lockfile input files differ from main")
    for path, entry in candidate.items():
        data = _blob(repo, entry, git)
        if entry != trusted[path]:
            if PurePosixPath(path).name != "package.json" or not _valid_manifest(
                json.loads(_blob(repo, trusted[path], git)), json.loads(data)
            ):
                raise ValueError("lockfile input changes package policy or uses an unsupported dependency specifier")
        target = root / path.removeprefix(prefix)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
    package = json.loads((root / "package.json").read_bytes())
    pin = package.get("packageManager") if isinstance(package, dict) else None
    version = _PIN.fullmatch(pin) if isinstance(pin, str) else None
    if version is None:
        raise ValueError("main does not pin pnpm")
    return version[1]


def _run_pnpm(root, cache, standalone, version, timeout):
    path = shutil.which("pnpm")
    if path is None:
        raise ValueError("pinned pnpm unavailable")
    # pnpm sees no runner env or home configuration. The trusted checkout is
    # outside its working directory, and only two fixed commands are allowed.
    env = {"PATH": os.environ.get("PATH", os.defpath), "HOME": str(cache), "USERPROFILE": str(cache),
           "XDG_CONFIG_HOME": str(cache), "XDG_CACHE_HOME": str(cache), "XDG_DATA_HOME": str(cache),
           "NPM_CONFIG_USERCONFIG": os.devnull, "NPM_CONFIG_GLOBALCONFIG": os.devnull,
           "GIT_CONFIG_GLOBAL": os.devnull, "GIT_CONFIG_NOSYSTEM": "1", "COREPACK_ENABLE_AUTO_PIN": "0"}
    check = subprocess.run([path, "--version"], cwd=root, env=env, capture_output=True, timeout=timeout())
    if check.returncode or check.stdout.strip() != version.encode():
        raise ValueError("installed pnpm does not match main's pin")
    command = [path, "install", "--lockfile-only", "--ignore-scripts", "--ignore-pnpmfile", "--no-frozen-lockfile"]
    if standalone:
        command.append("--ignore-workspace")
    result = subprocess.run(command, cwd=root, env=env, capture_output=True, timeout=timeout())
    if result.returncode:
        raise ValueError(f"pnpm install exited {result.returncode}")


def regenerate_lockfiles(repo, tree, head, main_sha, paths, git_only, deadline):
    """Return all replacements atomically, or a reason the PR remains unresolved."""
    end = min(deadline if deadline is not None else float("inf"), time.monotonic() + _TIMEOUT)

    def remaining():
        seconds = end - time.monotonic()
        if seconds <= 0:
            raise ValueError("lockfile regeneration timed out")
        return seconds

    def git(args, **kwargs):
        return git_only(args, timeout=remaining(), **kwargs)

    try:
        main = _entries(repo, main_sha, git)
        merged = _entries(repo, tree, git)
        branch = _entries(repo, head, git)
        resolved = {}
        with tempfile.TemporaryDirectory(prefix="conflict-sweep-") as tmp:
            cache = Path(tmp) / "cache"
            cache.mkdir()
            for index, path in enumerate(paths):
                if any(path not in entries for entries in (main, merged, branch)) or len({
                    entries[path][0] for entries in (main, merged, branch)
                }) != 1:
                    raise ValueError("lockfile is missing or changed type")
                base = _blob(repo, main[path], git)
                root = Path(tmp) / f"project-{index}"
                root.mkdir()
                prefix = path.removesuffix(LOCKFILE)
                version = _materialize(repo, root, prefix, main, merged, git)
                lockfile = root / LOCKFILE
                lockfile.write_bytes(base)
                _run_pnpm(root, cache, bool(prefix), version, remaining)
                if not lockfile.is_file() or lockfile.is_symlink():
                    raise ValueError("pnpm did not leave a regular lockfile")
                data = lockfile.read_bytes()
                if not data.startswith(b"lockfileVersion:") or re.search(rb"^(<<<<<<<|=======|>>>>>>>)", data, re.M):
                    raise ValueError("pnpm did not produce a clean lockfile")
                if data == base:
                    raise ValueError("regeneration reproduced main's lockfile and would discard the PR's lockfile changes")
                resolved[path] = (main[path][0], data)
        return resolved, ""
    except subprocess.TimeoutExpired:
        return {}, "lockfile regeneration timed out"
    except (OSError, ValueError) as error:
        return {}, str(error) if type(error) is ValueError else type(error).__name__
