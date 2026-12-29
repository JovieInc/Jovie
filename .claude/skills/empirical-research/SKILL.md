---
name: empirical-research
description: Judgment for debugging, performance, and claims. Load before fixing or optimizing — measure, reproduce, compare to a baseline, record evidence.
---

# empirical-research

Judgment only. Hermetic tests, CI topology guards, and invariant lanes enforce many mechanical rules; this skill decides *when* and *how* to gather proof.

## Before you fix

1. **Reproduce** — same route, payload, flag state, and role. A fix without a repro is a guess.
2. **Classify the signal** — transient transport, missing data, wrong logic, or stale config. Transient failures are **unknown or degraded**, never “empty success” or green-by-absence (`apps/web/app/app/(shell)/dashboard/actions/dashboard-read-recovery.ts`, `apps/web/lib/auth/session-read-replay.ts`).
3. **Baseline** — capture before metrics (latency, query count, bundle size, log line, screenshot). Store commands and outputs in the PR.
4. **Change one variable** — isolate the intervention; avoid drive-by edits that erase causality.

## Before you optimize

- Measure on a path that matters to [project-goals](../project-goals/SKILL.md) outcomes, not micro-benchmarks on cold code.
- Compare after against the same baseline; report regressions even if the task “succeeded.”
- Prefer existing harnesses (`pnpm turbo test`, targeted Vitest, `scripts/invariants/*`, `pnpm preflight:changed`) over ad-hoc scripts.

## Evidence in the PR

- Failing test or command output **before** the fix, passing **after** (or explicit explanation when hermetic reproduction is impossible).
- Links to CI runs, Sentry issues, or staging captures when they are the repro.
- For perf: numbers with units, environment note (cloud CI vs local), and whether the gain exceeds noise.

## When not to experiment

- Production data edits, live deploys, or credential changes — out of scope.
- Disabling or weakening a required check to get green — fix the cause.

## Output

Hypothesis, repro steps, baseline, result, and what guard (test, ratchet, type) prevents recurrence. If you added prose, name its enforcer or mark `<!-- judgment -->`.