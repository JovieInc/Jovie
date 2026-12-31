"""JOV-INV-053: GitHub comments instruct the lanes only from allowlisted authors."""
from __future__ import annotations

import json
from pathlib import Path

ALLOWLIST_PATH = (
    Path(__file__).resolve().parent.parent
    / "invariants"
    / "instruction-author-allowlist.json"
)


def instruction_allowlist() -> frozenset[str]:
    data = json.loads(ALLOWLIST_PATH.read_text())
    return frozenset(data.get("githubLogins") or [])


def allowlisted_instruction_author(user: dict | None) -> bool:
    login = str((user or {}).get("login", ""))
    return bool(login) and login in instruction_allowlist()
