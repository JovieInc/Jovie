"""JOV-16231: self-test process-stop grace stays short; production stays long."""
from __future__ import annotations

import importlib.util
import os
import signal
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts/lanes"))
SPEC = importlib.util.spec_from_file_location(
    "process_ownership", ROOT / "scripts/lanes/process_ownership.py"
)
ownership = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(ownership)


class ProcessStopGraceTest(unittest.TestCase):
    def test_production_keeps_long_term_window(self):
        with patch.dict(os.environ, {}, clear=False):
            os.environ.pop("LANES_SELFTEST", None)
            os.environ.pop("LANES_EXECUTION_BACKEND", None)
            self.assertEqual(ownership.process_stop_signal_grace(), (15.0, 5.0))

    def test_selftest_markers_shorten_grace(self):
        for env in ({"LANES_SELFTEST": "1"}, {"LANES_EXECUTION_BACKEND": "local-test"}):
            with self.subTest(env=env), patch.dict(os.environ, env, clear=False):
                self.assertEqual(ownership.process_stop_signal_grace(), (1.0, 1.0))

    def test_term_ignorer_still_escalates_under_local_test(self):
        # State proof only: SIGTERM-ignorer drains via SIGKILL under local-test.
        with tempfile.TemporaryDirectory() as tmp, patch.dict(
            os.environ, {"LANES_EXECUTION_BACKEND": "local-test"}, clear=False
        ):
            ready = Path(tmp) / "ready"
            proc = subprocess.Popen(
                [
                    sys.executable,
                    "-c",
                    "import signal,time,pathlib;"
                    "signal.signal(signal.SIGTERM, signal.SIG_IGN);"
                    f"pathlib.Path({str(ready)!r}).write_text('1');"
                    "time.sleep(30)",
                ],
                start_new_session=True,
            )
            try:
                for _ in range(500):
                    if ready.exists():
                        break
                    time.sleep(0.01)
                self.assertTrue(ready.exists(), "child never armed SIG_IGN")
                term_grace, kill_grace = ownership.process_stop_signal_grace()
                self.assertEqual((term_grace, kill_grace), (1.0, 1.0))
                os.kill(proc.pid, signal.SIGTERM)
                try:
                    proc.wait(timeout=term_grace + 0.2)
                except subprocess.TimeoutExpired:
                    os.kill(proc.pid, signal.SIGKILL)
                    proc.wait(timeout=kill_grace + 1)
                self.assertIsNotNone(proc.poll())
            finally:
                if proc.poll() is None:
                    os.kill(proc.pid, signal.SIGKILL)
                    proc.wait(timeout=2)


if __name__ == "__main__":
    unittest.main()
