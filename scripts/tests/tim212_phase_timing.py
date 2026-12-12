"""Optional aggregate timings for the staged-install test proof."""
from __future__ import annotations

import json
import math
import os
import time
from pathlib import Path

PHASE_FILE_ENV = "JOVIE_TIM212_PHASE_FILE"
SCHEMA = "jovie-tim212-staged-phases/v1"
PHASE_NAMES = frozenset({
    "fixture_preparation_s", "real_installer_s", "staged_proof_overhead_s",
    "lane_tests_proof_s", "policy_only_phase_s",
})


def phase_file():
    raw, runner_temp = os.environ.get(PHASE_FILE_ENV), os.environ.get("RUNNER_TEMP")
    if not raw or not runner_temp:
        return None
    try:
        path, root = Path(raw).resolve(), Path(runner_temp).resolve()
        path.relative_to(root)
        return path
    except (OSError, ValueError):
        return None


def record(path, name, elapsed):
    if path is None or name not in PHASE_NAMES:
        return
    try:
        elapsed = float(elapsed)
        if not math.isfinite(elapsed) or elapsed < 0:
            return
        receipt = json.loads(path.read_text()) if path.exists() else {}
        old = receipt.get("phases", {}) if receipt.get("schema") == SCHEMA else {}
        phases = {key: value for key, value in old.items()
                  if key in PHASE_NAMES and isinstance(value, (int, float))
                  and math.isfinite(value) and value >= 0}
        phases[name] = round(elapsed, 3)
        temporary = path.with_name(f".{path.name}.{os.getpid()}.tmp")
        temporary.write_text(json.dumps({"schema": SCHEMA, "phases": phases}, sort_keys=True) + "\n")
        temporary.replace(path)
    except Exception:
        pass


def read(path, name):
    if path is None or name not in PHASE_NAMES:
        return None
    try:
        receipt = json.loads(path.read_text())
        value = float(receipt["phases"][name])
        return value if receipt.get("schema") == SCHEMA and math.isfinite(value) and value >= 0 else None
    except (OSError, KeyError, TypeError, ValueError):
        return None


def publish(path, phases):
    suite_seconds = read(path, "lane_tests_proof_s")
    if suite_seconds is not None:
        phases.setdefault("lane_tests_proof_s", suite_seconds)
    for name, elapsed in phases.items():
        record(path, name, elapsed)


def proof_phases(path, proof_process_seconds, installer_elapsed):
    if not proof_process_seconds:
        return {}
    proof_elapsed = proof_process_seconds[0]
    phases = {"real_installer_s": max(0.0, installer_elapsed - proof_elapsed)}
    suite_elapsed = read(path, "lane_tests_proof_s")
    if suite_elapsed is not None:
        phases["staged_proof_overhead_s"] = max(0.0, proof_elapsed - suite_elapsed)
    return phases


def staged_proof_driver():
    return (
        "import os, sys, time; from pathlib import Path; from unittest.mock import patch\n"
        "sys.path.insert(0, str(Path(sys.argv[1]).parent))\n"
        "sys.path.insert(0, str(Path(sys.argv[1]).resolve().parent.parent / 'tests'))\n"
        "import lane_runner, tim212_phase_timing\n"
        "assert Path(lane_runner.__file__).resolve() == Path(sys.argv[1]).resolve()\n"
        "timing_file = os.environ.pop('JOVIE_TIM212_PHASE_FILE', None)\n"
        "real_lifecycle_run = lane_runner.lifecycle.run\n"
        "def measured_run(argv, *args, **kwargs):\n"
        "    if timing_file and len(argv) > 4 and argv[1:4] == ['-m', 'unittest', '-q'] and argv[4:] == lane_runner.LANE_TESTS:\n"
        "        started = time.monotonic()\n"
        "        try:\n"
        "            return real_lifecycle_run(argv, *args, **kwargs)\n"
        "        finally:\n"
        "            tim212_phase_timing.record(Path(timing_file), 'lane_tests_proof_s', time.monotonic() - started)\n"
        "    return real_lifecycle_run(argv, *args, **kwargs)\n"
        "with patch.object(lane_runner.lifecycle, 'run', side_effect=measured_run), patch.object(lane_runner, 'reap_selftest_processes', return_value=0):\n"
        "    sys.exit(lane_runner.main(sys.argv[2:]))\n"
    )


def wrap_proof(real_run, driver, path, proof_calls, elapsed_calls):
    def private_proof(argv, *args, **kwargs):
        if len(argv) > 2 and argv[2] == "prove-staging":
            proof_calls.append(argv)
            argv = [argv[0], "-c", driver, *argv[1:]]
            if path:
                env = dict(os.environ)
                env.update(kwargs.get("env") or {})
                env[PHASE_FILE_ENV] = str(path)
                kwargs["env"] = env
            started = time.monotonic()
            try:
                return real_run(argv, *args, **kwargs)
            finally:
                elapsed_calls.append(time.monotonic() - started)
        return real_run(argv, *args, **kwargs)

    return private_proof
