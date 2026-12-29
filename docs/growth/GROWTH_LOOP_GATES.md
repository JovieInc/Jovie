# Growth-loop auto-start gates

**Issue:** JOV-18453  
**Activation number:** [`ACTIVATION_NUMBER.md`](ACTIVATION_NUMBER.md) (`activated_creators`)

## Loop version

`scripts/lib/growth-loop-contract.mjs` hashes the registry `contract` fields:

channel, `audienceSource`, `offer.id`, `frontDoor.route`, `copyTemplateId`.

Any change recomputes `loopVersionSha256` and invalidates prior gate records and Tim approvals tied to the old hash.

## Recorded verdicts

Append rows to `canon/growth-loop-gate-records.jsonl` (schema header only in git; no fabricated rows).

| Gate | Who | Record fields |
| --- | --- | --- |
| `yc_validation` | Tim's YC agent | `verdict` (pass/fail), `at`, `source`, `rationale` |
| `neon_review` | Gemini Neon | `verdict`, `at`, `reviewerModel` (must match header `neonReviewerModel` in `growth-loop-gate-records.jsonl`), `findings`, `reviewOnly: true` |

Missing row or `fail` means **red**. Neon is review-only; it never implements or changes code.

Other `contract.gates` ids (golden path, consent, simulated-yes, acquisition eligibility, etc.) are enforced by their existing owners; `evaluateAutoStartGates` treats them as red until those producers report green.

Outreach **auto-start stays off** unless `evaluateAutoStartGates(..., { outreachEnabled: true })` and every gate is green.