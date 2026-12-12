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


def assert_launcher_death_keeps_staging_reserved(test_case, lane, root):
    import select
    import subprocess
    import sys
    import threading
    from unittest.mock import patch

    ready_read, ready_write = os.pipe()
    release_read, release_write = os.pipe()
    fast_forward_polls = threading.Event()
    staging_wait_started = threading.Event()
    staging_entered = threading.Event()
    staging_errors = []
    sleep_intervals = []
    staging_thread = None
    worker = None
    child_code = (
        f"import os,select; ready_fd={ready_write}; release_fd={release_read}\n"
        "os.write(ready_fd, str(os.getpid()).encode() + b'\\n')\n"
        "readable, _, _ = select.select([release_fd], [], [], 30)\n"
        "if not readable:\n    raise SystemExit(1)\n"
        "if os.read(release_fd, 1) != b'x':\n    raise SystemExit(2)\n"
        "os.write(ready_fd, b'exited\\n')\n")
    worker_code = (f"import sys,os,subprocess; sys.path.insert(0,{str(root / 'scripts/lanes')!r}); "
                   "import lane_runner as lane; from pathlib import Path; "
                   f"host=lane.Host(state=Path({str(test_case.host.state)!r}),gate_slots=2)\n"
                   "with lane.gate_admission(host,staging=True) as locks:\n"
                   f" child=subprocess.Popen([sys.executable,'-c',{child_code!r}], "
                   f"pass_fds=tuple(lock.handle.fileno() for lock in locks)+({ready_write},{release_read}), "
                   "stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)\n"
                   " os._exit(0)\n")
    try:
        worker = subprocess.Popen([sys.executable, "-c", worker_code],
                                  pass_fds=(ready_write, release_read),
                                  stderr=subprocess.PIPE, text=True)
        os.close(ready_write)
        ready_write = None
        os.close(release_read)
        release_read = None
        _, error = worker.communicate(timeout=15)
        test_case.assertEqual(worker.returncode, 0, error)
        readable, _, _ = select.select([ready_read], [], [], 15)
        test_case.assertTrue(readable, "inherited child did not signal readiness")
        child_pid = int(os.read(ready_read, 64).strip())
        test_case.assertGreater(child_pid, 0)
        os.kill(child_pid, 0)
        test_case.assertFalse(select.select([ready_read], [], [], 0)[0],
                              "inherited child exited before its release signal")
        lock_paths = [test_case.host.state / "locks/gate-admission.lock",
                      *(test_case.host.state / "slots" / f"gate.{i}.lock" for i in range(2))]
        for path in lock_paths:
            probe = lane.Locked(path, blocking=False)
            try:
                test_case.assertFalse(probe.held, f"inherited child did not retain {path.name}")
            finally:
                probe.release()
        with test_case.assertRaisesRegex(lane.RepairStopped, "gate-admission-busy"):
            lane.gate_slot(test_case.host)

        def event_driven_sleep(seconds):
            sleep_intervals.append(seconds)
            staging_wait_started.set()
            fast_forward_polls.wait(timeout=seconds)

        def attempt_staging():
            try:
                with lane.gate_admission(test_case.host, staging=True):
                    staging_entered.set()
            except BaseException as error:
                staging_errors.append(error)

        with patch.object(lane.time, "sleep", side_effect=event_driven_sleep):
            staging_thread = threading.Thread(target=attempt_staging)
            staging_thread.start()
            test_case.assertTrue(staging_wait_started.wait(timeout=15),
                                 "staging admission did not wait on the inherited reservation")
            test_case.assertTrue(staging_thread.is_alive())
            test_case.assertFalse(staging_entered.is_set(),
                                  "staging admission entered while the inherited child was alive")
            test_case.assertEqual(staging_errors, [])
            test_case.assertEqual(lane.STAGING_ADMISSION_WAIT_S, 20.0)
            fast_forward_polls.set()
            staging_thread.join(timeout=15)
            test_case.assertFalse(staging_thread.is_alive(),
                                  "staging admission did not finish its bounded wait")
            test_case.assertEqual(sleep_intervals, [0.25] * int(lane.STAGING_ADMISSION_WAIT_S / 0.25))
            test_case.assertFalse(staging_entered.is_set(),
                                  "staging admission entered while the inherited child was alive")
            test_case.assertEqual(len(staging_errors), 1)
            test_case.assertIsInstance(staging_errors[0], lane.lifecycle.AdmissionHeld)
            test_case.assertRegex(str(staging_errors[0]), "gate-admission-busy")
            os.kill(child_pid, 0)
            test_case.assertFalse(select.select([ready_read], [], [], 0)[0],
                                  "inherited child exited before its release signal")
            for path in lock_paths:
                probe = lane.Locked(path, blocking=False)
                try:
                    test_case.assertFalse(probe.held, f"inherited child did not retain {path.name}")
                finally:
                    probe.release()
            os.write(release_write, b"x")
            os.close(release_write)
            release_write = None
            exited = bytearray()
            deadline = time.monotonic() + 15
            while True:
                remaining = max(0.0, deadline - time.monotonic())
                readable, _, _ = select.select([ready_read], [], [], remaining)
                test_case.assertTrue(readable, "inherited child did not exit after its release signal")
                chunk = os.read(ready_read, 64)
                if not chunk:
                    break
                exited.extend(chunk)
            test_case.assertEqual(bytes(exited), b"exited\n")
    finally:
        if release_write is not None:
            try:
                os.write(release_write, b"x")
            except OSError:
                pass
            os.close(release_write)
        for descriptor in (ready_write, release_read):
            if descriptor is not None:
                try:
                    os.close(descriptor)
                except OSError:
                    pass
        if worker is not None and worker.poll() is None:
            worker.communicate(timeout=15)
        deadline = time.monotonic() + 15
        while time.monotonic() < deadline:
            readable, _, _ = select.select([ready_read], [], [], max(0.0, deadline - time.monotonic()))
            if not readable or not os.read(ready_read, 4096):
                break
        os.close(ready_read)
        fast_forward_polls.set()
        if staging_thread is not None:
            staging_thread.join(timeout=15)
    with lane.gate_admission(test_case.host, staging=True):
        pass
