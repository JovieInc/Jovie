---
name: merge-queue-only
description: Land only through the GitHub merge queue. Use when enroll scripts, serialized land, or intake CLIs would write to main outside native queue semantics.
---

# merge-queue-only

`main` is written by the GitHub merge queue and required checks, not a custom lander.

## Do

- Push a feature branch and open a PR (`pr-ship`).
- Let GitHub required checks and the native merge queue merge when green.
- Stop after opening the PR. Do not merge yourself.

## Legacy wrappers (stay; do not depend on them for a harness swap)

- `merge-queue-green-enroll.yml` / `merge-queue-backend.mjs`
- `serialized-land.yml` / `scripts/lanes/serialized_land.py`
- `main-red-eject.yml`
- Merge-queue intake PRs and scripts

## Do not

- Push to `main`
- Merge your own PR
- Run enroll, intake, or serialized-land scripts as the portable land path
- Weaken or edit required checks
