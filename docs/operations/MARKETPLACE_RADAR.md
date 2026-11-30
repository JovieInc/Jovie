# Marketplace Radar

Marketplace Radar is the distribution projection of [canonical capability-event
intake](../architecture/CAPABILITY_DISTRIBUTION_OS.md). The existing evidence
owner processes a new or materially changed source item and records its
provenance. Catch-up requires a receipt or equivalent evidence of the missed
event. Weekly synthesis reads existing receipts.

## Source coverage

| Surface | First-party evidence to review on change |
| --- | --- |
| OpenAI | [Apps](https://developers.openai.com/apps-sdk/), plugins, skills, MCP, distribution and commerce policy |
| Anthropic | [Claude plugins](https://code.claude.com/docs/en/plugins), connector and distribution releases |
| Vercel | [Skills](https://skills.sh/) and [Marketplace](https://vercel.com/marketplace) listing and review guidance |
| Google | [Agent ecosystem](https://developers.googleblog.com/en/), agent and app distribution releases |
| Stripe | [Agentic commerce documentation](https://docs.stripe.com/agentic-commerce) and rail eligibility changes |
| MCP | [Protocol versions](https://modelcontextprotocol.io/specification) and official implementation releases |
| Exa | [Exa announcements](https://exa.ai/blog) and Connect partner rules, provider economics, and music or data vertical launches |
| Marketplace entrants | [Firecrawl releases](https://www.firecrawl.dev/changelog) and first-party launch examples with a reproducible distribution tactic |
| Agent hosts and protocols | [Meta Muse](META_MUSE_RECONCILIATION.md) partner access and connector terms, and [PAP](../architecture/PAP_PROTOCOL_PROFILE.md) specifications, reference clients, security and material revisions |

## Reconcile an event

Normalize the observation through Idea Radar and pass the canonical evidence to
`marketplaceEventFromEvidence`. Use a stable provider change ID across sources,
the publication and observation dates, and an immutable source revision or digest.
Record the change class and reviewed policy, protocol, distribution, monetization,
ranking, review or UX requirements. An empty requirement delta can still retain
an observation. Capture any reproducible tactic and the evidence for changes to
enterprise and consumer economics. Record unavailable reach, pricing, review or
readiness as unknown in the channel assessment.

Call `planMarketplaceReconciliation` from [Marketplace Radar](../../scripts/capability-benchmark/marketplace-radar.mjs) in the capability-event turn with the
current profile and its capability bindings from their existing owners. Persist
the returned receipt with the event in the existing evidence lifecycle. The
profile owner applies the proposed revision against
`priorProfileRevisionDigest` and recomputes from the current profile if it moved.
The certification owner uses `certificationActions` to identify stale
dimensions and the exact new profile digest. A binding with unclassified impact
blocks publication pending classification. Carry forward still-valid evidence by
immutable reference under the existing certification contract.

Most receipts stay in the evidence lifecycle. For a bounded reversible
experiment, include the smallest test and executable next action for the
existing Linear owner. For a material strategy or economics change, include the
evidence-backed decision question for the Ovie owner. These are handoffs for
the existing owners. A single announcement supplies no authority to change ICP,
publish, or run an external experiment.

Run `summarizeMarketplaceWeek` on stored receipts for the weekly synthesis.
It returns up to five recent material findings and their source, recertification
handoffs, and experiment or decision proposals. The current channel profiles
remain the rolling record of reach, friction, review requirements, monetization,
observed examples, and readiness.

## Worked example

Sierra announced PAP on October 6, 2026, then [published the official draft
0.1 on October 9](https://sierra.ai/blog/poppy). The October 15 review captured the
[immutable specification source](https://github.com/personal-agent-protocol/personal-agent-protocol/blob/f766ef8bdc249c66b2a42671ea9e7d53c3555665/content/spec.mdx).
The executable replay in the reconciliation suite takes that evidence from an
announcement-only baseline to a draft discovery and session requirement. It
returns a protocol recertification handoff for the PAP binding of
`workspace.create_draft` and preserves the policy evidence and MCP binding.
The experiment compares the draft requirements against the existing
[JOV-7962 canary](https://linear.app/jovie/issue/JOV-7962). JOV-7960 owns the
assessment and JOV-7961 retains its client and security prerequisites. The replay
demonstrates the handoff locally. PAP interoperability and acquisition value
remain unverified.

**Ship now** with the evidence-to-handoff projection. **Re-evaluate when** a
verified reference client or material specification revision reaches intake.
**Then** update the affected PAP requirements and evaluate the conditional
canary against fresh evidence.
