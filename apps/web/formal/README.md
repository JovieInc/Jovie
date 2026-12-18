# Formal models

TLA-ts (`tla` on npm) model checks of protocols where ordering and outside
failures matter more than any one function. Each model is a small TypeScript
program: module-level `let` is state, exported void functions are actions,
exported boolean functions are invariants. The checker explores every
interleaving up to the bounds set in the model.

| Model | What it checks |
| --- | --- |
| `billing-webhook-ordering.tla.ts` | Stripe webhooks arrive late, out of order and twice; nobody with a live subscription ends up on Free, and reconciliation converges (JOV-17550). |
| `signup-provisioning.tla.ts` | The auth hook races the gate's lazy create while outside reads fail; every user gets exactly one row and no pre-existing row is taken over (debt: JOV-17551). |

The models mirror the code by hand. They cannot import app modules, so when
`update-status.ts`, the reconciliation jobs, `provision.ts` or `gate.ts` change
how they decide, update the matching model in the same PR. Unit tests pin the
code to the same cases.

## Running

`node scripts/formal/run-models.mjs` runs every case in `baseline.json`
(about a minute). It fails on a new violation, on debt that was fixed but
still listed, and on a probe case that no longer finds its bug. The
`formal-models` source guard runs it on PRs that touch this folder or
`scripts/formal/`.

To explore a model by hand: `npm exec --yes --package=tla@0.0.22 -- tla <file>`.
Raise `MAX_EVENTS` for deeper runs; larger bounds take minutes.
