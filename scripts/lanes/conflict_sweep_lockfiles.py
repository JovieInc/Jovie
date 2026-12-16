"""Lockfile regeneration against the merged tree without a PR checkout."""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import tempfile
from pathlib import Path


def regenerate_lockfiles(
    repo: Path, tree: str, head: str, main_sha: str, files: list[str], *, git_only,
) -> dict[str, tuple[str, bytes]] | None:
    """Regenerate from merged manifests, seeding each lockfile with main's copy."""
    pnpm = shutil.which("pnpm")
    if pnpm is None:
        return None
    pnpm = os.path.abspath(pnpm)

    def blob(ref):
        return subprocess.run(["git", "cat-file", "blob", ref], cwd=repo, check=True,
                              capture_output=True).stdout

    try:
        entries = git_only(["git", "ls-tree", "-rz", tree], cwd=repo)
        if entries.returncode:
            return None
        pin = json.loads(blob(f"{main_sha}:package.json")).get("packageManager", "")
        if not isinstance(pin, str) or not pin.startswith("pnpm@"):
            return None
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            for entry in entries.stdout.split("\0"):
                if not entry:
                    continue
                metadata, path = entry.split("\t", 1)
                name = Path(path).name
                # Each pnpm project (root or a nested lockfile's) keeps its patches/ beside it.
                if (name not in {"package.json", "pnpm-workspace.yaml"}
                        and not ("/patches/" in f"/{path}" and path.endswith(".patch"))):
                    continue
                mode, kind, sha = metadata.split()
                if kind != "blob" or mode not in {"100644", "100755"}:
                    return None
                dest = root / path
                dest.parent.mkdir(parents=True, exist_ok=True)
                dest.write_bytes(blob(sha))

            for path in files:
                for ref in (main_sha, head):
                    mode = git_only(["git", "--literal-pathspecs", "ls-tree",
                                     "--format=%(objectmode)", ref, "--", path], cwd=repo)
                    if mode.returncode or mode.stdout.strip() != "100644":
                        return None
                (root / path).write_bytes(blob(f"{main_sha}:{path}"))
            if json.loads((root / "package.json").read_bytes()).get("packageManager") != pin:
                return None

            # pnpm must not inherit the bot credential, user config or Git checkout.
            network_vars = {"HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "NODE_EXTRA_CA_CERTS"}
            env = {key: value for key, value in os.environ.items() if key.upper() in network_vars}
            env.update({"PATH": os.environ["PATH"], "HOME": tmp, "CI": "true",
                        "npm_config_manage_package_manager_versions": "false",
                        "GIT_CONFIG_NOSYSTEM": "1", "GIT_TERMINAL_PROMPT": "0"})
            version = subprocess.run([pnpm, "--version"], cwd=root, env=env,
                                     capture_output=True, check=True, timeout=10, text=True)
            expected = pin.removeprefix("pnpm@").split("+", 1)[0]
            if version.stdout.strip() != expected:
                return None

            resolved = {}
            for path in files:
                lockfile = root / path
                project = lockfile.parent
                manifest = json.loads((project / "package.json").read_bytes())
                if manifest.get("packageManager", pin) != pin:
                    return None
                command = [pnpm, "install", "--lockfile-only", "--ignore-scripts",
                           "--ignore-pnpmfile", "--no-frozen-lockfile", "--fetch-retries=0"]
                if project != root and not (project / "pnpm-workspace.yaml").is_file():
                    command.append("--ignore-workspace")
                subprocess.run(command, cwd=project, env=env, check=True,
                               capture_output=True, timeout=60)
                resolved[path] = ("100644", lockfile.read_bytes())
            return resolved
    except (OSError, ValueError, KeyError, AttributeError, subprocess.SubprocessError):
        return None
