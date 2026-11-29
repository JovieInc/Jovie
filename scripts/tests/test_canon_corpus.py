"""Deterministic coverage for the company canon -> GBrain refresher."""
from __future__ import annotations

import base64
import importlib.util
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts/lanes"))
SPEC = importlib.util.spec_from_file_location("canon_corpus", ROOT / "scripts/lanes/canon_corpus.py")
canon = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(canon)
import yc_corpus  # noqa: E402

NOW = 1_800_000_000.0
_GUARDS = []


def _forbidden(what):
    def refuse(*args, **kwargs):
        raise AssertionError(f"test attempted a real {what}: {args[:1]}")
    return refuse


def setUpModule():
    for target, name, what in ((subprocess, "Popen", "process spawn"), (subprocess, "run", "command"),
                               (yc_corpus.lifecycle, "run", "command")):
        guard = patch.object(target, name, _forbidden(what))
        guard.start()
        _GUARDS.append(guard)


def tearDownModule():
    while _GUARDS:
        _GUARDS.pop().stop()


def entry(path, sha, text=None):
    row = {"type": "file", "path": path, "sha": sha, "size": len(text or "x"),
           "html_url": f"https://github.com/x/blob/main/{path}"}
    if text is not None:
        row.update(encoding="base64", content=base64.b64encode(text.encode()).decode())
    return row


class FakeGitHub:
    def __init__(self, repos):
        self.repos, self.calls = repos, []

    def __call__(self, path):
        self.calls.append(path)
        repo = "/".join(path.split("/")[1:3])
        files = self.repos.get(repo)
        if isinstance(files, Exception):
            raise files
        if path.endswith("/contents/canon?ref=main"):
            return [{k: v for k, v in row.items() if k not in {"content", "encoding"}} for row in files]
        wanted = path.split("/contents/", 1)[1].split("?", 1)[0]
        return next(row for row in files if row["path"] == wanted)


class FakeBrain:
    def __init__(self, fail=()):
        self.pages, self.fail = {}, set(fail)

    def __call__(self, slug, title, body):
        if slug in self.fail:
            return False, "gbrain read-back missing page body"
        self.pages[slug] = body
        return True, None


AUTOMATION = "# Automation canon\n\n**No feature flags before launch** or for uncertified work.\n"
PRODUCT = "# Jovie Product Canon\n\nProduct exists to increase customer value delivered per week.\n"


class CanonCorpusTests(unittest.TestCase):
    def repos(self, ci_sha="c1", ci_text=AUTOMATION):
        return {"JovieInc/jovie": [entry("canon/PRODUCT.md", "p1", PRODUCT), entry("canon/ownership.json", "o1", "{}"),
                                   {"type": "dir", "path": "canon/strategy", "sha": "d1"}],
                "JovieInc/ci": [entry("canon/AUTOMATION.md", ci_sha, ci_text)]}

    def test_indexes_each_markdown_file_with_provenance_and_skips_unchanged_files(self):
        state, brain, github = {}, FakeBrain(), FakeGitHub(self.repos())
        result = canon.refresh(state, put=brain, fetch=github, day="2026-11-29T05:00:00Z")
        self.assertEqual((result["status"], result["changed"]), ("ok", 2))
        self.assertEqual(set(brain.pages), {"knowledge/canon/jovie/product", "knowledge/canon/ci/automation"})
        page = brain.pages["knowledge/canon/ci/automation"]
        self.assertIn('repository: "JovieInc/ci"', page)
        self.assertIn('blob_sha: "c1"', page)
        self.assertIn("copied 2026-11-29", page)
        self.assertIn("No feature flags before launch", page)
        self.assertNotIn("ownership", " ".join(brain.pages))  # JSON registries are not prose canon

        again = FakeGitHub(self.repos())
        result = canon.refresh(state, put=FakeBrain(fail={"knowledge/canon/ci/automation"}), fetch=again, day="d")
        self.assertEqual((result["status"], result["changed"], result["unchanged"]), ("ok", 0, 2))
        self.assertEqual(len(again.calls), 2)  # only the two listings; no file reads, no writes

    def test_a_changed_file_is_rewritten_and_a_removed_file_gets_a_removed_page(self):
        state = {}
        canon.refresh(state, put=FakeBrain(), fetch=FakeGitHub(self.repos()), day="2026-11-29T05:00:00Z")
        brain = FakeBrain()
        changed = self.repos(ci_sha="c2", ci_text=AUTOMATION + "\nShip visible.\n")
        changed["JovieInc/jovie"] = changed["JovieInc/jovie"][1:]  # PRODUCT.md removed
        result = canon.refresh(state, put=brain, fetch=FakeGitHub(changed), day="2026-11-30T05:00:00Z")
        self.assertEqual((result["changed"], result["removed"]), (1, 1))
        self.assertIn("Ship visible.", brain.pages["knowledge/canon/ci/automation"])
        removed = brain.pages["knowledge/canon/jovie/product"]
        self.assertIn("Removed canon: Jovie Product Canon", removed)
        self.assertNotIn("customer value", removed)
        self.assertEqual(state["files"]["JovieInc/jovie:canon/PRODUCT.md"]["status"], "removed")

    def test_failures_are_reported_and_retried_never_recorded_as_indexed(self):
        state = {}
        repos = self.repos()
        repos["JovieInc/jovie"] = RuntimeError("HTTP 502")
        result = canon.refresh(state, put=FakeBrain(fail={"knowledge/canon/ci/automation"}),
                               fetch=FakeGitHub(repos), day="d")
        self.assertEqual(result["status"], "failed")
        self.assertTrue(any("canon:jovie: listing RuntimeError: HTTP 502" in f for f in result["failures"]))
        self.assertTrue(any("gbrain write failed" in f for f in result["failures"]))
        self.assertNotIn("JovieInc/ci:canon/AUTOMATION.md", state.get("files", {}))
        # A failed listing never turns files into "removed" pages.
        result = canon.refresh(state, put=FakeBrain(), fetch=FakeGitHub(self.repos()), day="d")
        self.assertEqual((result["status"], result["changed"], result["removed"]), ("ok", 2, 0))

    def test_run_once_writes_state_and_schedules_the_next_attempt(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / canon.STATE_FILE
            result = canon.run_once(path, put=FakeBrain(), fetch=FakeGitHub(self.repos()), now=NOW)
            stored = json.loads(path.read_text())
            self.assertEqual(result["status"], "ok")
            self.assertEqual(stored["schema"], canon.STATE_SCHEMA)
            self.assertEqual(stored["nextAttemptAt"], NOW + canon.REFRESH_INTERVAL_S)
            self.assertEqual(stored["lastRun"]["at"], yc_corpus.now_iso(NOW))

    def test_tick_spawns_at_most_once_per_interval_and_records_spawn_failures(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_dir, spawned = Path(tmp), []
            first = canon.tick(state_dir, spawn=lambda *a, **k: spawned.append(a[0]), now=NOW)
            second = canon.tick(state_dir, spawn=lambda *a, **k: spawned.append(a[0]), now=NOW + 60)
            self.assertEqual((first["status"], second["status"], len(spawned)), ("scheduled", "current", 1))
            self.assertEqual(spawned[0][-3:-1], ["refresh", "--state"])

            def boom(*args, **kwargs):
                raise OSError("no python")
            with self.assertRaises(OSError):
                canon.tick(state_dir, spawn=boom, now=NOW + canon.RETRY_S + 1)
            stored = json.loads((state_dir / canon.STATE_FILE).read_text())
            self.assertIn("spawn: OSError: no python", stored["lastRun"]["failures"][0])

    def test_release_self_test_never_schedules_or_fetches(self):
        with patch.dict("os.environ", {"LANES_SELFTEST": "1"}), tempfile.TemporaryDirectory() as tmp:
            self.assertEqual(canon.tick(Path(tmp))["status"], "selftest-skipped")
            with self.assertRaises(yc_corpus.SelftestEffectRefused):
                canon.gh_fetch("repos/JovieInc/ci/contents/canon?ref=main")

    def test_knowledge_ticks_run_only_on_the_owner_and_isolate_failures(self):
        with tempfile.TemporaryDirectory() as tmp, patch.dict("os.environ", {"YC_CORPUS_OWNER": "gem"}), \
                patch.object(yc_corpus, "tick", side_effect=RuntimeError("yc down")), \
                patch.object(canon, "tick", return_value={"status": "scheduled"}):
            out = canon.knowledge_ticks(Path(tmp), "gem")
            self.assertEqual(out["canonCorpus"], {"status": "scheduled"})
            self.assertEqual(out["ycCorpusError"], "RuntimeError: yc down")
            self.assertNotIn("ycCorpus", out)
            elsewhere = canon.knowledge_ticks(Path(tmp), "ruby")
            self.assertEqual(elsewhere["canonCorpus"], {"status": "not-owner", "owner": "gem"})
            self.assertEqual(elsewhere["ycCorpus"], {"status": "not-owner", "owner": "gem"})


if __name__ == "__main__":
    unittest.main()
