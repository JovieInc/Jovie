# Growth-loop activation number

**Issue:** [JOV-18453](https://linear.app/jovie/issue/JOV-18453) slice 1
**Canon:** [`canon/growth-activation.json`](../../canon/growth-activation.json)
**Pre-flight receipt:** f81e4e73f5c2

## The one number

| Field | Value |
| --- | --- |
| **Id** | `activated_creators` |
| **Definition** | External user with `creator_profiles.onboarding_completed_at` set (onboarding finished) |
| **Authority** | `apps/web/lib/activation/admitted-activation.ts#activatedUserSql` |
| **Founder funnel stage** | `onboarding_complete` |
| **Pilot primary outcome** | `activated` (72h horizon, JOV-6468) |

Every growth loop in `canon/growth-loops.jsonl` and every experiment in `canon/growth-experiments.jsonl` reports variant performance against this id only. Per-loop funnel stages (`metrics.signups`, `metrics.activated` in the registry) stay diagnostic for attribution timing; they are not alternate activation scores.

## Why this event (not claim, start-chat, or paid)

1. **Company convergence:** `canon/metrics.json` already audits `activated_creators` with this SQL owner. Golden-path activation ratchets (`scripts/metrics/golden-path-ratchets.mjs --row activation`) and the sprint scoreboard read the same predicate.
2. **Revenue prediction:** The activation pilot (`ACTIVATION_PILOT_SPEC`) measures `activated` as the primary outcome and lists `paid_converted` / `retained_30d` as downstream outcomes—so optimization targets the bridge event most correlated with later revenue without waiting for sparse paid counts.
3. **Rejected alternatives:** Claim and start-chat fire earlier but do not require first value; paid users are too rare at current volume for per-loop RSI (see baseline below).

## Baseline (production, external population)

Committed ratchet baseline (`docs/metrics/activation-rate-baseline.json`, measured 2026-12-19):

| Window | Successes | Trials | Rate |
| --- | ---: | ---: | ---: |
| All external signups before 2026-12-19 | 3 | 13 | **23.08%** |
| Trailing 28d in that reading | 0 | 0 | *(no customer trials)* |

Sprint scoreboard snapshot (`docs/metrics/sprint-scoreboard-latest.json`, 2026-12-29): `activation.activated_7d` and `activation.activated_28d` are both **0** on the same SQL definitions—consistent with low recent external signup volume, not a different metric.

Reproduce: `node scripts/metrics/golden-path-ratchets.mjs measure --row activation`

## Reporting contract

- Registry header field `activationNumber` must match `canon/growth-activation.json` `id`.
- Experiments use `primaryActivationMetric: "activated_creators"`.
- Loop RSI, outreach auto-start gates, and variant promotion (later JOV-18453 slices) must not introduce secondary optimization targets.