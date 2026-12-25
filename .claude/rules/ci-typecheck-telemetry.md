---
paths: [".github/workflows/ci.yml", ".github/ci-harness/ci-typecheck-ci-ratchet.json", "scripts/ci-typecheck-ci-telemetry.mjs", "scripts/ci-fast-lanes.mjs", "scripts/lib/ci-typecheck-telemetry.mjs"]
---

# CI web typecheck telemetry (JOV-17155)

## Invariant

`JOV-INV-048` — every `ci-fast (typecheck)` run records structured web typecheck metrics and enforces hard ratchets. Runner OOM/SIGTERM (exit **137** / **143**) must **fail loud** (never masquerade as a green skip).

## What CI records

On each typecheck job:

- **wallTimeMs** — `typecheck` lane wall clock
- **peakRssKb** — `/usr/bin/time` maximum process RSS from the same invocation
- **checkMs** — summed extended diagnostics from affected compiler tasks in the timed lane. When only web tests run, use their diagnostic receipt and timing. Reused or skipped work is not a measurement.
- **instantiations** — a second pass over the same tasks with one checker (`WORK_COUNT_ARGS`), after every timed lane ended. The timed lanes split files between parallel checkers that each redo shared types, so their count moves by about 20% when an unrelated edit reorders the files (JOV-17914). Never judge or re-base instantiations from the timed lane. A failed count, or a package without one, fails the lane.

Artifacts: GitHub Actions artifact `ci-typecheck-telemetry-*` (latest JSON + up to 200 observations restored within Actions cache scope).

## Ratchet harness

`.github/ci-harness/ci-typecheck-ci-ratchet.json` — baseline + `marginFraction` (default 10%). Ceilings auto-shrink when baselines are lowered; never loosen without `gate-change:` override (`JOV-INV-045`).

## Agent rules

- Do not weaken ratchet baselines or skip `--enforce` on the telemetry step.
- Do not treat exit 137/143 as flaky infrastructure (distinct from web-tests OOM exit **75**).
- When improving typecheck performance, lower harness baselines and keep margins tight.
