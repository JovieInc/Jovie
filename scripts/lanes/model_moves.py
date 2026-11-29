#!/usr/bin/env python3
"""Model moves: what follows a family's alias move (JovieInc/ci canon/MODELS.md, Tim 2026-11-29: "pin all models
to latest").

`rewrite_references` moves hard-coded copies of a moved id in the tree (the bump PR carries the rewrite and merges
only on green). `successor_verdict` judges a newer member of the family a task already runs against a paired eval.
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from atomic_state import atomic_write_text  # noqa: E402
from model_families import native, section  # noqa: E402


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
    with a dot as the catalog writes it, or the native dashed form, with or without the Gateway prefix). Returns the files changed.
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


def successor_verdict(base: dict, cand: dict, *, z: float = 1.96) -> dict:
    """A newer member of the family a task already runs (JovieInc/ci canon/MODELS.md rule 5, Tim 2026-11-29: "pin all
    models to latest"). The successor does not have to prove a gain: adopt unless success is worse beyond noise or
    cost per successful outcome is higher. A different family still goes through `verdict` (gain beyond noise)."""
    import model_radar  # noqa: PLC0415  (lazy: the radar loads the corpus client)
    out = model_radar.verdict(base, cand, z=z)
    ratio = out["costPerSuccessRatio"]
    if out["successDelta"] < -out["noise"]:
        decision, why = "reject", "success is worse beyond noise"
    elif ratio is None or ratio > 1:
        decision, why = "reject", "cost per success is higher than the current member"
    else:
        decision, why = "adopt", "same-family successor: no loss beyond noise and no higher cost per success"
    return {**out, "decision": decision, "why": why}
