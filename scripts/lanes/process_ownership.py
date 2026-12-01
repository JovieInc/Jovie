"""Process-group ownership probes and stop-signal grace budgets.

Extracted from lane_runner so the harness stays under the company size
ceiling while TERM/KILL drainage policy stays one module.
"""
from __future__ import annotations

import os
import re
import subprocess


def process_group_alive(group: int) -> bool:
    permission_error = None
    try:
        os.killpg(group, 0)
    except ProcessLookupError:
        return False
    except PermissionError as error:
        permission_error = error
    # A successful signal probe also sees zombie-only groups on Linux; Darwin
    # can report EPERM for an empty group. Neither proves a live member remains.
    try:
        members = subprocess.run(["ps", "-axo", "pgid=,stat="], capture_output=True, text=True, timeout=5)
    except (OSError, subprocess.SubprocessError):
        if permission_error is not None:
            raise permission_error
        return True  # unreadable membership cannot prove drainage
    rows = [line.split() for line in (members.stdout or "").splitlines() if line.strip()] if members.returncode == 0 else []
    # ps includes itself, so an empty or partially parsed table is unknown.
    # Preserve Linux/BSD state modifiers instead of mistaking them for rows to drop.
    valid = rows and all(len(fields) == 2 and re.fullmatch(r"[0-9]+", fields[0])
                         and re.fullmatch(r"[DIRSTUWZXIt][<NLsl+>AEVWXJKCP]*", fields[1]) for fields in rows)
    if not valid:
        if permission_error is not None:
            raise permission_error
        return True
    return any(fields[0] == str(group) and not fields[1].startswith("Z")
               for fields in rows)


def process_stop_signal_grace() -> tuple[float, float]:
    """TERM then KILL wait budgets for agent/process-group drainage.

    Production keeps a long TERM window so real provider trees can flush.
    Self-test / local-test suites intentionally spawn SIGTERM-ignoring
    children; waiting the production 15s (and re-running `ps` every 50ms)
    was the merge-group structural-lanes shard-a wall. Shorten only under
    the existing self-test markers — kill evidence and SIGKILL stay intact.
    """
    if (os.environ.get("LANES_SELFTEST") == "1"
            or os.environ.get("LANES_EXECUTION_BACKEND") == "local-test"):
        return (1.0, 1.0)
    return (15.0, 5.0)


def process_snapshot() -> dict:
    """Only process identity/parent/group metadata; never commands or environments."""
    result = subprocess.run(["ps", "-axo", "pid=,ppid=,pgid=,stat=,lstart="],
                            capture_output=True, text=True, timeout=5)
    if result.returncode:
        raise RuntimeError("process-ownership-unavailable")
    return {int(parts[0]): (int(parts[1]), int(parts[2]), parts[3], parts[4])
            for line in result.stdout.splitlines() if len(parts := line.split(None, 4)) == 5}
