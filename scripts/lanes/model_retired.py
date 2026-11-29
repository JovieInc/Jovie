"""Retired model ids and Workers AI twins, read from the one model map (ops/registry/capacity.json).

`modelFamilies.retired` lists ids a provider has retired ({id, provider, retiredOn}); a call to one
fails (Workers AI answers 410 Gone, error 5028). The company model-pin guard fails any scanned file
that names one (JovieInc/ci canon/MODELS.md). A family member's `workersAi` names its Workers AI twin.

    workers_ai(capacity, "deepseek:flash")  ->  (twin id, member listPrice)
picks the newest member of the family whose twin is live, so a caller on Workers AI never asks for
a retired twin and never moves to another size tier.
"""
from __future__ import annotations

from model_families import section, version


def retired(capacity: dict) -> dict[str, dict]:
    """Retired id -> its ledger row."""
    return {row["id"]: row for row in section(capacity).get("retired", [])}


def workers_ai(capacity: dict, family_key: str) -> tuple[str, dict]:
    """The newest live Workers AI twin in one family, with that member's list price ({in, out} per 1M)."""
    gone = retired(capacity)
    family = section(capacity)["families"][family_key]
    live = [m for m in family["members"] if m.get("workersAi") and m["workersAi"] not in gone]
    if not live:
        raise LookupError(f"{family_key}: no member has a live Workers AI twin")
    best = max(live, key=lambda m: version(family, m["id"]) or ())
    return best["workersAi"], best.get("listPrice") or {}


def price_of(capacity: dict, twin: str) -> dict | None:
    """List price of the member whose Workers AI twin is `twin`, if the map names one."""
    for family in section(capacity)["families"].values():
        for member in family["members"]:
            if member.get("workersAi") == twin:
                return member.get("listPrice")
    return None


def errors(capacity: dict) -> list[str]:
    """A family whose latest, or a member whose twin, is retired is a map error."""
    gone, out = retired(capacity), []
    for key, family in section(capacity)["families"].items():
        if family["latest"] in gone:
            out.append(f"{key}: latest {family['latest']} is retired")
        for member in family["members"]:
            if member.get("workersAi") in gone:
                out.append(f"{key}: {member['id']} Workers AI twin {member['workersAi']} is retired")
    return out
