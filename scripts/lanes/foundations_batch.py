#!/usr/bin/env python3
"""Flag a batch of 10+ open PRs in one domain that lack a linked foundation decision.

Foundations-first intake (Tim, 2026-12-30): do not fan out a domain until a
recorded decision exists. This check reads an open-PR snapshot and reports every
domain whose unlinked batch is at least BATCH_MIN. It never files Linear issues
and never changes rulesets.

A PR is linked when its title, body, or labels name a foundation decision:
`Foundation:`, `foundation-decision:`, DS_FOUNDATION_V1, TASTE.md, DESIGN.md,
canon/VOICE.md, JOV-9709, or the offer record.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from collections import defaultdict
from pathlib import Path

BATCH_MIN = 10
SCHEMA = "jovie-foundations-batch/v1"

FOUNDATION_RE = re.compile(
    r"(?:foundation(?:-decision)?\s*:\s*\S+"
    r"|DS_FOUNDATION_V1"
    r"|TASTE\.md"
    r"|DESIGN\.md"
    r"|canon/VOICE\.md"
    r"|JOV-9709"
    r"|offer record"
    r"|linked foundation)",
    re.I,
)

# Longest / most specific first. Title, labels, and changed paths all feed the text.
DOMAIN_RULES: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("pricing", re.compile(r"pric(?:e|ing)|checkout|stripe|billing|entitlement|offer record|plan screen", re.I)),
    ("copy", re.compile(r"copywriting|voice canon|copy floor|microcopy|banned word", re.I)),
    ("data-model", re.compile(r"schema map|drizzle|migration|data model", re.I)),
    ("ux-design-system", re.compile(r"design system|design token|taste\.md|ui-feel|storybook|noir ion|system b|painted design", re.I)),
    ("marketing", re.compile(r"marketing|homepage|about page|\bblog\b", re.I)),
    ("settings-ia", re.compile(r"settings|app shell|sidebar", re.I)),
    ("profile-audience", re.compile(r"profile|claim flow|get alerts|audience", re.I)),
    ("chat-agent", re.compile(r"\bchat\b|ovie inbox|founder chat", re.I)),
    ("ovie-ops", re.compile(r"\bovie\b|\bsummer\b", re.I)),
    ("ios-macos", re.compile(r"\bios\b|testflight|macos|mac app", re.I)),
    ("ci-factory", re.compile(r"\bci\b|merge queue|preflight|factory|lanes?", re.I)),
    ("security", re.compile(r"security|ghsa-|secadv", re.I)),
    ("auth", re.compile(r"sign[- ]in|oauth|passkey", re.I)),
    ("library-content", re.compile(r"\blibrary\b|smart[- ]link|playlist", re.I)),
    ("legal-compliance", re.compile(r"privacy|terms|compliance", re.I)),
    ("skills-agents", re.compile(r"\bskill|agents\.md|gbrain", re.I)),
)


def _label_names(pr: dict) -> list[str]:
    names = []
    for item in pr.get("labels") or []:
        if isinstance(item, dict):
            names.append(str(item.get("name") or ""))
        else:
            names.append(str(item))
    return [name for name in names if name]


def _file_paths(pr: dict) -> list[str]:
    paths = []
    for item in pr.get("files") or []:
        if isinstance(item, dict):
            paths.append(str(item.get("path") or item.get("filename") or ""))
        else:
            paths.append(str(item))
    return [path for path in paths if path]


def pr_text(pr: dict) -> str:
    """Title, labels, and paths classify the domain. Body is reserved for the foundation link."""
    return " ".join(
        [
            str(pr.get("title") or ""),
            " ".join(_label_names(pr)),
            " ".join(_file_paths(pr)[:40]),
        ]
    )


def foundation_text(pr: dict) -> str:
    return " ".join([str(pr.get("title") or ""), str(pr.get("body") or ""), " ".join(_label_names(pr))])


def domain_of(pr: dict) -> str:
    labels = [name.lower() for name in _label_names(pr)]
    for name in labels:
        if name.startswith("ws:"):
            key = name[3:]
            mapped = {
                "design-system": "ux-design-system",
                "ui-ia": "ux-design-system",
                "design-gate": "ux-design-system",
                "pricing": "pricing",
                "billing": "pricing",
                "copy": "copy",
                "marketing": "marketing",
                "profiles-marketing": "marketing",
                "chat-agent": "chat-agent",
                "ovie-ops": "ovie-ops",
                "native-apps": "ios-macos",
                "symphony-throughput": "ci-factory",
                "library-content": "library-content",
            }.get(key)
            if mapped:
                return mapped
        if name in {"foundation", "design-system"}:
            return "ux-design-system" if name == "design-system" else domain_of({**pr, "labels": []})
    text = pr_text(pr)
    for domain, rule in DOMAIN_RULES:
        if rule.search(text):
            return domain
    return "unlabeled-other"


def linked_foundation(pr: dict) -> bool:
    labels = {name.lower() for name in _label_names(pr)}
    if "foundation" in labels or "foundation-decision" in labels:
        return True
    return bool(FOUNDATION_RE.search(foundation_text(pr)))


def load_prs(payload) -> list[dict]:
    if isinstance(payload, list):
        return [row for row in payload if isinstance(row, dict)]
    if isinstance(payload, dict):
        for key in ("prs", "pullRequests", "nodes"):
            rows = payload.get(key)
            if isinstance(rows, list):
                return [row for row in rows if isinstance(row, dict)]
    return []


def scan(prs: list[dict], batch_min: int = BATCH_MIN) -> dict:
    grouped: dict[str, list[dict]] = defaultdict(list)
    for pr in prs:
        grouped[domain_of(pr)].append(pr)
    flags = []
    domains = []
    for domain, rows in sorted(grouped.items(), key=lambda item: (-len(item[1]), item[0])):
        unlinked = [pr for pr in rows if not linked_foundation(pr)]
        entry = {
            "domain": domain,
            "open": len(rows),
            "unlinked": len(unlinked),
            "linked": len(rows) - len(unlinked),
            "numbers": [pr.get("number") for pr in unlinked],
        }
        domains.append(entry)
        if len(unlinked) >= batch_min:
            flags.append(
                {
                    "domain": domain,
                    "unlinked": len(unlinked),
                    "batchMin": batch_min,
                    "numbers": entry["numbers"],
                    "reason": (
                        f"{len(unlinked)} open {domain} PRs have no linked foundation decision; "
                        f"hold the batch until a foundation is recorded"
                    ),
                }
            )
    return {
        "schema": SCHEMA,
        "batchMin": batch_min,
        "open": len(prs),
        "flagged": bool(flags),
        "flags": flags,
        "domains": domains,
    }


def signals_from_report(report: dict) -> list[dict]:
    out = []
    for flag in report.get("flags") or []:
        domain = str(flag["domain"])
        slug = re.sub(r"[^a-z0-9]+", "-", domain.lower()).strip("-") or "x"
        out.append(
            {
                "schema": "jovie-factory-signal/v1",
                "fingerprint": f"foundations-batch-{slug}",
                "source": "foundations-batch",
                "title": f"Hold the {domain} PR batch until a foundation decision is linked",
                "problem": flag["reason"]
                + f" PR numbers: {', '.join(str(n) for n in flag.get('numbers') or [])}.",
                "acceptance": [
                    f"Every open {domain} PR cites a recorded foundation decision, or the batch stays parked",
                    "Doctor writes a factory-signal when the open-PR snapshot shows at least {flag['batchMin']} unlinked PRs in this domain",
                    "scripts/tests/test_foundations_batch.py encodes the threshold and foundation-link rules (no GitHub required check yet)",
                ],
                "metric": {
                    "name": f"unlinked open {domain} PRs",
                    "baseline": flag["unlinked"],
                    "target": 0,
                    "measuredBy": "scripts/lanes/foundations_batch.py scan of state/open-prs.json",
                },
            }
        )
    return out


def read_snapshot(path: Path) -> list[dict]:
    try:
        return load_prs(json.loads(path.read_text()))
    except (OSError, ValueError):
        return []


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--prs-json", help="open PR snapshot (gh pr list --json ...)")
    parser.add_argument("--state", help="lanes state dir; reads open-prs.json when --prs-json is omitted")
    parser.add_argument("--batch-min", type=int, default=BATCH_MIN)
    args = parser.parse_args(argv)
    if args.prs_json:
        prs = read_snapshot(Path(args.prs_json))
    elif args.state:
        prs = read_snapshot(Path(args.state) / "open-prs.json")
    else:
        prs = load_prs(json.load(sys.stdin))
    report = scan(prs, batch_min=args.batch_min)
    print(json.dumps(report, indent=1))
    return 1 if report["flagged"] else 0


if __name__ == "__main__":
    sys.exit(main())
