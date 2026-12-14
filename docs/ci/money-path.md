# Jovie CI money path

[JOV-17068](https://linear.app/jovie/issue/JOV-17068) tracks this audit. The
[branch protection record](../../.github/BRANCH_PROTECTION.md) and
[merge queue guide](../../.github/MERGE_QUEUE.md) identify the five required
contexts. The workflow definitions below establish the job dependencies.
Runner routing and live ruleset settings can drift from the checked-in policy.

```mermaid
flowchart TD
  PR["PR targeting main"] --> Source["Required on source SHA: PR Ready, Migration Guard, Fork PR Gate, PR Size Guard, Company guards"]
  Source --> Enroll["Queue enrollment: current green head, eligible and conflict-free"]
  Enroll --> Group["Native merge_group: same required contexts on combined SHA"]
  Group --> Main["Squash merge to main"]
  Main --> ReleaseReady["Release gate: Main Release Ready and exact main CI evidence"]
  ReleaseReady --> Staging["Staging Controller: exact staging deploy, canary and journey evidence"]
  Staging --> Production["Production Controller: authorize exact generation and release"]
  Main --> Golden["Golden Path: real auth and Stripe test-mode journey"]
  Golden --> Production
  Production --> Verified["Promote and verify exact served production generation"]
  Nightly["Secondary clock: Golden Path Nightly dispatch receipt"] -.-> Golden
  Main -.-> Advisory["Secondary evidence: full E2E matrix and manual synthetic monitoring"]
```

## What each gate proves

| Stage | Blocking evidence | Secondary evidence or limits |
| --- | --- | --- |
| Source PR | [CI](../../.github/workflows/ci.yml) aggregates fast checks, exact-head coverage, secret scan, risk and path selection, Golden Path Lock and Slop Guard into `PR Ready`. Selected blog, visual and Pen jobs also have to pass. Migration, fork, size and company policy report separately. | The inactive `PR Ready` counterpart is skipped on this event. Golden Path Lock enforces the checked-in contract. The real-auth purchase journey runs elsewhere. |
| Native merge group | The five required contexts must report on the combined SHA. The active `PR Ready` includes group admission, fast checks and coverage, with selected unit, build/layout, cross-product, eval and database work. Fork and size policy revalidate group members. | Apple unit/build work can run on queue-proven main after the queue. Manual preview and deep browser lanes are outside the five required contexts. |
| Main and staging | `Main Release Ready` evaluates queue provenance or the main fallback. The [Staging Controller](../../.github/workflows/staging-controller.yml) binds staging to completed source CI. The [release workflow](../../.github/workflows/production-release.yml) proves the staging deployment, canary and exact-SHA staging journey. | A superseded main run can complete successfully with release authorization set to false. |
| Production | The [Production Controller](../../.github/workflows/production-controller.yml) binds the staging result to source CI. The release workflow checks lineage and journey evidence, migrates and promotes. `Production Verified` requires the matching generation and production probe results. | Remediation and changelog jobs report downstream. See the [deployment probe contract](production-deployment-probes.md) for the exact-origin and build-identity requirements. |

## Dependency graph ranked by shipping impact

Rows trace the workflow to the job, runner, trigger and credential or evidence
dependency. The rank reflects how much of the shipping path an outage can stop.

| Rank | Workflow → job | Runner → trigger → credential or evidence | Failure impact |
| --- | --- | --- | --- |
| 1 | [Merge Queue Green Enroll](../../.github/workflows/merge-queue-green-enroll.yml) → Enqueue green PRs → native queue → CI combined-head PR Ready | Control-plane runner, Ubuntu fallback → required-check completion, PR events or main reconciliation → CI App token; queue CI uses Actions and GitHub API availability | The documented sole enqueue writer and native queue are serial dependencies for changes reaching main. A lost wake, failed credential, conflict, or missing combined-head check holds new work upstream of release. The same dependency across other repositories remains a hypothesis. |
| 2 | Staging Controller → staging receipt → Production Controller → authorize → release → Production Verified | Hosted Ubuntu plus the fixed Linux runner for fleet authorization → CI and staging completion events → exact CI and staging receipts, GitHub App, Doppler staging/production and Vercel credentials | An outage or missing receipt leaves merged work undeployed or unverified. Production mutation also shares one FIFO lease across controller attempts. |
| 3 | [Golden Path](../../.github/workflows/golden-path.yml) → Golden Path (manual) → release journey gate | Hosted Ubuntu → main push or dispatch → isolated Neon branch, real auth, Stripe test-mode and exact journey artifact | Auth/billing promotion depends on fresh qualifying evidence. [Golden Path Nightly](../../.github/workflows/golden-path-nightly.yml) uses a scheduled or manual dispatch to refresh evidence on quiet days. A clock or dispatch outage can leave the last result stale even while PR checks pass. |
| 4 | [E2E Full Browser Matrix](../../.github/workflows/e2e-full-matrix.yml) → E2E (Chrome + Firefox) | Hosted Ubuntu → Gem tick via `clock_e2e_full_matrix` or manual dispatch → standalone web build artifact on the full path | A missed Gem tick or failed build can leave broad browser coverage stale without blocking admission. |
| 5 | [Production Synthetic Monitoring](../../.github/workflows/synthetic-monitoring.yml) → Production Synthetic Tests | Hosted Ubuntu → manual dispatch while scheduled probes are paused (JOV-16969) → Doppler production binding and deployed endpoints | An absent run or skipped probe leaves a gap in independent production monitoring. |

For an incident, match the PR SHA, combined SHA, main SHA and served build
through their respective receipts. Check the assertion job and its executed
cases for product evidence. A dispatch receipt only establishes that the
launcher completed. The source for each hop is linked above so the map can
be checked when a workflow changes.
