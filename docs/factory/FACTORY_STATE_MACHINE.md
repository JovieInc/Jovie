# Factory state machine

**Schema:** `jovie-factory-fsm/v1` (`scripts/factory/fsm-manifest.json`)

Every factory stage is a **checked, bounded** state. A transition is not complete until its **mandatory receipt** exists (stage events, GitHub or Linear history, or `jovie.factory-failure/v1` when a guard fires). Stage identities and producers stay aligned with [`docs/metrics/stage-manifest.json`](../metrics/stage-manifest.json); `node scripts/factory/fsm-manifest-check.mjs` fails CI when the FSM drifts.

## Scope

| Entity | Span | Terminal stages |
| --- | --- | --- |
| `linear-intake` | Triage → classified | `classified` |
| `shipping` | Issue → production verified → Linear closed | `closed` (after `verified`) |

Dense shipping path:

```mermaid
stateDiagram-v2
  direction LR
  [*] --> issue
  issue --> eligible
  eligible --> admitted
  admitted --> worker-start
  worker-start --> pr-open
  pr-open --> prepush-preflight
  prepush-preflight --> gate-seat
  gate-seat --> gate
  gate --> ready
  ready --> queued
  queued --> merged
  merged --> deployed
  deployed --> verified
  verified --> closed
  closed --> [*]
```

## Max dwell

Each stage lists `maxDwellMinutes` in the manifest. `null` means “no automatic stall guard on dwell alone” (entry or terminal stages). When dwell exceeds the bound **and** the mandatory receipt for the outgoing edge is missing, upstream emitters or `jovie.factory-failure/v1` must fire within one automation interval (see silent-stall guards below).

## Silent-stall guards (fail loud)

These never stay quiet: they call `emitFactoryFailure` (`scripts/lib/factory-failure-event.mjs`) → Linear remediation fingerprint → Ovie HUD push. No Slack.

| Guard | Detector | Owner |
| --- | --- | --- |
| Queue freeze | `QUEUE_FREEZE=1` while one or more PRs are eligible for green enroll | `merge-queue-green-enroll` reconcile (`scripts/factory/run-silent-stall-guards.mjs`) |
| Parked green dwell | Ready, **CLEAN**, `<!-- jovie-auto-ready: park -->`, no explicit stop hold (`hold`, `gated`, `incident`, `queue-deferred`), dwell **> 48h** since green (or `updatedAt`) | same reconcile job |
| Automation registry | `automation-liveness` row `status=stale` past `maxStalenessMinutes` in `canon/automation-registry.jsonl` | `automation-liveness.yml` |

### Queue freeze lift

While frozen, enroll and rearm jobs are skipped but **reconcile still runs** the stall guard. Lift:

```sh
gh variable set QUEUE_FREEZE --body 0 -R JovieInc/Jovie
```

Full runbook: [`.github/MERGE_QUEUE.md`](../../.github/MERGE_QUEUE.md#queue-freeze-queue-watch-runbook).

## Receipts

- **Edges:** `mandatoryReceipt` on each transition in `fsm-manifest.json` (for example `github-pr:merge-queue-enqueued`, `jovie-stage-event/v1:lanes-stage-feed:gate`).
- **Guards:** `jovie.factory-failure/v1` with stable `fingerprint` (for example `factory-stall-queue-freeze-eligible-greens`).

## Tests

- `node scripts/factory/fsm-manifest-check.mjs`
- `node --test scripts/lib/__tests__/factory-silent-stall-guards.test.mjs`
- `node --test scripts/lib/__tests__/factory-fsm-manifest.test.mjs`