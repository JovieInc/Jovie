# Nix content-addressed test selection pilot (JOV-18682)

Status: **pilot** (planner + shrink-only ratchet; workflow admission shadow next).

Linear: [JOV-18682](https://linear.app/jovie/issue/JOV-18682).

## What ships in this slice

- `scripts/lib/ci-nix-test-jobs.manifest.json` — pilot job graph (inputs per CI test target).
- `scripts/lib/ci-nix-content-address.mjs` — Git blob digest per input glob set.
- `scripts/lib/ci-nix-test-selection.mjs` — planner: fresh vs cache-hit jobs, docs-only and comment-only → **zero fresh test jobs**.
- `scripts/ci-nix-test-selection.mjs` — `plan`, `check-fixtures`, `validate-ratchet` CLI.
- `scripts/lib/ci-nix-test-selection.ratchet.json` — shrink-only fixture ceilings.
- `scripts/nix/flake.nix` — stock Nix entry (`nix -C scripts/nix run .#ci-nix-plan`, `nix -C scripts/nix run .#ci-nix-fixtures`).

## Measured targets (standing policy)

| Target | Pilot enforcement |
| --- | --- |
| ≥90% jobs skipped when inputs unchanged | `unchanged-noop` fixture `minSkipFraction: 0.9` |
| Docs-only → zero fresh tests | `docs-only-jov-12618` `maxFreshTestJobs: 0` |
| Comment-only → zero fresh tests | `comment-only-typescript` fixture (tests) |
| Shrink-only fresh-jobs ratchet | `ci-nix-test-selection.ratchet.json` |

## Commands

```bash
node scripts/ci-nix-test-selection.mjs plan --base origin/main
node scripts/ci-nix-test-selection.mjs check-fixtures
```

With Nix installed:

```bash
nix -C scripts/nix run .#ci-nix-plan -- --base origin/main
nix -C scripts/nix run .#ci-nix-fixtures
```

## Next wiring (not this PR)

- Shadow mode in Source Validation / CI: print planner receipt, still run jobs, compare skip predictions.
- Expand manifest from workflow job inventory; retire duplicate hand-kept path lists ([JOV-17394](https://linear.app/jovie/issue/JOV-17394)).
- Record live `freshTestJobs` per PR into Shipping SLO metrics.