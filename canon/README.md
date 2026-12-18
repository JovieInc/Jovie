# Jovie Canon

This directory is the root of Jovie's decision-making hierarchy.

Read in this order:

0. [`TRUTH.md`](./TRUTH.md) — everything true about Jovie in one place: what we are, will and
   won't do, how we look and operate, where we go in seven years and now. Generated from
   `truth.jsonl`; each line rests on Tim's dated words and links the doc that holds its detail.
1. [`OPERATING_SYSTEM.md`](./OPERATING_SYSTEM.md) — company constitution; highest authority.
2. [`FLEET.md`](./FLEET.md) — closed-loop agent org, admission, founder day, default-alive scoreboard.
3. [`PRODUCT.md`](./PRODUCT.md) — customer value and product bottlenecks.
4. [`ENGINEERING.md`](./ENGINEERING.md) — engineering priorities and technology posture.
5. [`DESIGN.md`](./DESIGN.md) — UX, trust, clarity, and design bottlenecks.
6. [`MARKETING.md`](./MARKETING.md) — qualified demand and funnel bottlenecks.
7. [`POSITIONING.md`](./POSITIONING.md) — founder-locked customer positioning and
   message roles; read for product, marketing, partnership, and brand work.
8. [`VOICE.md`](./VOICE.md) — messaging, tone, and agent communication.
9. [`OWNERSHIP.md`](./OWNERSHIP.md) — owner registry, agent identity registry,
   and the CI check that fails on anything unowned.
10. [`RELEASE_CHANNELS.md`](./RELEASE_CHANNELS.md) — canonical release-channel
   vocabulary (Stable / Beta / Nightly), platform mappings, and Settings IA;
   machine-readable contract in `packages/release-channel-contracts`.
11. [`CAPACITY.md`](./CAPACITY.md) — generated agent capacity: plan, price, remaining
   quota or credits, policy and delegation cost per provider. Source of truth is
   `ops/registry/capacity.json`; every agent reads it before routing or delegating.
12. [`COMPLIANCE.md`](./COMPLIANCE.md) — legal and compliance register: requirement, evidence,
   gap, fix and owner per item; Summer gates launches against it. Not legal advice.

13. [`SOURCES_OF_TRUTH.md`](./SOURCES_OF_TRUTH.md) — every fact domain, its one owner and
   its derived surfaces; generated from `sources-of-truth.json`. Find the owner before
   adding a fact; derive, never copy.

14. [`MERGE_QUEUE_STEWARD.md`](./MERGE_QUEUE_STEWARD.md) — merge-queue steward playbook: targets, proven-culprit
   triage, flake handling and failure-class guards. Mechanics stay in `.github/MERGE_QUEUE.md`.

15. [`RELEASE_LOOP.md`](./RELEASE_LOOP.md) — always be shipping, releasing and distributing: locked
   roadmap, smallest slice, release and certify gates, ratchet, distribution. Contract in
   `release-loop.json`; eval runner `packages/jovie-cli/scripts/release-gate.mjs`.

16. [`ENTITLEMENTS.md`](./ENTITLEMENTS.md) — who gets each feature, free and paid limits, where and how it is
   gated: the decision tree every feature runs, one verdict (`lib/entitlements/verdict.ts`) and per-surface paywall rules.

17. [`BUSINESS_MODELS.md`](./BUSINESS_MODELS.md) — how we judge a business model, ICP, offer or capability: structure vs
   operator choices, the seven-step decision tree and the default-alive projection method (`scripts/competitor-registry/projection.mjs`).

Operational files (`CLAUDE.md`, `.claude/rules/*`, `docs/*`, skills, scripts, workflows) implement this canon. If they conflict, update the lower-level file or escalate to Tim.
