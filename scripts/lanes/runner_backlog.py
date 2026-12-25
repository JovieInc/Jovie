"""One bounded Actions observation for pr-open when Gem's release-flow file is absent.

api-budget: github-user-core 36/hr - up to three single-row reads per new PR admission
"""
from __future__ import annotations

import json
import subprocess
import time
from datetime import datetime, timezone
from pathlib import Path

import apiclient
from apiclient.gh import default_run


def missing_flow(repo: str, now: float, depth_brake: int, state_dir=None) -> dict | None:
    from apiclient.store import default_state_root

    try:
        (Path(state_dir or default_state_root()) / "release-flow.json").lstat()
    except FileNotFoundError:
        pass
    except OSError:
        return None
    else:
        return None  # Even stale or malformed local evidence stays on the file path.

    deadline = time.monotonic() + 3

    def bounded(args, env):
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise TimeoutError
        return default_run(args, env, timeout=remaining)

    # Match throughput_sentinel's two-hour window, excluding old ghost runs.
    since = datetime.fromtimestamp(now - 7200, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    def read(status, page=1):
        url = f"repos/{repo}/actions/runs?status={status}&per_page=1&page={page}&created=%3E%3D{since}"
        result = apiclient.run_gh(["api", url], max_attempts=1, max_wait_ms=0, run=bounded)
        if result["code"] != 0:
            raise ValueError
        data = json.loads(result["stdout"])
        if data.get("incomplete_results"):
            raise ValueError
        count, rows = data["total_count"], data["workflow_runs"]
        if type(count) is not int or count < 0 or not isinstance(rows, list) or len(rows) != int(count > 0):
            raise ValueError
        if not count:
            return 0, None
        row = rows[0]
        created = datetime.fromisoformat(row["created_at"].replace("Z", "+00:00"))
        if row["status"] != status or created.tzinfo is None or not int(now - 7200) <= created.timestamp() <= now:
            raise ValueError
        return count, created.timestamp()

    try:
        queued, oldest = read("queued")
        # At the depth brake, both totals suffice. GitHub caps filtered
        # results at 1,000 so the last page may not even be addressable.
        if queued >= depth_brake:
            oldest = None
        elif queued > 1:
            total, oldest = read("queued", queued)
            if total != queued:
                return None  # The last page no longer describes the same queue.
        running, _ = read("in_progress")
    except (OSError, subprocess.SubprocessError, ValueError, KeyError, TypeError, AttributeError, OverflowError):
        return None
    return {"schema": "symphony-release-flow/v1", "observedAt": now,
            "queuedRuns": queued, "runningRuns": running,
            "queuedOldestMin": round((now - oldest) / 60, 1) if oldest is not None else None}
