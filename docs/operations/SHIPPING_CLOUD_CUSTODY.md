# Shipping cloud custody (Gem-independent)

Status: **policy locked** — mechanical shipping custody must complete on GitHub-hosted
runners even when the Gem self-hosted pool is offline.

Executable ratchet: `scripts/lib/__tests__/shipping-custody-hosted-runner.test.mjs`

## Goal

Deterministic shipping (labels, policy gates, merge-queue hygiene, Summer reclaim)
must not share Gem’s power, disk, or travel schedule. Gem remains **optional**
for merge-gate capacity (`MERGE_GATE_POOL=fixed`), lane LLM execution, and
latency shortcuts (red wake files).

## Gem SPOF audit matrix

| Path | Runner default | Gem optional? | Notes |
| --- | --- | --- | --- |
| **Lane Fix Relay** `rerun-unacquired`, `relay`, `clear-settled-red` | `ubuntu-24.04` | No | Applies `lane-fix-*` labels and reruns acquisition failures on hosted. |
| **Lane Fix Relay** `wake-red` | `jovie-fixed` | Yes | Drops a wake file for faster lane ticks; does not gate custody (hosted `relay` already labeled). May queue when Gem is offline without blocking relay jobs. |
| **PR Fleet Rules** | `ubuntu-24.04` | No | Fork and internal PRs share pinned hosted runner. |
| **PR targets main** (PR events) | `ubuntu-24.04` | No | Ignores `RUNNER_CONTROL_PLANE`. |
| **PR targets main** (`merge_group` + `MERGE_GATE_POOL=fixed`) | `jovie-fixed` | Yes | Optional faster merge-gate; unset var → hosted. |
| **Merge group dead run sweep** | `ubuntu-24.04` | No | Cancels zombie merge_group runs after dequeue. |
| **Summer PR no-stall** | `ubuntu-24.04` | No | Reclaim + dispatch enroll / auto-ready. |
| **Auto-Ready Agent Drafts** | `ubuntu-latest` | No | Already hosted. |
| **PR conflict handler** | `ubuntu-latest` | No | Planner/rebase on hosted. |
| **Merge Queue Green Enroll** | `vars.RUNNER_CONTROL_PLANE` \|\| hosted | **Yes (today)** | All jobs still honor control-plane var until a follow-up pins enroll to hosted (#28351 queue). |
| **PR Size Guard** / **CI** merge_group gates | `MERGE_GATE_POOL=fixed` → Gem | Yes | Heavy validation; hosted fallback when var unset. |
| **Throughput sentinel** `green-enroll-backstop` | Gem lanes clock | Yes | Starved-queue dispatch when depth ≤ 1; Summer `ready-unenrolled` + enroll events are hosted backstops. |
| **Lane execution** (fix-now, work lanes) | Gem | Yes | LLM repair capacity, not custody. |

## Repository variables (after this doc)

- `RUNNER_CONTROL_PLANE` — **only** affects Merge Queue Green Enroll jobs today.
  Flipping it to Gem **does not** move relay, fleet rules, or PR base guard off hosted.
- `MERGE_GATE_POOL=fixed` — optional self-hosted merge_group gates (CI, Size Guard,
  PR targets main on merge_group).

## Related

- [`.github/MERGE_QUEUE.md`](../../.github/MERGE_QUEUE.md) — runner pool variables
- [`docs/operations/SUMMER_NO_STALL.md`](SUMMER_NO_STALL.md) — orphan reclaim
- `scripts/lib/shipping-custody-runner.mjs` — pinned job list