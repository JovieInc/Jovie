# Formal models

TLA-ts (`tla` on npm) model checks of protocols where ordering and outside
failures matter more than any one function. Each model is a small TypeScript
program: module-level `let` is state, exported void functions are actions,
exported boolean functions are invariants. The checker explores every
interleaving up to the bounds set in the model.

| Model | What it checks |
| --- | --- |
| `models/billing-webhook-ordering.tla.ts` | Stripe webhooks arrive late, out of order and twice; nobody with a live subscription ends up on Free, and reconciliation converges (JOV-17550). |
| `models/billing-lifecycle.tla.ts` | Refund and dispute retries always cancel; account deletion stops billing and is never re-granted Pro; racing checkouts leave one live subscription; cancel stops all billing; an upgrade drops a pending downgrade. |
| `models/signup-provisioning.tla.ts` | The auth hook races the gate's lazy create while outside reads fail; every user gets exactly one row, and only a verified email adopts an unlinked row (JOV-17551). |
| `models/profile-claim.tla.ts` | One profile per Spotify artist (debt: JOV-17616), claim flows give a user one claimed profile, owner rows agree, onboarding never demotes active or banned users. |
| `models/entitlement-cache.tla.ts` | A cached billing snapshot is never served after a newer billing write (generation fencing). |
| `models/merch-order.tla.ts` | A refunded merch order is never sent to Printful, a refund is never lost to event order, stuck jobs are reclaimed and fenced. |
| `models/refund-ordering.tla.ts` | Tips and referral commissions stay refunded whichever event lands first; churned referrals stay churned. |
| `models/fan-notification-send.tla.ts` | Each fan gets at most one release message, stale senders can't overwrite status, quota caps hold under concurrency. |
| `models/job-lease.tla.ts` | Only the current lease holder finishes an ingestion job or workflow run. |
| `models/approval-inbox.tla.ts` | No ghost cards after Summer decides; nobody closes an item under another session's live lease (debt: JOV-17617). |
| `models/pr-admission.tla.ts` | One open PR per Linear or claim key, no admission fails open, one fixer per PR head within the repair budget (debt: JOV-17620). |
| `models/fleet-lease.tla.ts` | At most one live external agent per issue; a lapsed holder can't heartbeat, release or overwrite (debt: JOV-17619). |
| `models/queue-jump-budget.tla.ts` | At most two capped merge-queue jumps per rolling hour; security jumps always go (debt: JOV-17621). |
| `models/circuit-breaker.tla.ts` | One repair per tripped flow, a merged and deployed repair resumes it, no failure is dropped (debt: JOV-17618, not wired). |

Each model lists the app code it mirrors under `"models"` in
`models/baseline.json`. The `formal-models` guard wakes when a model or any of
those sources changes, and `--changed` runs only the touched models.

The models mirror the code by hand. They cannot import app modules, so when a
mirrored source changes how it decides, update the matching model in the same
PR; the guard runs that model on the PR. Unit tests pin the
code to the same cases.

## Running

`node scripts/formal/run-models.mjs` runs every case in `models/baseline.json`
(a few minutes; cases run in parallel, `FORMAL_JOBS` sets how many). It fails on a new violation, on debt that was fixed but
still listed, and on a probe case that no longer finds its bug. The
`formal-models` source guard runs it with `--changed` on PRs that touch a model or its mirrored sources.

To explore a model by hand: `npm exec --yes --package=tla@0.0.22 -- tla <file>`.
Raise `MAX_EVENTS` for deeper runs; larger bounds take minutes.
