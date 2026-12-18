"""Fleet run ledger client (JOV-17527), stdlib only.

Python twin of scripts/lib/fleet-ledger-client.mjs for lanes and other
Python runtimes. Writes retry transient failures with the same eventKey (the
server deduplicates) and then raise FleetLedgerError; nothing is swallowed.
"""

from __future__ import annotations

import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Iterator, Optional

FLEET_LEDGER_SCHEMA = "jovie.fleet-run/v1"
FLEET_LEDGER_GITHUB_AUDIENCE = "jovie-fleet-ledger"
DEFAULT_FLEET_LEDGER_URL = "https://jov.ie"
PATH = "/api/internal/ovie/fleet/runs"
ATTEMPTS = 3
TIMEOUT_S = 10


class FleetLedgerError(RuntimeError):
    def __init__(self, message: str, status: Optional[int] = None, code: Optional[str] = None):
        super().__init__(message)
        self.status = status
        self.code = code


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def resolve_token(env: Optional[dict] = None) -> str:
    env = os.environ if env is None else env
    if env.get("FLEET_LEDGER_TOKEN"):
        return env["FLEET_LEDGER_TOKEN"]
    url = env.get("ACTIONS_ID_TOKEN_REQUEST_URL")
    bearer = env.get("ACTIONS_ID_TOKEN_REQUEST_TOKEN")
    if url and bearer:
        sep = "&" if "?" in url else "?"
        target = f"{url}{sep}audience={urllib.parse.quote(FLEET_LEDGER_GITHUB_AUDIENCE)}"
        request = urllib.request.Request(target, headers={"Authorization": f"Bearer {bearer}"})
        with urllib.request.urlopen(request, timeout=TIMEOUT_S) as response:
            value = json.loads(response.read()).get("value")
            if isinstance(value, str):
                return value
    raise FleetLedgerError("No fleet ledger credential: set FLEET_LEDGER_TOKEN or grant id-token: write")


Sender = Callable[[dict], dict]


def make_sender(base_url: Optional[str] = None, token: Optional[str] = None, backoff_s: float = 0.5) -> Sender:
    base = base_url or os.environ.get("FLEET_LEDGER_URL") or DEFAULT_FLEET_LEDGER_URL
    state: dict[str, Optional[str]] = {"token": token}

    def send(event: dict) -> dict:
        if not state["token"]:
            state["token"] = resolve_token()
        last: Optional[FleetLedgerError] = None
        for attempt in range(1, ATTEMPTS + 1):
            request = urllib.request.Request(
                urllib.parse.urljoin(base, PATH),
                data=json.dumps(event).encode(),
                method="POST",
                headers={"Authorization": f"Bearer {state['token']}", "Content-Type": "application/json"},
            )
            try:
                with urllib.request.urlopen(request, timeout=TIMEOUT_S) as response:
                    return json.loads(response.read() or b"{}")
            except urllib.error.HTTPError as error:
                try:
                    code = json.loads(error.read() or b"{}").get("code")
                except ValueError:
                    code = None
                last = FleetLedgerError(
                    f"fleet ledger {event['kind']} rejected ({error.code} {code or 'unknown'})",
                    status=error.code,
                    code=code,
                )
                if error.code != 429 and error.code < 500:
                    raise last from error
            except (urllib.error.URLError, TimeoutError, OSError) as error:
                last = FleetLedgerError(f"fleet ledger {event['kind']} failed: {error}")
            if attempt < ATTEMPTS:
                time.sleep(backoff_s * 2 ** (attempt - 1))
        assert last is not None
        raise last

    return send


class FleetRun:
    def __init__(self, send: Sender, common: dict, started: dict):
        self._send = send
        self._common = common
        self._steps = 0
        self.run_id = started.get("runId")
        self.outcome = started.get("outcome")
        self.attempts = started.get("attempts")

    def step(self, name: str, inference_calls: int = 0, tool_calls: int = 0, cost_usd: float = 0, data: Optional[dict] = None) -> dict:
        self._steps += 1
        return self._send({
            **self._common,
            "kind": "step",
            "eventKey": f"{self._common['runKey']}:step:{self._steps}",
            "occurredAt": _now(),
            "name": name,
            "inferenceCalls": inference_calls,
            "toolCalls": tool_calls,
            "costUsd": cost_usd,
            "data": data or {},
        })

    def finish(self, state: str, error: Optional[str] = None, inference_calls: int = 0, tool_calls: int = 0, cost_usd: float = 0, data: Optional[dict] = None) -> dict:
        event: dict[str, Any] = {
            **self._common,
            "kind": "finish",
            "eventKey": f"{self._common['runKey']}:finish",
            "occurredAt": _now(),
            "state": state,
            "inferenceCalls": inference_calls,
            "toolCalls": tool_calls,
            "costUsd": cost_usd,
            "data": data or {},
        }
        if error:
            event["error"] = str(error)[:2000]
        return self._send(event)


def start_run(
    agent: str,
    idempotency_key: str,
    run_key: str,
    trigger_kind: str,
    deadline_s: float,
    trigger_event_id: Optional[str] = None,
    parent_run_id: Optional[str] = None,
    model: Optional[str] = None,
    metadata: Optional[dict] = None,
    send: Optional[Sender] = None,
) -> FleetRun:
    send = send or make_sender()
    common = {"schema": FLEET_LEDGER_SCHEMA, "agent": agent, "idempotencyKey": idempotency_key, "runKey": run_key}
    event: dict[str, Any] = {
        **common,
        "kind": "start",
        "eventKey": f"{run_key}:start",
        "occurredAt": _now(),
        "triggerKind": trigger_kind,
        "deadlineAt": (datetime.now(timezone.utc) + timedelta(seconds=deadline_s)).isoformat(),
        "metadata": metadata or {},
    }
    for field, value in (("triggerEventId", trigger_event_id), ("parentRunId", parent_run_id), ("model", model)):
        if value:
            event[field] = value
    return FleetRun(send, common, send(event))


@contextmanager
def fleet_run(**kwargs: Any) -> Iterator[FleetRun]:
    """Start a run, yield it, and record succeeded or failed (re-raising)."""
    run = start_run(**kwargs)
    try:
        yield run
    except BaseException as error:
        run.finish("failed", error=f"{type(error).__name__}: {error}")
        raise
    run.finish("succeeded")
