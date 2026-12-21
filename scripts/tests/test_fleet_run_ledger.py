"""Tests for scripts/lib/fleet_run_ledger.py (JOV-17527).

Run with:
    python -m pytest scripts/tests/test_fleet_run_ledger.py -v
"""
from __future__ import annotations

import importlib.util
from pathlib import Path

import pytest

_PATH = Path(__file__).resolve().parents[1] / "lib" / "fleet_run_ledger.py"
_spec = importlib.util.spec_from_file_location("fleet_run_ledger", _PATH)
assert _spec and _spec.loader
fleet_run_ledger = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(fleet_run_ledger)


def _recorder(start_response=None):
    events: list[dict] = []

    def send(event: dict) -> dict:
        events.append(event)
        if event["kind"] == "start" and start_response:
            return start_response
        return {"ok": True, "outcome": "created", "runId": "r1", "attempts": 1}

    return events, send


def test_run_writes_start_steps_and_finish_with_stable_keys():
    events, send = _recorder()
    run = fleet_run_ledger.start_run("lanes", "tick:1", "gem:1", "lanes-tick", 600, send=send)
    run.step("plan", inference_calls=1, tool_calls=2)
    run.finish("succeeded")
    assert [e["eventKey"] for e in events] == ["gem:1:start", "gem:1:step:1", "gem:1:finish"]
    assert events[0]["schema"] == "jovie.fleet-run/v1"
    assert events[1]["inferenceCalls"] == 1 and events[1]["toolCalls"] == 2
    assert run.run_id == "r1"


def test_context_manager_records_failure_and_reraises():
    events, send = _recorder()
    with pytest.raises(ValueError):
        with fleet_run_ledger.fleet_run(agent="a", idempotency_key="i", run_key="r", trigger_kind="t", deadline_s=60, send=send):
            raise ValueError("boom")
    assert events[-1]["kind"] == "finish"
    assert events[-1]["state"] == "failed"
    assert "boom" in events[-1]["error"]


def test_resolve_token_prefers_shared_token_and_fails_loudly_without_one():
    assert fleet_run_ledger.resolve_token({"FLEET_LEDGER_TOKEN": "shared"}) == "shared"
    with pytest.raises(fleet_run_ledger.FleetLedgerError):
        fleet_run_ledger.resolve_token({})
