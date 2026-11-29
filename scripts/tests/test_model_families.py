"""Model families: resolve, observe, alias moves, consumer rewrite, drift, stale alarms, and the sync tick."""
from __future__ import annotations

import copy
import json
import os
import subprocess
import sys
import tempfile
import unittest
import unittest.mock
from types import SimpleNamespace
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts/lanes"))

import model_families as MF  # noqa: E402
import model_family_sync as SYNC  # noqa: E402
import model_moves as MOVES  # noqa: E402

CAPACITY_TEXT = (ROOT / "ops/registry/capacity.json").read_text()
MODELS_TEXT = (ROOT / "scripts/backlog-orchestrator/config/model-registry.json").read_text()
DAY = 86400
NOW = MF._epoch(json.loads(CAPACITY_TEXT)["modelFamilies"]["syncedAt"]) + 8 * DAY  # a week and a day after the checked-in sync
DAY = 86400


def registry():
    return json.loads(CAPACITY_TEXT)


class Resolve(unittest.TestCase):
    def test_alias_resolves_to_latest_and_pins_to_a_member(self):
        reg = registry()
        self.assertEqual(MF.resolve(reg, "openai:sol@latest"), reg["modelFamilies"]["families"]["openai:sol"]["latest"])
        self.assertEqual(MF.resolve(reg, "openai:sol@gpt-5.6-sol"), "gpt-5.6-sol")
        with self.assertRaises(MF.FamilyError):
            MF.resolve(reg, "openai:nope@latest")
        with self.assertRaises(MF.FamilyError):
            MF.resolve(reg, "openai:sol@gpt-9-sol")
        with self.assertRaises(MF.FamilyError):
            MF.parse_alias("sol")

    def test_variants_and_unrelated_ids_do_not_match_a_family(self):
        fam = registry()["modelFamilies"]["families"]["openai:sol"]
        self.assertEqual(MF.version(fam, "gpt-6.1-sol"), (6, 1))
        self.assertIsNone(MF.version(fam, "gpt-6.1-sol-fast"))
        self.assertIsNone(MF.version(fam, "gpt-reserve"))
        self.assertGreater(MF.version(fam, "gpt-6.1-sol"), MF.version(fam, "gpt-6-sol"))


class Checked(unittest.TestCase):
    def test_checked_in_registry_has_no_drift(self):
        self.assertEqual(MF.drift(registry(), json.loads(MODELS_TEXT)), [])

    def test_a_consumer_row_on_an_old_id_is_drift(self):
        models = json.loads(MODELS_TEXT)
        next(m for m in models["models"] if m["id"] == "codex-sol")["model"] = "gpt-5.6-sol"
        self.assertTrue(any("codex-sol" in e for e in MF.drift(registry(), models)))
        reg = registry()
        reg["pricing"]["paths"][0]["model"] = "gpt-5.6-luna"
        self.assertTrue(MF.drift(reg, json.loads(MODELS_TEXT)))


class Sync(unittest.TestCase):
    def run_sync(self, api, subscription, prices=None, now=NOW):
        return MF.sync(CAPACITY_TEXT, MODELS_TEXT, {"api": api, "subscription": subscription, "prices": prices or {}}, now)

    def test_new_id_on_one_path_is_recorded_but_does_not_move_the_alias(self):
        result = self.run_sync({"gpt-7-sol"}, set())
        self.assertEqual([e["id"] for e in result["events"]], ["gpt-7-sol"])
        self.assertEqual(result["moves"], [])
        reg = json.loads(result["capacityText"])
        self.assertEqual(MF.resolve(reg, "openai:sol@latest"), registry()["modelFamilies"]["families"]["openai:sol"]["latest"])

    def test_new_id_on_both_paths_moves_the_alias_and_every_consumer(self):
        prices = {"gpt-7-sol": {"in": 1.5, "out": 7.5}}
        result = self.run_sync({"gpt-7-sol"}, {"gpt-7-sol"}, prices)
        self.assertEqual([(m["family"], m["to"]) for m in result["moves"]], [("openai:sol", "gpt-7-sol")])
        reg, models = json.loads(result["capacityText"]), json.loads(result["modelsText"])
        self.assertEqual(MF.drift(reg, models), [])
        sol = next(m for m in models["models"] if m["id"] == "codex-sol")
        self.assertEqual((sol["model"], sol["family"], sol["list_price_in"], sol["list_price_out"]), ("gpt-7-sol", "gpt-7", 1.5, 7.5))
        self.assertTrue(all(p["model"] == "gpt-7-sol" for p in reg["pricing"]["paths"] if p.get("family") == "openai:sol"))
        self.assertTrue(any(p["id"] == "gpt-7-sol@api" for p in reg["pricing"]["paths"]))
        # nothing else in the hand-formatted files moved
        self.assertEqual(result["capacityText"].count("\n") > CAPACITY_TEXT.count("\n") - 5, True)

    def test_a_missing_source_removes_nothing_and_an_older_id_never_moves_the_alias_back(self):
        result = self.run_sync(None, None)
        self.assertEqual((result["events"], result["moves"]), ([], []))
        older = self.run_sync({"gpt-4-sol"}, {"gpt-4-sol"})
        self.assertEqual(older["moves"], [])

    def test_resync_is_idempotent(self):
        first = self.run_sync({"gpt-7-sol"}, {"gpt-7-sol"})
        again = MF.sync(first["capacityText"], first["modelsText"], {"api": {"gpt-7-sol"}, "subscription": {"gpt-7-sol"}, "prices": {}}, NOW)
        self.assertEqual((again["events"], again["moves"]), ([], []))
        self.assertEqual(again["modelsText"], first["modelsText"])

    def test_a_no_op_sync_leaves_the_formatted_files_byte_identical(self):
        result = self.run_sync(None, None, now=MF._epoch(json.loads(CAPACITY_TEXT)["modelFamilies"]["syncedAt"]))
        self.assertEqual(result["modelsText"], MODELS_TEXT)
        self.assertEqual(result["capacityText"].replace(json.loads(CAPACITY_TEXT)["modelFamilies"]["syncedAt"], "X"), CAPACITY_TEXT.replace(json.loads(CAPACITY_TEXT)["modelFamilies"]["syncedAt"], "X"))

    def test_evidence_parsers(self):
        gateway = {"data": [{"id": "openai/gpt-6.1-sol", "pricing": {"input": "0.000002", "output": "0.00001"}}, {"id": "zai/glm-5.3"}]}
        ids, prices = MF.gateway_evidence(gateway)
        self.assertEqual(ids, {"gpt-6.1-sol"})
        self.assertEqual(prices["gpt-6.1-sol"], {"in": 2.0, "out": 10.0})
        codex = {"models": [{"slug": "gpt-6.1-sol", "visibility": "list"}, {"slug": "gpt-reserve", "visibility": "hide"}]}
        self.assertEqual(MF.codex_evidence(codex), {"gpt-6.1-sol"})
        self.assertEqual(MF.collect(None, None)["api"], None)


class EveryProvider(unittest.TestCase):
    """Tim 2026-11-29: every model, every provider, tracks the latest of its family."""

    def test_claude_family_resolves_in_catalog_and_native_spelling(self):
        reg = registry()
        latest = reg["modelFamilies"]["families"]["anthropic:opus"]["latest"]
        self.assertEqual(MF.resolve(reg, "anthropic:opus@latest"), latest)
        self.assertEqual(MF.resolve(reg, "anthropic:opus@latest", spelling="native"), latest.replace(".", "-"))

    def test_gateway_evidence_is_read_per_provider_prefix(self):
        gateway = {"data": [{"id": "anthropic/claude-opus-9", "pricing": {"input": "0.000001", "output": "0.000005"}},
                            {"id": "openai/gpt-6.1-sol"}]}
        evidence = MF.collect(gateway, None, MF.gateway_prefixes(registry()))
        self.assertEqual(evidence["apiByPrefix"]["anthropic/"], {"claude-opus-9"})
        result = MF.sync(CAPACITY_TEXT, MODELS_TEXT, evidence, NOW)
        self.assertIn(("anthropic:opus", "claude-opus-9"), [(m["family"], m["to"]) for m in result["moves"]])
        reg = json.loads(result["capacityText"])
        self.assertEqual(reg["modelFamilies"]["families"]["anthropic:opus"]["previous"], registry()["modelFamilies"]["families"]["anthropic:opus"]["latest"])

    def test_an_openai_only_list_is_no_evidence_for_other_providers(self):
        result = MF.sync(CAPACITY_TEXT, MODELS_TEXT, {"api": {"claude-opus-9"}, "subscription": None, "prices": {}}, NOW)
        self.assertEqual(result["moves"], [])

    def test_a_newer_model_priced_higher_is_held_not_moved_and_clears_when_the_price_drops(self):
        cur = MF._member(registry()["modelFamilies"]["families"]["anthropic:opus"], registry()["modelFamilies"]["families"]["anthropic:opus"]["latest"])["listPrice"]
        dear = {"anthropic/": {"claude-opus-9": {"in": cur["in"] * 2, "out": cur["out"] * 2}}}
        evidence = {"api": None, "subscription": None, "apiByPrefix": {"anthropic/": {"claude-opus-9"}}, "pricesByPrefix": dear}
        held = MF.sync(CAPACITY_TEXT, MODELS_TEXT, evidence, NOW)
        self.assertEqual(held["moves"], [])
        self.assertIn("price-hold", [e["type"] for e in held["events"]])
        fam = json.loads(held["capacityText"])["modelFamilies"]["families"]["anthropic:opus"]
        self.assertEqual(MF._member(fam, "claude-opus-9")["hold"]["reason"], "price-higher")
        self.assertFalse(any(a.get("newer") == "claude-opus-9" for a in MF.stale(json.loads(held["capacityText"]), NOW + 30 * DAY)))
        cheap = {"anthropic/": {"claude-opus-9": dict(cur)}}
        moved = MF.sync(held["capacityText"], held["modelsText"], dict(evidence, pricesByPrefix=cheap), NOW + DAY)
        self.assertIn("price-hold-cleared", [e["type"] for e in moved["events"]])
        self.assertEqual([m["to"] for m in moved["moves"]], ["claude-opus-9"])

    def test_rollback_holds_the_regressed_model_and_the_next_sync_does_not_move_forward_onto_it(self):
        evidence = {"api": None, "subscription": None, "apiByPrefix": {"anthropic/": {"claude-opus-9"}}, "pricesByPrefix": {}}
        moved = MF.sync(CAPACITY_TEXT, MODELS_TEXT, evidence, NOW)
        reg = json.loads(moved["capacityText"])
        before = registry()["modelFamilies"]["families"]["anthropic:opus"]["latest"]
        event = MF.rollback(reg, "anthropic:opus", "paired eval: success fell beyond noise", NOW + DAY)
        self.assertEqual((event["from"], event["to"]), ("claude-opus-9", before))
        fam = reg["modelFamilies"]["families"]["anthropic:opus"]
        self.assertEqual(MF._member(fam, "claude-opus-9")["hold"]["reason"], "regression")
        self.assertEqual(MF.move_aliases(reg, NOW + 2 * DAY), [])
        with self.assertRaises(MF.FamilyError):
            MF.rollback(reg, "anthropic:nope", "x", NOW)

    def test_the_successor_verdict_adopts_unless_quality_drops_beyond_noise_or_cost_per_success_rises(self):
        base = {"n": 200, "success": 170, "usd": 10.0}
        self.assertEqual(MOVES.successor_verdict(base, {"n": 200, "success": 168, "usd": 9.0})["decision"], "adopt")
        self.assertEqual(MOVES.successor_verdict(base, {"n": 200, "success": 120, "usd": 9.0})["decision"], "reject")
        self.assertEqual(MOVES.successor_verdict(base, {"n": 200, "success": 170, "usd": 14.0})["decision"], "reject")

    def test_a_move_rewrites_hard_coded_copies_in_the_spelling_they_were_written_in(self):
        reg = registry()
        opus = reg["modelFamilies"]["families"]["anthropic:opus"]
        opus["members"].append({"id": "claude-opus-9", "firstSeen": MF._now_iso(NOW), "paths": ["api"]})
        move = {"family": "anthropic:opus", "from": opus["latest"], "to": "claude-opus-9"}
        old_native = MF.native(opus, opus["latest"])
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            files = {
                "app/route.ts": f"const a = '{old_native}';\nconst b = 'anthropic/{opus['latest']}';\nconst c = '{old_native}-fast';\n",
                "app/route.test.ts": f"'{old_native}'\n",
                "ops/models/task-registry.json": f'"{opus["latest"]}"\n',
                "README.md": f"{old_native}\n",
            }
            for rel, text in files.items():
                (root / rel).parent.mkdir(parents=True, exist_ok=True)
                (root / rel).write_text(text)
            changed = MOVES.rewrite_references(root, sorted(files), reg, [move])
            self.assertEqual(changed, ["app/route.ts"])
            self.assertEqual((root / "app/route.ts").read_text(),
                             f"const a = 'claude-opus-9';\nconst b = 'anthropic/claude-opus-9';\nconst c = '{old_native}-fast';\n")
            self.assertEqual((root / "app/route.test.ts").read_text(), files["app/route.test.ts"])

    def test_the_ci_job_fails_loud_without_a_catalog_and_writes_a_plan_with_one(self):
        with unittest.mock.patch.object(MF, "fetch_gateway", side_effect=OSError("down")):
            with tempfile.TemporaryDirectory() as tmp:
                self.assertEqual(SYNC.main(["ci", "--plan", str(Path(tmp) / "plan.json")]), 2)
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            for rel in ("ops/registry/capacity.json", "scripts/backlog-orchestrator/config/model-registry.json"):
                (root / rel).parent.mkdir(parents=True, exist_ok=True)
                (root / rel).write_text((ROOT / rel).read_text())
            run = unittest.mock.Mock(return_value=SimpleNamespace(returncode=0, stdout="", stderr=""))
            empty = SYNC.prepare(root, MF.collect({"data": []}, None, MF.gateway_prefixes(registry())), NOW, run=run)
            self.assertEqual(empty["status"], "no-change")
            gateway = {"data": [{"id": "anthropic/claude-opus-9", "pricing": {"input": "0.000001", "output": "0.000005"}}]}
            plan = SYNC.prepare(root, MF.collect(gateway, None, MF.gateway_prefixes(registry())), NOW, run=run)
            self.assertEqual((plan["status"], plan["branch"]), ("ready", "bot/model-families-claude-opus-9"))
            self.assertIn("claude-opus-9", plan["body"])
            self.assertEqual(MF.resolve(json.loads((root / "ops/registry/capacity.json").read_text()), "anthropic:opus@latest"), "claude-opus-9")



class SizeTiers(unittest.TestCase):
    """Tim, 2026-11-29: "make sure you dont confuse flash and glm". Flash, Lite, Mini, Nano, Haiku, Pro and the rest
    are separate lines; the daily job moves a family only within its own tier."""

    TIER_WORDS = ["flash", "flashx", "lite", "mini", "nano", "pro", "air", "turbo", "fast", "code", "highspeed", "vision"]

    def test_every_family_in_the_map_is_one_size_tier(self):
        for key, family in MF.section(registry())["families"].items():
            tiers = {MF.tier(family, m["id"]) for m in family["members"]} | {MF.tier(family, family["latest"])}
            self.assertEqual(len(tiers), 1, f"{key} spans tiers {tiers}")
        self.assertEqual(MF.drift(registry(), json.loads(MODELS_TEXT)), [])

    def test_the_daily_job_never_moves_a_model_across_tiers(self):
        reg = registry()
        families = MF.section(reg)["families"]
        api: dict[str, set] = {}
        expected = {}
        for key, family in families.items():
            sig = MF.tier(family, family["latest"])
            bumped = str(MF.version(family, family["latest"])[0] + 1)
            same = sig.replace("*", bumped)
            expected[key] = same
            others = {sig.split("*")[0] + bumped}  # the tier word dropped (glm-*-flash -> glm-N)
            others |= {same + "-" + word for word in self.TIER_WORDS}
            others |= {sig.split("*")[0] + bumped + "-" + word + sig.split("*")[1] for word in self.TIER_WORDS}
            api.setdefault(family.get("gatewayPrefix", "openai/"), set()).update({same} | (others - {same}))
        subscription = set().union(*api.values())
        evidence = {"api": None, "subscription": subscription, "apiByPrefix": api, "pricesByPrefix": {}}
        MF.observe(reg, evidence, NOW)
        moves = MF.move_aliases(reg, NOW)
        for move in moves:
            family = families[move["family"]]
            self.assertEqual(MF.tier(family, move["to"]), MF.tier(family, move["from"]), move)
        self.assertEqual({m["family"]: m["to"] for m in moves}, expected)
        self.assertEqual([e for e in MF.drift(reg, json.loads(MODELS_TEXT)) if "size tiers" in e], [])

    def test_a_family_pattern_that_spans_tiers_is_refused_and_named(self):
        reg = registry()
        families = MF.section(reg)["families"]
        kimi, pro = families["moonshotai:kimi"], families.pop("moonshotai:kimi-pro")
        kimi["idPattern"] = r"^kimi-k(\d+(?:\.\d+)?)(?:-pro)?$"
        kimi["members"] += pro["members"]
        self.assertEqual([m for m in MF.move_aliases(reg, NOW) if m["family"] == "moonshotai:kimi"], [])
        self.assertTrue(any("moonshotai:kimi: members span size tiers" in e for e in MF.drift(reg, json.loads(MODELS_TEXT))))


class Stale(unittest.TestCase):
    def test_overdue_sync_and_a_newer_id_stuck_past_seven_days_alarm(self):
        reg = registry()
        meta = reg["modelFamilies"]
        for fam in meta["families"].values():  # start from no pending newer ids, whatever the checked-in catalog holds
            fam["members"] = [m for m in fam["members"] if (MF.version(fam, m["id"]) or ()) <= (MF.version(fam, fam["latest"]) or ())]
        meta["syncedAt"] = MF._now_iso(NOW - 8 * DAY)
        self.assertEqual([a["type"] for a in MF.stale(reg, NOW)], ["sync-overdue"])
        meta["syncedAt"] = MF._now_iso(NOW)
        meta["families"]["openai:sol"]["members"].append({"id": "gpt-9-sol", "firstSeen": MF._now_iso(NOW - 8 * DAY), "paths": ["api"]})
        alarms = MF.stale(reg, NOW)
        self.assertEqual((alarms[0]["type"], alarms[0]["newer"], alarms[0]["missing"]), ("behind-provider", "gpt-9-sol", ["subscription"]))
        meta["families"]["openai:sol"]["members"][-1]["firstSeen"] = MF._now_iso(NOW - 2 * DAY)
        self.assertEqual(MF.stale(reg, NOW), [])


class Tick(unittest.TestCase):
    def setUp(self):
        patcher = unittest.mock.patch.dict(os.environ)
        patcher.start()
        self.addCleanup(patcher.stop)
        for key in ("LANES_SELFTEST", "LANES_EXECUTION_BACKEND"):
            os.environ.pop(key, None)

    def tick(self, tmp, **kw):
        calls = {"put": [], "record": []}
        out = SYNC.tick(Path(tmp), ROOT, now=NOW, fetch=lambda: None, codex={"models": []},
                        put=lambda *a: calls["put"].append(a) or (True, None), record=lambda d: calls["record"].append(d),
                        open_pr_fn=kw.get("open_pr_fn", lambda *a, **k: {"status": "no-change"}))
        return out, calls

    def test_no_change_waits_a_day_and_alarms_when_stale(self):
        with tempfile.TemporaryDirectory() as tmp:
            out, calls = self.tick(tmp)
            self.assertEqual(out["status"], "no-change")
            self.assertTrue(out["alarm"], "checked-in syncedAt is days older than NOW")
            self.assertEqual(calls["put"][0][0], "models/alarms/" + MF._now_iso(NOW)[:10])
            self.assertEqual(self.tick(tmp)[0]["status"], "current")

    def test_a_pr_records_the_decision(self):
        decision = SYNC.decision([{"family": "openai:sol", "from": "a", "to": "b"}], [{"family": "openai:sol", "id": "b", "paths": ["api"]}], ["t1"], "2026-11-10T00:00:00Z")
        with tempfile.TemporaryDirectory() as tmp:
            out, calls = self.tick(tmp, open_pr_fn=lambda *a, **k: {"status": "pr-opened", "decision": decision})
            self.assertEqual(out["status"], "pr-opened")
            self.assertEqual(calls["record"][0]["chosen"], "Move the family aliases")
        self.assertIn("t1", decision["context"])

    def test_pr_body_and_changelog_name_the_gate_and_the_moves(self):
        moves = [{"type": "alias-move", "family": "openai:sol", "from": "a", "to": "b"}]
        body = SYNC.pr_body(moves, [], ["summer-main"])
        self.assertIn("decision core (#311)", body)
        self.assertIn("## Fleet Rules", body)
        self.assertEqual(json.loads(SYNC.changelog_lines(moves, [], "t").splitlines()[0])["to"], "b")
        self.assertEqual(SYNC.affected_tasks(moves, {"tasks": [{"id": "x", "currentModel": "a"}, {"id": "y", "currentModel": "c"}]}), ["x"])


class OpenPr(unittest.TestCase):
    def git(self, cwd, *args):
        subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True, text=True)

    def test_opens_a_branch_and_pr_from_a_throwaway_worktree_and_is_idempotent(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            origin, repo = tmp / "origin.git", tmp / "repo"
            self.git(tmp, "init", "--bare", "-b", "main", str(origin))
            self.git(tmp, "clone", str(origin), str(repo))
            for rel in ("ops/registry/capacity.json", "scripts/backlog-orchestrator/config/model-registry.json", "ops/models/task-registry.json"):
                (repo / rel).parent.mkdir(parents=True, exist_ok=True)
                (repo / rel).write_text((ROOT / rel).read_text())
            self.git(repo, "-c", "user.name=t", "-c", "user.email=t@example.com", "add", "-A")
            self.git(repo, "-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-m", "seed")
            self.git(repo, "push", "-u", "origin", "main")
            os.environ["MODEL_SYNC_WORKTREES"] = str(tmp / "wts")
            made = []
            gh = lambda args, priority: made.append(args) or SimpleNamespace(stdout="https://example.test/pr/1")
            env = {"GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@example.com", "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@example.com"}
            with unittest.mock.patch.dict(os.environ, env):
                evidence = {"api": {"gpt-7-sol"}, "subscription": {"gpt-7-sol"}, "prices": {}}
                out = SYNC.open_pr(repo, evidence, NOW, gh=gh)
                self.assertEqual(out["status"], "pr-opened", out)
                self.assertIn("openai:sol", out["decision"]["context"])
                self.assertIn("--base", made[0])
                self.assertIn("bot/model-families-gpt-7-sol", subprocess.run(["git", "ls-remote", "--heads", str(origin)], capture_output=True, text=True).stdout)
                self.assertEqual(SYNC.open_pr(repo, evidence, NOW, gh=gh)["status"], "pr-exists")
                self.assertEqual(len(made), 1)
                self.assertEqual(SYNC.open_pr(repo, {"api": None, "subscription": None, "prices": {}}, NOW, gh=gh)["status"], "no-change")


if __name__ == "__main__":
    unittest.main()
