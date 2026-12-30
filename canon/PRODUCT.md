# Jovie Product Canon

Status: Canon
Inherits: [`OPERATING_SYSTEM.md`](./OPERATING_SYSTEM.md)
Last updated: 2026-11-09

Product exists to increase customer value delivered per week.

Features, polish, experiments, and roadmap items are valid only insofar as they remove the current company bottleneck.

---

## Current product priority

See the [JOV-9709 offer record](https://linear.app/jovie/issue/JOV-9709/single-source-offer-record-pricing-and-plan-display-as-audited-data).

## Artist-profile homepage

See the [homepage recipe](../docs/marketing/RECIPE_CATALOG.md#recipe-homepage)
for the artist-profile homepage brief. The [YouTube artist MVP brief](../docs/marketing/YOUTUBE_ARTIST_MVP.md)
covers the YouTube solution page.

## Product Goal

Increase the rate at which customers reach and repeatedly receive value from Jovie.

Primary product question:

> What is the smallest product change that removes the current customer-value bottleneck?

---

## Product Bottleneck Ladder

For product work, classify the bottleneck before proposing a solution:

1. Customer cannot reach production.
2. Customer cannot create an account.
3. Customer does not reach first value.
4. Customer does not start a paid plan.
5. Customer does not complete payment.
6. Customer does not return/retain.
7. Customer does not invite or attract the next customer.

Unknown means measure. Do not guess.

---

## Required Product Proposal Shape

Every product proposal must answer:

- Current bottleneck:
- Customer evidence:
- Metric to improve:
- Expected improvement:
- Smallest reversible change:
- Verification receipt:
- Rollback:

If these fields cannot be answered, the next product task is evidence gathering.

---

## Prioritization Rules

1. Customer behavior outranks internal opinion.
2. Paid behavior outranks free behavior.
3. Retention behavior outranks stated intent.
4. Activation blockers outrank polish unless polish is the activation blocker.
5. A shipped, measured experiment beats a perfect roadmap.

---

## APIs and MCPs are a core product line

**EVENT:** Tim White's September 3, 2026 lock ([JOV-5891](https://linear.app/jovie/issue/JOV-5891))
makes APIs/MCPs a core Jovie product line serving the same artist outcome.
Use official APIs only. The homepage stays person-first with “Find me”.

Continue the existing agent-native, MCP action, API/CLI, connector-directory,
and Tim-channel dogfood workstream. The API and CLI share the MCP contract;
there is no second SKU. Sume is the GTM analog (MCP from Pro), not the ICP
analog; do not copy its phone farm. No spend or outbound is authorized by this
lock.

The [strategy thesis](strategy/theses/2026-09-03-apis-mcps-core-not-first.md)
records the existing issue owners and falsifiable proof: one Tim-channel
YouTube optimization via Jovie MCP/CLI, without the GUI, with a dogfood PASS
receipt under [JOV-5883](https://linear.app/jovie/issue/JOV-5883). Source or
unit-test success alone does not establish that product outcome.

---

## Continuous Optimization

Jovie is a continuously optimizing system, not a static link, page, or asset generator. Every shipped user-facing page, link, asset, campaign, recommendation, or content variant carries an internal optimization contract, or the work is an explicit non-product or non-optimizable exception.

Use the existing analytics, model-experiment, audience-event, YouTube-experiment, and release-to-revenue surfaces. Do not create a parallel analytics stack.

### Learning hierarchy

Narrower reliable evidence overrides broader evidence. Broader evidence is a prior only.

1. Platform
2. Medium or channel
3. Country or locale
4. Genre or cohort
5. Artist plus career era or lifecycle
6. Content variant
7. Consented audience segment
8. Fan

Never transfer immutable artist facts or incompatible cohort traits. ZZ Top may inherit a rock-level presentation prior; it must not inherit Kings of Leon's career-era facts or audience assumptions.

### Objective hierarchy

1. Artist business outcome
2. Durable fan value
3. Engagement as an intermediate signal only

Guardrails: complaint, trust, and brand. Personalize at fan level only from first-party, consented behavior. Sensitive demographic inference and cross-platform identity stitching require a separate explicit decision.

### Optimization contract

Required fields: stable variant identity, exposure, outcome, attribution, eligible context dimensions, hypothesis and primary metric, guardrails, privacy and consent, optimizer owner and cadence, decision writeback, and rollback or control.

Automatically promote only bounded, reversible variants after evidence thresholds. Identity or brand permanence, legal or privacy changes, external publication, and material spend remain gated.

Machine enforcement: [`JOV-INV-012`](./invariants.jsonl).

---

## Opinions: outcomes over knobs

See [what we will do](./TRUTH.md#what-we-will-do) for the canonical decision rule.

Founder intent (Tim White, 2026-09-26): get the ask, deliver the outcome.

These rules are enforceable. A proposal, issue, or PR that breaks one is rejected or reclassified, not debated.

1. **Deliver the outcome; abstract the process.** The user states what they want; Jovie does it. Intermediate steps, pipelines, and internal state are not product surface.
2. **No fiddle surfaces.** Do not ship tooling or UI whose main use is tuning, inspecting, or re-running Jovie's work. It spends the user's attention and our tokens without moving an outcome.
3. **Users do not pick the AI model.** Model, provider, temperature, and prompt choice are Jovie's job. This kind of configurability ships only as a deep feature after paying Pro-level customers ask for it.
4. **Opinionated defaults over settings.** Pick the right default and ship it. A setting is allowed only when the platform requires it (OS permissions, legal consent, unsubscribe) or when users genuinely differ and no default can be right for most of them.
5. **One control, not a matrix.** When a control is unavoidable, ship the single system-standard one (on/off, revoke, delete), never a per-item grid.
6. **No dead ends.** Every rendered control works in the user's current runtime (JOV-INV-046). A control that cannot work here is not rendered: no "not available", "coming soon" or "use X instead" copy, no disabled control without an actionable reason, no no-op button, no link to an unbuilt route. Permission and entitlement prompts that lead to a working path, and transient errors with retry, are fine.

### Capability classification

Any agent proposing, filing, or building a capability classifies it first:

| Class | Test | Action |
|---|---|---|
| **table-stakes** | Any user of this surface type expects it; its absence reads as broken or untrustworthy. | Ship. File as `capability-gap`. |
| **outcome-deepening** | Makes the core outcome better, faster, or more automatic without asking the user to do more. | Ship. File as `capability-gap`. |
| **configurability/tooling** | Knobs, pickers, dashboards, or controls for tuning how Jovie works. | **Hold.** No issue. Record the ask in customer asks / waitlist wants; revisit at 3 distinct paying Pro asks. |
| **taste** | Identity, brand, voice, default direction, or anything where the right answer is judgment, not evidence. | Founder decision card. |

Examples:

- Password reset or account recovery: table-stakes. Jovie is passwordless, so recovery means email OTP plus self-serve change email.
- Touch ID on the Mac app, Face ID on iOS: table-stakes for native apps holding a business session.
- In-app account deletion on iOS: table-stakes (App Store requirement).
- Auto-importing a Linktree during onboarding: outcome-deepening.
- An AI model picker: configurability. Held.
- Custom analytics dashboards, per-event notification matrices, custom CSS: configurability. Held.
- Whether biometric lock defaults on or off: taste; the Ovie decision below settles its current default.

The per-surface table-stakes checklist lives in [`docs/product/CAPABILITY_BASELINE.md`](../docs/product/CAPABILITY_BASELINE.md). "Competitor parity without customer evidence" (Anti-Goals) still applies to everything except table-stakes: table-stakes is the one place peer evidence is sufficient.

### Ovie privacy lock (founder decision, 2026-09-29)

**EVENT:** The additional passkey privacy lock is Ovie-only and opt-in. Ordinary
Jovie use must not be blocked by it, including a legacy workspace-lock cookie.
A successful unlock remains effective until an explicit re-lock or 24 hours
after verification. Navigation, reloads, and app relaunch must not restart the
prompt or extend that deadline. Once unlocked, the protection gets out of the way.

When enabled and locked, protect private data and agent actions at the server
boundary as well as the composed screen. Search, cached suggestions, inspectors,
and other app-owned overlays cannot reveal protected content or replace the lock.
Client cookies and hidden content alone are not proof of authorization. Sign-in,
ownership, roles, and privileged-action permissions remain mandatory; privacy
unlock never grants a role or expands an agent's authority.

Keep one clear enable/disable control and one explicit lock action within Ovie.
Store the opt-in independently from the expiring unlock receipt; expiration must
lock an enabled workspace, not silently disable its protection. Failed verification
or a persistence failure must not report a successful unlock.

This supersedes JOV-6829's earlier extension of workspace locking to regular
creator users. JOV-7205 owns implementation and regression evidence; JOV-6506
owns the native sweep and exact delivered-runtime retest. These are requirements,
not a claim that the current distributed app satisfies them.

### Jovie and Ovie mirror one shell (founder decision, 2026-10-20)

**EVENT:** Tim White, 2026-10-20: "jovie and ovie same app shell, same nav,
same sidebar, same presence system, same chat composer and ui. when we improve
we improve both. just different content/user. but jovie is to run closed loop
creator career, ovie is to run closed loop company, you can launch creative
releases on jovie and company release on ovie. they should be mirrors, where
possible in terms of DS and IA."

- One shared shell owns layout, navigation, sidebar, presence, composer, the
  living canvas, and the card renderer. It is parameterized by persona and
  content source. There is no Ovie-only shell; an improvement to a shared owner
  lands in both apps.
- The IA mirrors: Home shows what matters, then what is blocked on the user,
  what is in flight, what is done today, and releases. Jovie fills it with the
  creator's career loop and creative releases; Ovie fills it with the company
  loop and company releases (ship and deploy).
- Ovie's Home is a living canvas: one composer, with generated UI that updates
  Home sections in place, a restorable history, and layout-stable card swaps.
  One-click answers execute immediately with a five-second undo. Ovie Home is
  dashboard-dense on a MacBook Pro.

### One Ovie: one deploy, many clients

**EVENT:** Tim White, 2026-10-28: "The native Ovie Mac app shouldn't exist. That
was a failure of agents creating multiple versions of Ovie. Just as Jovie runs
my closed-loop creator career, Ovie should run my closed-loop company, with
Jovie also run from Ovie, with as much parity as possible."

**AMENDED** Tim White, 2026-12-10: one Ovie *deploy*, many Ovie *clients*. The
2026-10-28 EVENT ruled out several competing Ovies; it did not rule out a
native client of the one Ovie. Each app that touches Ovie declares its role
(`deploy`, `door` or `client`) in `canon/product-surfaces.json`.

- Exactly one Ovie deploy exists: the web Ovie in the Jovie monorepo at
  `/app/ov`, on the shared Jovie/Ovie shell. Packaged doors (Electron) and the
  office wall (a Chrome kiosk window) only load that URL.
- [JOV-16905](https://linear.app/jovie/issue/JOV-16905) authorizes separate
  private Mac and iOS launch entries for the existing Ovie deploy. Installed
  entries load the same hosted shell and use its server authorization. A signed
  envelope requires its own product identity and release review. Public Ovie
  distribution and client-side execution bridges are out of scope.
- A client with its own native surface is permitted when it (i) declares the
  `client` Ovie role in `canon/product-surfaces.json`, (ii) loads the Ovie
  deploy at `/app/ov` rather than a second backend, and (iii) uses that deploy's
  server authorization. Permitted is not required: a client earns nothing by
  existing, and native parity with Jovie is the bar.
- A second deploy, a second worker queue and a second repo remain prohibited.
  The `JovieInc/ovie` repository is archived and removed from the Symphony and
  gem registries. Unique capabilities move into the one Ovie deploy via issues,
  never a second implementation.
- Guard: `canon/product-surfaces.json` and `pnpm run surfaces:check` (see
  `canon/ENGINEERING.md`, "One surface per product"). The guard reads behaviour,
  not paths: any app that renders or routes Ovie must declare an `ovie` role,
  wherever it lives.

### Dogfood Jovie with the founder's own careers (founder decision, 2026-10-28)

**EVENT:** Tim White, 2026-10-28: Ovie is the closed-loop company OS and Jovie is
the closed-loop creator OS. Tim runs his own music, YouTube, acting/modeling and
fitness channels from Jovie, so running the company also means dogfooding the
real product.

- Tim's creator accounts are permanent Jovie dogfood. Product gaps they hit
  become product issues; there are no private workarounds.
- Onboarding, chat and Home empty states in both apps use the same shared shell
  and realtime generated UI, picking the best layout for the moment. The visual
  reference is the new Shopify admin: full-bleed and editorial.

### Jovie runs the artist's growth loop (founder decision, 2026-10-28)

**EVENT:** Tim White, 2026-10-28: Jovie drives the same goals for each artist
that Summer drives for the company. It finds the artist's highest-ROI moves,
executes the ones the artist approves, and takes as much work off the artist as
possible.

- Abstract the work, not the decision. The artist approves outcomes; Jovie does
  the steps. Where no native integration exists, Jovie may use concierge work
  (a human behind the curtain) or a user-controlled cloud browser session (e.g.
  Cloudflare Browser Rendering) that the artist logs into themselves.
- Jovie never stores third-party passwords. Browser sessions are scoped to the
  artist, revocable, and recorded. Unsupported-site automation follows each
  site's terms.
- Every executed move carries the optimization contract above: a metric, a
  read-out date, and keep/iterate/kill.

### Ovie is one Home (founder decision, 2026-10-21)

**EVENT:** Tim White, 2026-10-21: "Move the shipping dashboard into Ovie, and
consolidate Ovie into ONE minimal set of screens with all the data he needs and
NO scrolling. Full screen must look right on a Retina MacBook Pro and a 27\"
ultrawide."

- Ovie's navigation is Home plus one collapsed Tools group. Home carries the
  shipping pulse, asks for the founder, in-flight work by stage, done today and
  stage timings; lists show "+N more" instead of scrolling.
- Needs You folds into Home's asks. Every other operator screen stays reachable
  from Tools, the command palette, or a "+N more" drilldown.

Canon boundaries still hold: Ovie is presentation, not an agent; Summer and
Jovie remain the two agents. JOV-5959 owns the Ovie Home implementation.

### Public signup closes behind the waitlist (founder decision, 2026-11-02)

Tim White approved the plan on 2026-11-02: close public signup and admit
people by invite from a role-qualifying waitlist.

- **Ship now:** the `PUBLIC_SIGNUP_CLOSED` code flag
  (`apps/web/lib/flags/code-flags.ts`, closed by default). With the flag on,
  `/signup` and anonymous `/start` go to the `/waitlist` role form (role and
  email, Turnstile-gated, no account). Sign-in and waitlist invite links still
  create accounts and enter the golden path. A missing env override keeps signup closed;
  `FEATURE_PUBLIC_SIGNUP_CLOSED=false` is the explicit reopen override.
- **Re-evaluate when:** the golden path is certified and the first paying
  artists are live. Admin People → Waitlist shows submissions by role and
  invite conversion (sent, opened, account created, golden path entered).
- **Then:** reopen signup with `FEATURE_PUBLIC_SIGNUP_CLOSED=false`, and delete the flag
  once the reopened funnel is stable.

### Public signup reopens (founder decision, 2026-11-09 11:01 PM PT)

Tim White directed on 2026-11-09 11:01 PM PT: open public signup immediately,
with a one-switch kill path. This supersedes the 2026-11-02 closure above;
that section's history is kept.

- **Ship now:** `PUBLIC_SIGNUP_CLOSED` defaults to `false`
  (`apps/web/lib/flags/code-flags.ts`). `/signup` and anonymous `/start`
  render the sign-up surfaces directly; the homepage waitlist role form keeps
  saving entries via `/api/waitlist/join` in both modes.
- **Kill switch:** set `FEATURE_PUBLIC_SIGNUP_CLOSED=true` in Vercel
  production env and redeploy (or revert the reopen PR). `/signup` and
  anonymous `/start` then send visitors back to the `/waitlist` role form.
- **Then:** once the reopened funnel is stable, delete the flag.

### Homepage headline (founder decision, 2026-11-29)

Tim White picked "Control how the world sees you." on the homepage hero pick
page on 2026-11-29 01:10 UTC, after asking that the homepage stay ICP agnostic
and be run through the YC agent. The hero locks it in
`apps/web/components/homepage/HomepageEditorialHero.tsx`.

Superseded 2026-12-05: Tim White chose "Make your work easy to find." over
"Control how the world sees you." The H1 is now "Make your work easy to find."

---

## Anti-Goals

Do not optimize for:

- Features shipped.
- Agent output volume.
- Internal excitement.
- Competitor parity without customer evidence.
- Technical elegance without user throughput impact.

---

## Relationship to Other Canon

- Engineering implements the smallest correct product constraint removal.
- Design makes value legible and reduces friction.
- Marketing creates qualified demand for the current product bottleneck stage.
- Voice makes the customer promise clear and truthful.

---

## Changelog

| Date | Change | Source |
|---|---|---|
| 2026-12-05 | Homepage H1 "Make your work easy to find." supersedes "Control how the world sees you." (2026-11-29) | Tim White (chat) |
| 2026-11-29 | Homepage headline "Control how the world sees you." (superseded 2026-12-05) | Tim White (chat) |
| 2026-11-09 | Public signup reopens; FEATURE_PUBLIC_SIGNUP_CLOSED=true is the kill switch. | Tim White |
| 2026-10-21 | Ovie is one no-scroll Home plus a collapsed Tools group. | Tim White |
| 2026-10-20 | Jovie and Ovie mirror one shell and IA; Ovie Home is a living canvas. | Tim White |
| 2026-10-15 | Recorded September 3 lock: YouTube artist loop first; APIs/MCPs are a core line on the same contract and workstream. | Tim White / JOV-5891 |
| 2026-10-28 | "Opinions" rule 6: no dead ends (JOV-INV-046). | Tim White |
| 2026-09-26 | "Opinions: outcomes over knobs" rules and capability classification (table-stakes / outcome-deepening / configurability held / taste). | Tim White |
| 2026-08-28 | Continuous-optimization doctrine, learning hierarchy, safe transfer, and objective hierarchy. | Tim White / JOV-4045 |
| 2026-07-17 | Created as domain canon under `/canon`. | Tim White |

## Item addresses

JOV-16992 establishes one address per item. Private and Public are settings.
Changing access leaves the address intact. A rename keeps the old address
working. Public access still requires the page's full publication check.
The web resolver lives in `apps/web/lib/library/item-link.ts`.

| Item | Address |
| --- | --- |
| Artist | `/{artist}` |
| Release | `/{artist}/{release}` |
| Track | `/{artist}/{release}/{track}`, with its release's access |
| Merch | `/{artist}/merch/{id}` |
| Set of files | `/drop/{token}`, with its own expiry |
| Recording without an artist page | `/l/{code}` until claim |
| Work media without a page | No Jovie address. Label any external destination. |

Artist Copy adds `?key=` while a release is closed. Reset Access invalidates
the previous key immediately. Campaigns use UTM parameters. Campaign links,
visitor shares, QR codes and streaming destinations never carry a key.
Existing aliases continue to resolve subject to revocation, including printed
`/s/` codes. Outbound hops are never item addresses. Attribute visits and taps
to the item without counting bots, previews or tests as fans. When matching
recordings across releases, use the recording code and prefer the claimed page.
