# Growth-loop auto-start gates

**Issue:** JOV-18453
**Activation number:** [`ACTIVATION_NUMBER.md`](ACTIVATION_NUMBER.md) (`activated_creators`)

## Loop version

`scripts/lib/growth-loop-contract.mjs` hashes the registry `contract` fields:

channel, `audienceSource`, `offer.id`, `frontDoor.route`, `copyTemplateId`,
`copyTemplateSlot`, `contract.unitEconomics`, and (when set) `referralCommission`.
`positioning-hero` also folds in `canon/positioning-variants.json`.

Any change recomputes `loopVersionSha256` and invalidates prior gate records and Tim approvals tied to the old hash.

## Unit economics (design-time)

Every loop `contract` requires `unitEconomics`:

- `costPerActivatedCreatorUsd` — number ≥ 0 or `"TODO"`
- `rewardOrOfferCostUsd` — number ≥ 0 or `"TODO"`
- `paybackAssumptions` — prose (may include TODOs inside the text)
- `fraudOrAbuseCapLogic` — ties to the registry guardrail / abuse cap
- `planPriceUsd` — number ≥ 0 or `"TODO"`

The matching brief must include a `## Unit economics` section with the same five labels.
`validateGrowthSpine` fails when either side is missing.

**Implementation gate:** `evaluateLoopImplementationReadiness` returns `mayImplement: false`
until both `yc_validation` and `neon_review` record **pass** for the current
`loopVersionSha256` with `unitEconomicsReviewed: true` (YC and Neon must review
the economics block, not just the channel).

## Recorded verdicts

Append rows to `canon/growth-loop-gate-records.jsonl` (schema header only in git; no fabricated rows).

| Gate | Who | Record fields |
| --- | --- | --- |
| `yc_validation` | Tim's YC agent | `verdict` (pass/fail), `at`, `source`, `rationale`, `unitEconomicsReviewed: true` on pass |
| `neon_review` | Gemini Neon | `verdict`, `at`, `reviewerModel` (must match header `neonReviewerModel` in `growth-loop-gate-records.jsonl`), `findings`, `reviewOnly: true`, `unitEconomicsReviewed: true` on pass |

Missing row or `fail` means **red**. Neon is review-only; it never implements or changes code.

Other `contract.gates` ids (golden path, consent, simulated-yes, acquisition eligibility, etc.) are enforced by their existing owners; `evaluateAutoStartGates` treats them as red until those producers report green.

Outreach **auto-start stays off** unless `evaluateAutoStartGates(..., { outreachEnabled: true })` and every gate is green.