"""One kill switch for every agent this repository starts.

Set JOVIE_AGENTS_STOPPED=1 to stop. Unset leaves agents running.
This module does not flip the live value.
"""
from __future__ import annotations

import os

AGENTS_KILL_SWITCH = "JOVIE_AGENTS_STOPPED"


def agents_stopped(env: dict[str, str] | None = None) -> bool:
    source = os.environ if env is None else env
    return source.get(AGENTS_KILL_SWITCH) == "1"
