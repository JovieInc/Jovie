---
paths: [".github/workflows/ci.yml", ".github/ci-harness/ci-typecheck-ci-ratchet.json", "scripts/ci-typecheck-ci-telemetry.mjs", "scripts/ci-runner-kill-guard.mjs", "scripts/lib/ci-typecheck-telemetry.mjs"]
---

# CI web typecheck telemetry (JOV-17155)

## Invariant

`JOV-INV-048` — every `ci-fast (typecheck)` run records structured web typecheck metrics and enforces hard ratchets. Runner OOM/SIGTERM (exit **137** / **143**) must **fail loud** (never masquerade as a green skip).

## What CI records

On each typecheck job:

- **wallTimeMs** — `typecheck` lane wall clock
- **peakRssKb** — `/usr/bin/time` peak RSS on `@jovie/web` `tsc` when needed (`scripts/ci-typecheck-ci-telemetry.mjs`)
- **instantiations** / **checkMs** — `WEB_TEST_TYPECHECK_DIAGNOSTICS=1` extended diagnostics on the web-tests lane

Artifacts: GitHub Actions artifact `ci-typecheck-telemetry-*` (latest JSON + append-only trend).

## Ratchet harness

`.github/ci-harness/ci-typecheck-ci-ratchet.json` — baseline + `marginFraction` (default 10%). Ceilings auto-shrink when baselines are lowered; never loosen without `gate-change:` override (`JOV-INV-045`).

## Agent rules

- Do not weaken ratchet baselines or skip `--enforce` on the telemetry step.
- Do not treat exit 137/143 as flaky infrastructure (distinct from web-tests OOM exit **75**).
- When improving typecheck performance, lower harness baselines and keep margins tight.