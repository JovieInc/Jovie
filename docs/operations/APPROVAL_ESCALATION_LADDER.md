# Approval escalation ladder

One path for approval questions: `escalate(question, domain, context)` in
`scripts/lib/approval-escalation.mjs`.

## Order

1. Domain owner agent from `canon/domain-owners.json`.
2. Frontier model through Capy (off until a key exists). When
   `CAPY_API_KEY` is wired, answer-only GPT on Tim's ChatGPT seats
   (`openai:sol` from `ops/registry/capacity.json`). Opus is secondary only
   when the Capy catalog shows an included subscription seat. The hop does
   not write code, check out a repo, or use `chatgpt-codex-connector`.
3. Tim, only for unique context, physical presence, spend, or outreach.
   The hop files an Ovie ask. Taste never blocks shipping.

Foundations-first and taste questions use the same path. The domain owner
answers where a recorded answer exists. The frontier hop runs next. Only a
true taste call (`trueTaste`) reaches Tim, as unique context.

Until a `CAPY_API_KEY` exists in the environment, the Capy step stays off:
`escalate` skips the hop and the ladder continues after the domain owner.
When the key is present, one answer-only thread uses the API (not `@capy
review`, which is pull-request review only). A missing key at runtime
records `unreachable` for operators; that is not a founder action item.

## Logging

Every hop emits `jovie.approval-escalation-hop/v1`. The writer is
`scripts/lib/factory-event-store.mjs`. If CAMT-87 has not landed a factory
failure and event store, the hop returns seam
`camt-87-factory-failure-store`. This ladder does not create a second store.

## Twice answered

`canon/approval-escalation-ledger.json` counts answers per question. A
question answered twice must name a lint rule, guidance doc, or check.
`openEscalations` is shrink-only against
`scripts/approval-escalation-count-baseline.json`.

## Factory check

`node scripts/approval-escalation-check.mjs` runs in `pnpm ci:control:test`.
It fails when an agent pings Tim in the PR body or in added lines without an
`Escalation-ladder:` receipt.

## Receipt

```
Escalation-ladder: <domain> <hop>
```
