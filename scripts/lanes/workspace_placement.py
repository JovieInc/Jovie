"""Durable legacy workspace identities; alternate placement is not enabled."""
from __future__ import annotations

import json
import os
import re
import stat
from pathlib import Path

from atomic_state import append_json_object

SCHEMA = "jovie-lane-workspace-placement/v1"
UUID = re.compile(r"^[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$")
RUN_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,159}$")


def preserved_markers(state: Path, marker_name: str, refusal) -> list[Path]:
    """Discover only real direct children of the existing legacy root."""
    root = state / "worktrees"
    markers = []
    for marker in root.glob(f"*/{marker_name}"):
        parent = marker.parent
        if parent.is_symlink() or marker.is_symlink() or parent.resolve().parent != root.resolve():
            raise refusal("preserved-location-invalid", parent)
        markers.append(marker)
    return markers


def valid_preserved_location(state: Path, path: Path, refusal) -> bool:
    """Validate the existing root and any configured identity before recovery."""
    root = state / "worktrees"
    if path.resolve().parent != root.resolve():
        return False
    try:
        resolved = read_legacy(state, path.name)
        if resolved.resolve() != path.resolve():
            raise ValueError("placement-path-mismatch")
    except (OSError, ValueError, RuntimeError) as error:
        raise refusal("preserved-placement-invalid", path) from error
    return True


def configured_device(uuid: str) -> int:
    if not UUID.fullmatch(uuid):
        raise ValueError("placement-invalid-uuid")
    device = os.stat("/dev/disk/by-uuid/" + uuid)
    if not stat.S_ISBLK(device.st_mode):
        raise ValueError("placement-not-block-device")
    return device.st_rdev


def legacy_location(state: Path, run_id: str, uuid: str) -> tuple[Path, dict]:
    if not isinstance(run_id, str) or not RUN_ID.fullmatch(run_id) or run_id in {".", ".."}:
        raise ValueError("placement-invalid-run-id")
    root = Path(os.path.abspath(state / "worktrees"))
    if root.is_symlink():
        raise ValueError("placement-symlink-root")
    if not os.path.ismount(root):
        raise ValueError("placement-not-mounted")
    info = root.stat()
    if info.st_dev != configured_device(uuid):
        raise ValueError("placement-wrong-device")
    if not stat.S_ISDIR(info.st_mode):
        raise ValueError("placement-root-not-directory")
    resolved = root.resolve(strict=True)
    path = root / run_id
    if path.is_symlink() or path.resolve().parent != resolved or (path.exists() and path.stat().st_dev != info.st_dev):
        raise ValueError("placement-outside-root")
    return path, {"schema": SCHEMA, "runId": run_id, "role": "legacy", "root": str(root),
                  "path": str(path), "device": info.st_dev, "rootInode": info.st_ino, "uuid": uuid.lower()}


def placement_path(state: Path) -> Path:
    return state / "runs" / "workspace-placements.jsonl"


def valid_row(row: object, expected: dict) -> bool:
    if not isinstance(row, dict) or set(row) != set(expected) or row.get("schema") != SCHEMA:
        return False
    name = row.get("runId")
    return (isinstance(name, str) and bool(RUN_ID.fullmatch(name)) and name not in {".", ".."}
            and row.get("role") == "legacy" and row.get("root") == expected["root"]
            and row.get("path") == str(Path(expected["root"]) / name)
            and isinstance(row.get("uuid"), str) and bool(UUID.fullmatch(row["uuid"]))
            and type(row.get("device")) is int and row["device"] >= 0
            and type(row.get("rootInode")) is int and row["rootInode"] > 0)


def read_legacy(state: Path, run_id: str) -> Path:
    uuid = os.environ.get("LANES_WORKTREE_DEVICE_UUID")
    if not uuid:
        if placement_path(state).exists() or placement_path(state).is_symlink():
            raise ValueError("placement-config-missing")
        if not isinstance(run_id, str) or not RUN_ID.fullmatch(run_id) or run_id in {".", ".."}:
            raise ValueError("placement-invalid-run-id")
        return state / "worktrees" / run_id
    path, expected = legacy_location(state, run_id, uuid)
    ledger = placement_path(state)
    try:
        fd = os.open(ledger, os.O_RDONLY | os.O_NOFOLLOW)
    except FileNotFoundError:
        return path  # Existing runs have no record; retain legacy behavior.
    with os.fdopen(fd, "r") as stream:
        if not stat.S_ISREG(os.fstat(stream.fileno()).st_mode):
            raise ValueError("placement-ledger-not-regular")
        matches = []
        for line in stream:
            try:
                row = json.loads(line)
            except ValueError as exc:
                raise ValueError("placement-ledger-invalid") from exc
            if not valid_row(row, expected):
                raise ValueError("placement-ledger-invalid")
            if row.get("runId") == run_id:
                matches.append(row)
    if len(matches) > 1 or (matches and matches[0] != expected):
        raise ValueError("placement-identity-mismatch")
    return path


def record_legacy(state: Path, run_id: str) -> Path:
    uuid = os.environ.get("LANES_WORKTREE_DEVICE_UUID")
    if not uuid:
        return read_legacy(state, run_id)
    path, record = legacy_location(state, run_id, uuid)
    ledger = placement_path(state)
    def reject_duplicate(handle, candidate):
        for line in handle:
            try:
                row = json.loads(line)
            except ValueError as exc:
                raise ValueError("placement-ledger-invalid") from exc
            if not valid_row(row, candidate):
                raise ValueError("placement-ledger-invalid")
            if row.get("runId") == run_id:
                raise ValueError("placement-duplicate-run")
    append_json_object(ledger, record, before_append=reject_duplicate)
    return read_legacy(state, run_id)
