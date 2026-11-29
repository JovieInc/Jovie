#!/usr/bin/env python3
"""Model families: the one place a concrete model id lives (ops/registry/capacity.json, `modelFamilies`).

A family (`openai:sol`, `anthropic:opus`, `zai:glm-flash`) names a tier. Its `latest` member is the newest id that
is available on every path in `requiredPaths`. Tim, 2026-11-29: "pin all models to latest" (JovieInc/ci
canon/MODELS.md); for OpenAI that means latest available on the subscription seats. Everything else reads an alias
such as `anthropic:opus@latest` or follows the rows `apply()` keeps in step: the capacity pricing paths and the
registry rows a family lists in `registryIds`.

Nothing regresses silently. A newer member whose list price is higher (input or output) than the current latest is
held, not moved (`hold.reason = price-higher`, cleared when the price falls). A measured regression after a move
rolls the family back to the previous member with a dated hold (`rollback`, or `judge` with a paired eval).

    model_families.py resolve anthropic:opus@latest [--native]   print the concrete id (--native: claude-opus-5-5)
    model_families.py check                       fail when any consumer row disagrees with `latest`
    model_families.py sync [--write]              observe provider lists, move aliases, report events
    model_families.py stale                       fail when the registry is >7 days behind a provider list
    model_families.py rollback FAMILY --reason R [--write]   move back one member and hold the regressed one
    model_families.py judge FAMILY --eval FILE [--write]     roll back when the paired eval rejects the successor

Evidence (no spend, no key): the Vercel AI Gateway public catalog proves the `api` path with list prices; the
Codex model catalog (`models_cache.json`, written by the Codex client) proves the `subscription` path. Reading
that cache is not driving a consumer CLI. A source that is missing gives no evidence and removes nothing.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE))
from atomic_state import atomic_write_text  # noqa: E402
CAPACITY_PATH = ROOT / "ops/registry/capacity.json"
MODEL_REGISTRY_PATH = ROOT / "scripts/backlog-orchestrator/config/model-registry.json"
PROVIDERS_PATH = ROOT / "packages/api-client/providers.json"
CODEX_CACHE = Path.home() / ".codex/models_cache.json"
SCHEMA = "jovie.model-families/v1"
DAY = 86400


class FamilyError(ValueError):
    pass


def _now_iso(now: float) -> str:
    return datetime.fromtimestamp(now, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _epoch(value) -> float | None:
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00")).timestamp()
    except ValueError:
        return None


def section(capacity: dict) -> dict:
    found = capacity.get("modelFamilies")
    if not isinstance(found, dict) or found.get("schema") != SCHEMA:
        raise FamilyError(f"capacity.json modelFamilies must declare schema {SCHEMA}")
    return found


def version(family: dict, model_id: str) -> tuple | None:
    """Numeric version of an id that exactly matches the family pattern (variants like -fast do not match)."""
    match = re.fullmatch(family["idPattern"], model_id)
    return tuple(int(p) for p in match.group(1).split(".")) if match else None


def parse_alias(alias: str) -> tuple[str, str]:
    key, _, selector = alias.partition("@")
    if not key or not key.count(":") == 1:
        raise FamilyError(f"alias must look like provider:family@latest, got {alias!r}")
    return key, selector or "latest"


def native(family: dict, model_id: str) -> str:
    """The provider's own API spelling. Anthropic's API and the Claude CLI write claude-opus-5-5 where the Gateway
    writes claude-opus-5.5; families with `nativeSeparator` translate the version dot."""
    sep = family.get("nativeSeparator")
    return model_id.replace(".", sep) if sep else model_id


def resolve(capacity: dict, alias: str, spelling: str = "catalog") -> str:
    key, selector = parse_alias(alias)
    families = section(capacity)["families"]
    if key not in families:
        raise FamilyError(f"unknown family {key}")
    family = families[key]
    spell = (lambda i: native(family, i)) if spelling == "native" else (lambda i: i)
    if selector == "latest":
        return spell(family["latest"])
    if any(m["id"] == selector for m in family["members"]):
        return spell(selector)
    raise FamilyError(f"{alias}: {selector} is not a member of {key}")


def _available(family: dict, member: dict) -> bool:
    return all(path in member.get("paths", []) for path in family["requiredPaths"])


def _price_higher(new: dict | None, cur: dict | None, tolerance: float = 0.0) -> bool:
    if not new or not cur:
        return False
    return new["in"] > cur["in"] * (1 + tolerance) + 1e-12 or new["out"] > cur["out"] * (1 + tolerance) + 1e-12


def _member(family: dict, model_id: str) -> dict | None:
    return next((m for m in family["members"] if m["id"] == model_id), None)


def newest_available(family: dict) -> dict | None:
    """Newest member on every required path that is not held (a price or regression hold skips that member)."""
    ranked = [(version(family, m["id"]), m) for m in family["members"] if _available(family, m) and not m.get("hold")]
    ranked = [(v, m) for v, m in ranked if v]
    return max(ranked, key=lambda pair: pair[0])[1] if ranked else None


def observe(capacity: dict, evidence: dict, now: float) -> list[dict]:
    """Fold provider lists into the members. `evidence` is {path: set of ids | None, prices: {id: {in, out}}}.
    New ids are recorded as available (status `available`); a path whose source gave no list (None) changes nothing."""
    events, stamp = [], _now_iso(now)
    by_prefix = evidence.get("apiByPrefix")
    for key, family in section(capacity)["families"].items():
        prefix = family.get("gatewayPrefix", "openai/")
        if by_prefix is not None:
            api_ids, prices = by_prefix.get(prefix), (evidence.get("pricesByPrefix") or {}).get(prefix, {})
        elif prefix == "openai/":
            api_ids, prices = evidence.get("api"), evidence.get("prices") or {}
        else:
            api_ids, prices = None, {}  # an OpenAI-only list is no evidence for another provider
        known = {m["id"]: m for m in family["members"]}
        seen: dict[str, set] = {}
        for path in ("api", "subscription"):
            ids = api_ids if path == "api" else evidence.get(path)
            if ids is None:
                continue
            for model_id in ids:
                if version(family, model_id):
                    seen.setdefault(model_id, set()).add(path)
        for model_id, paths in sorted(seen.items()):
            member = known.get(model_id)
            if member is None:
                member = {"id": model_id, "firstSeen": stamp, "paths": []}
                family["members"].append(member)
                events.append({"type": "new", "family": key, "id": model_id, "paths": sorted(paths)})
            for path in sorted(paths):
                if path not in member["paths"]:
                    member["paths"].append(path)
                    if member["firstSeen"] != stamp:
                        events.append({"type": "path-added", "family": key, "id": model_id, "path": path})
            if model_id in prices:
                new = {"in": prices[model_id]["in"], "out": prices[model_id]["out"]}
                if member.get("listPrice") != new:
                    member["listPrice"] = new
    section(capacity)["syncedAt"] = stamp
    return events


def price_holds(capacity: dict, now: float) -> list[dict]:
    """Hold every newer available member whose list price is above the current latest's; clear a price hold once the
    price is no longer higher. Tim expects newer to be cheaper or the same, so a higher price is news, not a move."""
    events = []
    tolerance = float(section(capacity).get("maxPriceRise", 0.0))
    for key, family in section(capacity)["families"].items():
        current = _member(family, family["latest"]) or {}
        cur_v = version(family, family["latest"]) or ()
        for member in family["members"]:
            v = version(family, member["id"])
            hold = member.get("hold") or {}
            if hold.get("reason") == "price-higher" and not _price_higher(member.get("listPrice"), current.get("listPrice"), tolerance):
                member.pop("hold")
                events.append({"type": "price-hold-cleared", "family": key, "id": member["id"]})
            elif not hold and v and v > cur_v and _available(family, member) and _price_higher(member.get("listPrice"), current.get("listPrice"), tolerance):
                member["hold"] = {"reason": "price-higher", "since": _now_iso(now), "latestPrice": current.get("listPrice")}
                events.append({"type": "price-hold", "family": key, "id": member["id"], "price": member.get("listPrice"),
                               "latest": family["latest"], "latestPrice": current.get("listPrice")})
    return events


def move_aliases(capacity: dict, now: float) -> list[dict]:
    """Move each family's `latest` to the newest member available on all required paths and not held. Newer only."""
    moves = []
    for key, family in section(capacity)["families"].items():
        best = newest_available(family)
        if not best or best["id"] == family["latest"]:
            continue
        if (version(family, best["id"]) or ()) <= (version(family, family["latest"]) or ()):
            continue
        moves.append({"type": "alias-move", "family": key, "from": family["latest"], "to": best["id"]})
        family["previous"] = family["latest"]
        family["latest"] = best["id"]
        family["latestSince"] = _now_iso(now)
    return moves


def rollback(capacity: dict, key: str, reason: str, now: float) -> dict:
    """Hold the current latest (a measured regression) and move back to the newest older member that is available and
    not held. The hold stays on that member; the next newer member moves the family forward again as usual."""
    families = section(capacity)["families"]
    if key not in families:
        raise FamilyError(f"unknown family {key}")
    family = families[key]
    bad = _member(family, family["latest"])
    if bad is None:
        raise FamilyError(f"{key}: latest {family['latest']} is not a member")
    bad["hold"] = {"reason": "regression", "since": _now_iso(now), "evidence": reason[:300]}
    bad_v = version(family, bad["id"]) or ()
    older = [(version(family, m["id"]), m) for m in family["members"]
             if _available(family, m) and not m.get("hold") and (version(family, m["id"]) or ()) < bad_v]
    older = [(v, m) for v, m in older if v]
    if not older:
        raise FamilyError(f"{key}: no older available member to roll back to")
    back = max(older, key=lambda pair: pair[0])[1]
    family["previous"], family["latest"], family["latestSince"] = bad["id"], back["id"], _now_iso(now)
    return {"type": "rollback", "family": key, "from": bad["id"], "to": back["id"], "reason": reason[:300]}


def stale(capacity: dict, now: float) -> list[dict]:
    """Alarms: a provider-listed id newer than `latest` that has waited past the limit (or never moved because it is
    missing a required path), or a registry not synced within the limit."""
    meta = section(capacity)
    limit = float(meta.get("staleAlarmDays", 7)) * DAY
    alarms = []
    synced = _epoch(meta.get("syncedAt"))
    if synced is None or now - synced > limit:
        alarms.append({"type": "sync-overdue", "syncedAt": meta.get("syncedAt")})
    for key, family in meta["families"].items():
        current = version(family, family["latest"]) or ()
        for member in family["members"]:
            if member.get("hold"):
                continue  # a held member is a recorded decision (price or regression), not a stuck sync
            v = version(family, member["id"])
            first = _epoch(member.get("firstSeen"))
            if v and v > current and first is not None and now - first > limit:
                alarms.append({"type": "behind-provider", "family": key, "latest": family["latest"], "newer": member["id"],
                               "paths": member["paths"], "missing": [p for p in family["requiredPaths"] if p not in member["paths"]],
                               "firstSeen": member["firstSeen"]})
    return alarms


# --- consumers: text-preserving rewrite (the JSON files are hand-formatted) -------------------------

def _num(value: float) -> str:
    return repr(float(value)) if float(value) != int(value) else f"{float(value):.1f}"


def apply_text(capacity: dict, capacity_text: str, models_text: str) -> tuple[str, str]:
    """Rewrite the concrete ids in the capacity pricing paths and the lane model registry to each family's `latest`."""
    meta = section(capacity)
    families = meta["families"]
    for key, family in families.items():
        latest = family["latest"]
        member = next(m for m in family["members"] if m["id"] == latest)
        for path in capacity.get("pricing", {}).get("paths", []):
            if path.get("family") != key or path["model"] == latest:
                continue
            old = path["model"]
            capacity_text = capacity_text.replace(f'"id": "{old}@', f'"id": "{latest}@').replace(f'"model": "{old}"', f'"model": "{latest}"')
        for registry_id in family.get("registryIds", []):
            start = models_text.find(f'"id": "{registry_id}"')
            if start < 0:
                raise FamilyError(f"{registry_id} is not in the lane model registry")
            end = models_text.find('"id":', start + 10)
            stop = end if end > 0 else len(models_text)
            block = models_text[start:stop]
            block = re.sub(r'("model": ")[^"]*(")', rf"\g<1>{latest}\2", block, count=1)
            block = re.sub(r'("family": ")[^"]*(")', rf"\g<1>{_generation(latest, family)}\2", block, count=1)
            price = member.get("listPrice")
            if price:
                block = re.sub(r'("list_price_in": )[0-9.]+', rf"\g<1>{_num(price['in'])}", block, count=1)
                block = re.sub(r'("list_price_out": )[0-9.]+', rf"\g<1>{_num(price['out'])}", block, count=1)
            models_text = models_text[:start] + block + models_text[stop:]
    return capacity_text, models_text


def _generation(model_id: str, family: dict | None = None) -> str:
    """gpt-6.1-sol -> gpt-6.1 (the lane registry's `family` field); other families name the id itself."""
    if family is not None and family.get("gatewayPrefix", "openai/") != "openai/":
        return model_id
    return re.sub(r"-(luna|terra|sol|astra)$", "", model_id)


# Files the bump never rewrites by text: the two maps (apply_text owns them), the task registry (its currentModel is
# moved by the eval-gated decision core, summer-config #311) and history.
REWRITE_SKIP = re.compile(
    r"(^|/)(node_modules|vendor|docs|fixtures|__tests__|__snapshots__|tests?|evals?|\.company-guards)/"
    r"|\.(test|spec|stories)\.[a-z]+$|\.(md|mdx|txt|lock|jsonl|png|jpe?g|gif|svg|webp|ico|pdf)$"
    r"|(^|/)CHANGELOG[^/]*$"
    r"|^(ops/registry/capacity\.json|scripts/backlog-orchestrator/config/model-registry\.json|ops/models/task-registry\.json)$")
REWRITE_EXT = re.compile(r"\.(m?[jt]sx?|cjs|py|json|ya?ml|toml|sh)$")


def _spellings(family: dict, model_id: str) -> list[str]:
    out = [model_id]
    alt = native(family, model_id)
    if alt != model_id:
        out.append(alt)
    return out


def rewrite_references(root: Path, files: list[str], capacity: dict, moves: list[dict]) -> list[str]:
    """Move every hard-coded copy of a moved id to the new latest, in the spelling it was written in (catalog
    `claude-opus-5.5` or native `claude-opus-5-5`, with or without the Gateway prefix). Returns the files changed.
    The PR that carries this merges only on green, so a literal some contract still needs fails its own test."""
    families = section(capacity)["families"]
    pairs = []
    for move in moves:
        family = families[move["family"]]
        prefix = family.get("gatewayPrefix", "openai/")
        catalog, native_to = move["to"], native(family, move["to"])
        for old in _spellings(family, move["from"]):
            written_native = old != move["from"] or "." not in move["from"]

            def to(match, written_native=written_native, prefix=prefix, catalog=catalog, native_to=native_to):
                before = match.string[max(0, match.start() - len(prefix)):match.start()]
                return catalog if before == prefix or not written_native else native_to
            pairs.append((re.compile(rf"(?<![\w.-]){re.escape(old)}(?![\w-]|\.\d)"), to))
    changed = []
    for rel in files:
        if REWRITE_SKIP.search(rel) or not REWRITE_EXT.search(rel):
            continue
        path = root / rel
        try:
            text = path.read_text()
        except (OSError, UnicodeDecodeError):
            continue
        new_text = text
        for pattern, new in pairs:
            new_text = pattern.sub(new, new_text)
        if new_text != text:
            atomic_write_text(path, new_text)
            changed.append(rel)
    return changed


def drift(capacity: dict, models: dict) -> list[str]:
    """Every consumer row must carry its family's `latest`."""
    errors = []
    by_id = {m.get("id"): m for m in models.get("models", [])}
    for key, family in section(capacity)["families"].items():
        latest = family["latest"]
        member = next((m for m in family["members"] if m["id"] == latest), None)
        if member is None or not _available(family, member):
            errors.append(f"{key}: latest {latest} is not available on {family['requiredPaths']}")
        if (newest := newest_available(family)) and newest["id"] != latest and (version(family, newest["id"]) or ()) > (version(family, latest) or ()):
            errors.append(f"{key}: {newest['id']} is available and newer than latest {latest}; run sync --write")
        for path in capacity.get("pricing", {}).get("paths", []):
            if path.get("family") == key and (path["model"] != latest or not path["id"].startswith(latest + "@")):
                errors.append(f"pricing path {path['id']} is not {latest}")
        for registry_id in family.get("registryIds", []):
            entry = by_id.get(registry_id)
            if not entry or entry.get("model") != latest:
                errors.append(f"model-registry {registry_id} model is {(entry or {}).get('model')}, expected {latest}")
            elif member and member.get("listPrice") and (entry.get("list_price_in"), entry.get("list_price_out")) != (member["listPrice"]["in"], member["listPrice"]["out"]):
                errors.append(f"model-registry {registry_id} list price differs from the {latest} member price")
    for path in capacity.get("pricing", {}).get("paths", []):
        if path.get("family") and path["family"] not in section(capacity)["families"]:
            errors.append(f"pricing path {path['id']} names unknown family {path['family']}")
    return errors


# --- evidence ---------------------------------------------------------------------------------------

def gateway_prefixes(capacity: dict) -> list[str]:
    return sorted({f.get("gatewayPrefix", "openai/") for f in section(capacity)["families"].values()})


def gateway_evidence(doc: dict, prefix: str = "openai/") -> tuple[set, dict]:
    ids, prices = set(), {}
    for row in doc.get("data", []):
        model_id = str(row.get("id", ""))
        if not model_id.startswith(prefix):
            continue
        bare = model_id[len(prefix):]
        ids.add(bare)
        pricing = row.get("pricing") or {}
        try:
            prices[bare] = {"in": round(float(pricing["input"]) * 1e6, 6), "out": round(float(pricing["output"]) * 1e6, 6)}
        except (KeyError, TypeError, ValueError):
            pass
    return ids, prices


def codex_evidence(doc: dict) -> set:
    """Listed (visible) Codex models; hidden helper models are not seats a lane may choose."""
    return {m["slug"] for m in doc.get("models", []) if m.get("visibility") == "list" and m.get("slug")}


def fetch_gateway() -> dict:
    sys.path.insert(0, str(HERE.parent))
    from apiclient import ApiClient  # the one client layer; the Gateway catalog is public, so the credential is empty-labelled
    host = json.loads(PROVIDERS_PATH.read_text())["providers"]["ai-gateway"]["hosts"][0]  # host comes from the one provider registry
    return ApiClient("ai-gateway", "public-catalog").request(f"https://{host}/v1/models", priority="poll").json()


def read_codex(path: Path = CODEX_CACHE) -> dict | None:
    try:
        return json.loads(path.read_text())
    except (OSError, ValueError):
        return None


def collect(gateway_doc: dict | None, codex_doc: dict | None, prefixes: list[str] | None = None) -> dict:
    evidence: dict = {"api": None, "subscription": None, "prices": {}}
    if gateway_doc:
        evidence["api"], evidence["prices"] = gateway_evidence(gateway_doc)
        evidence["apiByPrefix"], evidence["pricesByPrefix"] = {}, {}
        for prefix in prefixes or []:
            evidence["apiByPrefix"][prefix], evidence["pricesByPrefix"][prefix] = gateway_evidence(gateway_doc, prefix)
    if codex_doc:
        evidence["subscription"] = codex_evidence(codex_doc)
    return evidence


def sync(capacity_text: str, models_text: str, evidence: dict, now: float) -> dict:
    capacity = json.loads(capacity_text)
    events = observe(capacity, evidence, now)
    events += price_holds(capacity, now)
    moves = move_aliases(capacity, now)
    new_capacity_text = _merge_section(capacity_text, capacity)
    new_capacity_text, new_models_text = apply_text(capacity, new_capacity_text, models_text)
    return {"events": events, "moves": moves, "capacityText": new_capacity_text, "modelsText": new_models_text,
            "alarms": stale(capacity, now), "changed": new_capacity_text != capacity_text or new_models_text != models_text}


def _compact(text: str) -> str:
    """Join short scalar arrays onto one line, as the repo formatter (biome) prints them (80 columns)."""
    def join(match: re.Match) -> str:
        items = [i.strip() for i in match.group(2).split(",\n")]
        line = f"{match.group(1)}[{', '.join(items)}]"
        return line if len(line) <= 79 else match.group(0)
    return re.sub(r'(?m)^( *"[^"\n]+": )\[\n((?: +(?:"[^"\n]*"|-?[0-9.]+),?\n)+) *\](,?)', lambda m: join(m) + m.group(3), text)


def _merge_section(text: str, capacity: dict) -> str:
    """Replace the `modelFamilies` object in the file text; the rest of the hand formatting is untouched."""
    start = text.index('"modelFamilies"')
    open_at = text.index("{", start)
    depth, i = 0, open_at
    while True:
        depth += {"{": 1, "}": -1}.get(text[i], 0)
        if depth == 0:
            break
        i += 1
    body = _compact(json.dumps(section(capacity), indent=2).replace("\n", "\n  "))
    return text[:open_at] + body + text[i + 1:]


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    sub = parser.add_subparsers(dest="cmd", required=True)
    sub.add_parser("check")
    sub.add_parser("stale")
    r = sub.add_parser("resolve")
    r.add_argument("alias")
    r.add_argument("--native", action="store_true", help="the provider's own spelling (claude-opus-5-5)")
    b = sub.add_parser("rollback")
    b.add_argument("family")
    b.add_argument("--reason", required=True)
    b.add_argument("--write", action="store_true")
    j = sub.add_parser("judge")
    j.add_argument("family")
    j.add_argument("--eval", required=True, help='JSON {"base": {success, n, usd}, "cand": {success, n, usd}}')
    j.add_argument("--write", action="store_true")
    s = sub.add_parser("sync")
    s.add_argument("--write", action="store_true")
    s.add_argument("--codex-cache", default=str(CODEX_CACHE))
    s.add_argument("--gateway-file", help="read a saved Gateway catalog instead of fetching")
    args = parser.parse_args(argv)
    capacity_text, models_text = CAPACITY_PATH.read_text(), MODEL_REGISTRY_PATH.read_text()
    capacity = json.loads(capacity_text)
    now = time.time()
    if args.cmd == "resolve":
        print(resolve(capacity, args.alias, "native" if args.native else "catalog"))
        return 0
    if args.cmd in ("rollback", "judge"):
        if args.cmd == "judge":
            import model_radar  # noqa: PLC0415
            ev = json.loads(Path(args.eval).read_text())
            verdict = model_radar.successor_verdict(ev["base"], ev["cand"])
            if verdict["decision"] != "reject":
                print(json.dumps({"verdict": verdict, "rollback": None}, indent=2))
                return 0
            reason = f"paired eval rejected the successor: {verdict['why']}"
        else:
            verdict, reason = None, args.reason
        move = rollback(capacity, args.family, reason, now)
        new_capacity, new_models = apply_text(capacity, _merge_section(capacity_text, capacity), models_text)
        if args.write:
            atomic_write_text(CAPACITY_PATH, new_capacity)
            atomic_write_text(MODEL_REGISTRY_PATH, new_models)
        print(json.dumps({"verdict": verdict, "rollback": move, "written": args.write}, indent=2))
        return 0
    if args.cmd == "check":
        errors = drift(capacity, json.loads(models_text))
        print(json.dumps({"ok": not errors, "errors": errors}, indent=2))
        return 1 if errors else 0
    if args.cmd == "stale":
        alarms = stale(capacity, now)
        print(json.dumps({"ok": not alarms, "alarms": alarms}, indent=2))
        return 1 if alarms else 0
    gateway = json.loads(Path(args.gateway_file).read_text()) if args.gateway_file else None
    if gateway is None:
        try:
            gateway = fetch_gateway()
        except Exception as error:  # a dead source gives no evidence and removes nothing
            print(json.dumps({"source": "gateway", "failed": type(error).__name__}), file=sys.stderr)
    evidence = collect(gateway, read_codex(Path(args.codex_cache)), gateway_prefixes(capacity))
    result = sync(capacity_text, models_text, evidence, now)
    if args.write and result["changed"]:
        atomic_write_text(CAPACITY_PATH, result["capacityText"])
        atomic_write_text(MODEL_REGISTRY_PATH, result["modelsText"])
    print(json.dumps({k: result[k] for k in ("events", "moves", "alarms", "changed")}, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
