<!--
spec-version: 1.4.0
doc-freshness: docs/marketing/AGENT_GUIDE.md
-->
# Marketing Agent Guide

> **You are an autonomous agent about to generate a Jovie marketing page.**
> Read `DESIGN.md` first; it is the higher design authority. This is the sole
> marketing-domain entrypoint, paired with `apps/web/data/marketing/` (the
> typed registry). Other marketing docs
> (`ARCHITECTURE.md`, `SECTION_CATALOG.md`, `RECIPE_CATALOG.md`,
> `COMPOSITION_RULES.md`) are optional commentary. Copy generation follows the
> typed contract below.

spec-version: 1.4.0 · registry: `apps/web/data/marketing/index.ts`.

## Founder direction

Before filing multi-route or cross-section marketing issues in Linear, read
[Issue filing: shippable slices and blockedBy](../agents/issue-filing-slices.md)
(one route+section per issue; real `blockedBy` relations, not prose sequencing).

Before marketing design or copy work, read [Design invariants](./DESIGN_INVARIANTS.md).
It owns the scoped 2026-09-13 founder decisions, approval distinctions, and
review requirements; it does not create a second executable invariant registry.

For company About, artist About and search-oriented content, apply
[About pages and search evidence](./COMPOSITION_RULES.md#about-pages-and-search-evidence).
It classifies verified requirements, editorial recipes and measurement hypotheses.
Reuse the existing claim/copy/SEO contracts; practitioner advice is not a new
ranking law or permission to fabricate proof.

## Homepage scope

EVENT 2026-10-20 (Tim): `/` sells Jovie's artist profile and its offer. This
supersedes the identity homepage and the JOV-5885 [YouTube artist MVP](YOUTUBE_ARTIST_MVP.md)
draft for `/`. The [homepage recipe](RECIPE_CATALOG.md#recipe-homepage) owns the
composition; metadata and structured data stay on the general company identity.
The offer shows only what `lib/billing/offer-truth.ts` publishes: today the free
profile. The $12 artist-profile pilot is approved but unpublished (JOV-8368), so
it stays off public pages until offer truth carries it.

## Publishing copy without a deploy

The homepage renders the published `marketing-page/home` content record
(`apps/web/lib/content-records/marketing-page.ts`): an ordered list of
registered DS sections, each with its variant and copy slots. Authorized copy
and section-order changes within that schema use the publication path. Locked
lines (the headline), prices, plan facts and components have no slot and stay
in code.

Use the existing `/api/content-records/marketing-page/home` endpoint. History,
validation and drafting accept a fresh admin session or the existing
`CONTENT_PUBLISH_SECRET` bearer with `x-content-actor` naming the actual agent.
Keep credentials out of URLs, content payloads and receipts. POST bodies are
JSON objects; the protocol below names their fields rather than supplying
placeholder copy.

**Current commissioning blocker:** editable publication remains closed until
[JOV-9741](https://linear.app/jovie/issue/JOV-9741) supplies real same-version
renderer evidence. No editable kind registers `renderSmoke` today. Structural
`smoke` checks, a valid draft and a preview do not satisfy that gate. Preserve
the retained marketing owner; do not remove the check to publish.

| Step | Request and required evidence |
|---|---|
| Read history | GET returns the live pointer, newest 50 versions and audit events. Retain the current live version and intended rollback target. |
| Validate | POST `action: validate` and `data` containing the prepared spec object. Require HTTP 200 with `ok: true`; HTTP 422 contains validation failures. |
| Draft | POST `action: draft`, the same `data`, and optional `note`. HTTP 201 returns immutable `version`, `review` and `previewUrl`. Save the response before continuing. An interrupted draft has no operation-id contract; reconcile history before creating another version. |
| Preview | Open the returned signed `previewUrl` unchanged. Match its rendered `jovie-content-review` meta value to `review.reviewDigest`. The identity binds version, payload digest, schema, renderer commit/build, expected live pointer and arm. A missing identity/link or changed renderer prevents review. Only `marketing-page/home` currently receives a signed preview URL. |
| Approve | From the configured founder's fresh, same-origin admin browser session, POST `action: approve`, `versionId`, a stable UUID `decisionId`, `reviewDigest` and `expectedLiveVersionId` from that exact review. No bearer or impersonation is accepted. Require HTTP 201 and retain its returned `id` as `approvalId`. |
| Publish | POST `action: publish`, the reviewed `versionId`, `expectedLiveVersionId` (UUID or JSON null), a stable UUID `operationId`, the exact `approvalId`, and optional `reason`. The server rechecks approval, schema, renderer evidence and the live pointer before the atomic pointer/audit write. |
| Verify delivery | Inspect the publication result, then fetch the intended public route and verify the approved content is actually served. Retain the version/build, response time and independent served-result evidence. An API response alone is not delivery proof. |
| Roll back | Review and approve the intended prior version against the now-current live pointer and renderer. POST `action: rollback`, explicit `toVersionId`, that current `expectedLiveVersionId`, a new stable UUID `operationId`, the new `approvalId`, and optional `reason`. Verify the restored public result too. |

Keep each approval/publication request's exact payload and actor for recovery.
Reuse its original ID and unchanged payload after a timeout or ambiguous result;
a changed request needs a new operation. HTTP 409 means conflict or stale proof:
read current state and obtain a new exact review instead of changing the old
request. Rollback cannot reuse a pre-publication approval whose live binding has
changed. If no existing path supplies a fresh review for the target, record the
JOV-9741 blocker rather than fabricating a digest or signature.

Publication HTTP 200 means cache invalidation completed and server readback
matched the target live version. HTTP 202 means that readback or invalidation
has not been established. HTTP 503 with `state: uncertain` retains the
`operationId` for reconciliation; it does not establish whether the write
committed. Even HTTP 200 returns `delivery: unverified`. Retry the same
publication request to reconcile its audit event/cache readback, and require
public served-result verification before calling the change complete.

Validation runs at draft and again at publish: section ids and variants must
be in `MARKETING_SECTIONS` and have a renderer; hero first, cta last; no
prices (offer truth only); `@jovie/copy` blocking rules; no audience language
on general pages (MKT-D16). Run the copy steps below before drafting. The schema
can describe weighted experiment arms, but publication rejects experiments
until a complete-arm approval receipt exists; appending `&arm=` changes the
review identity and cannot reuse the base preview signature.

Eligible content uses this versioned data path independently of a code PR.
Renderer, component, schema, build-affecting content and locked-fact changes
still use code qualification; sensitive content retains its permissions and
approvals. A mixed change does not inherit data-only eligibility.

### Site header and footer (`site-chrome/main`)

The header nav, Customers flyout and footer columns are one record,
`site-chrome/main` (`apps/web/lib/content-records/site-chrome.ts`), published
through the same API (`.../site-chrome/main`). Copy paths are stable ids:
`footer.<columnId>.<linkId>.label`, `nav.<linkId>.label`. Publish gates: schema,
sentence-case labels, `@jovie/copy` lint, no duplicate destinations, every
internal href navigable under feature availability and off the dead-end list
(`CHROME_BLOCKED_PATHS`: Jovie Card, demo, compare, alternatives, ISRC, UTM,
CLI, engineering, AI), only approved https social hosts, 3 to 4 columns with 8
to 16 links, and a resolution smoke test through the shell's resolver. Layout
and the legal row stay in code.

### Route ownership

The public company homepage and the pages under `app/(marketing)` select the
same canonical header through `PublicPageShell`. This includes Pricing, Product,
Support, Artist Profiles, and the Artists customer landing. The shared header
owns the published navigation, active links, desktop flyout, mobile menu, and
the approved claim intent into `/start`. The two route layouts own only their
body and footer presentation. Marketing routes use the full SEO footer.

Public artist and release URLs, auth and app shells, and standalone legal,
contact, and transactional experiences keep their own chrome. The separate
`/brand` route is the brand toolkit and retains its embedded brand display
through `PublicPageShell`.

#### Adding a page without bespoke route code

Every marketing route resolves through one assembler binding in
`apps/web/data/marketing/marketingAssembler.ts` (re-exported from the registry
barrel). Pick a path:

| Path | What you add | Route `page.tsx` |
|---|---|---|
| **Page spec** | Seed in `data/marketing/pageSpecSeeds.ts` (`PAGE_SPEC_ROUTE_MAP` + `PAGE_SPEC_SEED_DEFAULTS`). Optional publish via `page-spec/<slug>`. | Thin wrapper: `MarketingAssemblerPage` + `marketing-assembler:page-spec` marker. Example: `/compare`. |
| **Factory record** | `content/pages/<family>/<slug>.ts` via `definePage()`. | Family dynamic route (today: `solutions/[audience]`) + `marketing-assembler:factory`. |
| **Homepage DS spec** | Publish `marketing-page/home` (hero sections use the homepage renderer). | `(home)/page.tsx` only + `marketing-assembler:marketing-page`. |

Shell/chrome: `(marketing)/layout.tsx` and `(home)/layout.tsx` already load
published `site-chrome/main` into `PublicPageShell`. Do not add a new
`*Landing.tsx` for copy-only pages; migrate legacy landings to a row in the
table above. CI: `tests/unit/marketing/marketing-assembler-registry.test.ts`
requires canonical routes to avoid ad-hoc section components; legacy bespoke
routes are decrease-only in `marketing-assembler-bespoke.baseline.json`.

### Page specs (`page-spec/<route-slug>`)

A page is an ordered list of certified sections plus meta
(`apps/web/lib/content-records/page-spec.ts`, one renderer in
`components/marketing/page-spec/PageSpecSections.tsx`). Section types: hero,
product-shot, feature-list, proof-quote, cta (link or single-field form), faq.
Pricing-table is deferred until /pricing migrates (prices come from offer
truth). Bans are enforced in the schema and renderer: no icon tiles (icons are
bare glyphs), no visible step numbering, a single-field form is a title plus
one microcopy line, no stat or filler cards, sentence case, two static matte
backgrounds only, one primary action per section, no prices. Publish gates:
schema, `@jovie/copy` lint, and a render smoke test (the visual critic stays
warn-only for now). **Content, order and certified section choice are data.**
New section types, renderer/schema changes and build inputs use code
qualification. A migrated route is added to
`data/marketing/pageSpecMigrated.ts`, and
`tests/unit/marketing/page-spec-copy-guard.test.ts` then fails if its
components reintroduce hardcoded copy (mark exceptions `copy-allow: <reason>`).
The existing `marketing-change` stage feed
(`lib/content-records/stage-events.ts`, `docs/metrics/stage-manifest.json`)
currently times draft to pointer movement. JOV-9741 owns first-served-response
measurement; report that separately from pointer, check execution and hosted
wait, and compare verified delivery with the code shipping entity.

## The 4-step procedure

### 1. Receive a Brief

A Brief is the only input. Shape (Zod-validated by `MarketingBriefSchema`):

```ts
{
  businessObjective: string,          // what you're trying to achieve
  targetAudience: 'artist' | 'fan' | 'agency' | 'label' | 'enterprise-buyer' | 'general',
  desiredConversion: 'start' | 'claim-handle' | 'claim-profile' | 'upgrade' |
                     'request-access' | 'subscribe' | 'book-demo' | 'contact-sales' | 'none',
  trafficSource: 'home' | 'search' | 'social' | 'referral' | 'direct' | 'paid' | 'email',
  intent: 'category' | 'feature' | 'price' | 'compare' | 'launch' |
          'informational' | 'blog-index' | 'artist-profile',
  availableAssets: {
    socialProofVerified: boolean,      // do you have real, consenting proof?
    statsVerified: boolean,           // do you have real, attributable metrics?
    logoCloudVerified: boolean,       // do you have real customer/platform logos?
    productScreenshots: boolean,       // screenshot-registry assets?
    artistFaces: boolean,             // real artist name/photo (consenting)?
    artistFacesTwoRung: boolean,      // recognizable + peer tier (creator R2)?
    takeRateReal: boolean,            // real take-rate %?
    phoneProfileAsset: boolean,       // phone-framed profile asset?
    videoAsset: boolean,              // produced video (max 1/page)?
  },
  brandConstraints: { darkOnly: true, fullyStatic: true, waitlistEnabled: boolean },
}
```

If you do not have a Brief, build one from the task. The `availableAssets`
booleans are LOAD-BEARING — false on a proof/trust asset means the section is
ILLEGAL (zero-proof path: omit, never fabricate).

### 2. Resolve the composition

```ts
import { resolveComposition } from '@/data/marketing';
const composition = resolveComposition(brief);
// → { specVersion, recipeId, sections: [{sectionId, variantId, ctaPosition, proofVerified, degradationRung}], primaryCtaLabel, secondaryCtaLabel?, ctaCadence, trace }
```

The resolver is deterministic. Same Brief → same Composition, every time
(tested by the golden-fixture determinism gate on every PR). The `trace`
field shows every decision step — use it to debug.

### 2.5. Visual catalog (Storybook)

After you know the `recipeId` and section list, open the **authoritative visual
catalog** in Storybook before inventing layout:

| Catalog | Storybook title |
| --- | --- |
| Proven recipes | `Marketing/Recipes/<recipeId>` (e.g. `homepage`, `artist-lp`, `pricing`) |
| All 17 sections | `Marketing/Sections/<sectionId>` |
| Shells / chrome | `Marketing/Shells/*` (`PublicPageShell`, containers, header/footer/CTA) |

Source: `apps/web/components/marketing/storybook/`. Coverage is CI-gated by
`apps/web/tests/unit/marketing/storybook-catalog-coverage.test.ts`. Stories are
product compositions (unified system, editorial language, `revalidate = false` on live routes)
— not design-studio leftovers. Stub recipes may be tagged `stub`; TBD section
component paths are tagged `wip` and listed in
`MARKETING_SECTION_STORY_GAPS`.

Local: `pnpm --filter web storybook` → browse the `Marketing/` tree.

### 2.6. Registry, route-health, and Pencil gates

Before composing, query `MARKETING_COMPONENT_REGISTRY` in
`apps/web/data/marketing/`. New components must be registered and storied in
the same change; route-local copies are not available to agents. Before Pencil
import or visual migration, run:

```bash
pnpm --filter @jovie/web run qa:marketing:route-health
```

It follows `MARKETING_ROUTE_MANIFEST` and checks every concrete target for a
successful response, no 404/boundary/auth wall/failed request/runtime or
console error; recipe routes also prove shared header/footer. Wildcards need a
fixture and `/waitlist → /start` is the only allowed redirect.

It uses supported capture flags (`NEXT_DISABLE_TOOLBAR=1`,
`NEXT_PUBLIC_E2E_MODE=1`, `PUBLIC_NOAUTH_SMOKE=1`) and asserts dev chrome is
absent without weakening production/preview/local diagnostics.

**Earliest safe Pencil handoff:** route-health and registry/Storybook gates pass;
Pencil may use registered ids, but this is not page parity. **Full canonical
migration:** all pages use the registry, exemptions are retired/approved, and
token/motion/accessibility/responsive/visual parity is green.

### 3. Lock meaning before writing

For every rendered section, create a `MarketingCopySectionBrief` before
generating words. Declare the story beat, section job, customer outcome,
message subject, visual evidence, allowed claim IDs, meaning signals, and word
budget.

The customer outcome is a registry record, not a prompt adjective. Every
visible line (headline, body, label, proof line, and CTA) must declare the
outcome, verified claim, or concrete action it serves through
`MarketingCopyLineBinding`. Process/style/audience tokens in a brief constrain
the writer; they do not become a benefit merely because they appear in the
brief. A line such as “One concise heading, built for athletes” is a failure:
it sells the instruction and the wrong audience, not Jovie. The semantic guard
must pass in delta mode before new or changed copy enters Taste Inbox.

Use shadow mode for untouched legacy pages. Shadow findings are advisory and
must be counted, not used to block today's unrelated PRs. Delta mode is
blocking only for the changed sections, after fixture evidence demonstrates an
acceptable false-positive rate. This is a semantic-role check, not a brittle
word ban: “adaptive” or “premium” can remain when the sentence is outcome-bound
and product-truthful.
Pass `changedSectionIds` to the Taste Inbox producer when a page contains
untouched legacy sections; never convert those legacy findings into a new-copy
blocker by accident.

Use `MarketingCopyOutcome` for customer changes and `MarketingCopyAction` for
real user verbs. Claim IDs remain the product-truth/proof boundary; free-form
action labels do not satisfy the gate unless their action record is registered
in the brief.

The message subject and visual evidence are deliberately separate. Write the
customer belief the section exists to create. Do not caption the phone, card,
band, screenshot, animation, or other visible object.

Every public promise cites a `MarketingCopyClaim` with direct product or
verified-data evidence. Then:

1. Generate candidates against the section job and allowed claims.
2. Compress until every remaining word carries meaning or cadence.
3. Run `auditMarketingCopyPage(brief, draft)`.
4. Run `auditMarketingCopySemantics(brief, draft, { enforcement: 'delta' })`.
   Resolve every `meta-copy`, `brief-parroting`, `style-adjective-substitution`,
   `audience-product-category-mismatch`, `generic-feature-soup`,
   `built-for-wrong-noun`, and `headline-layout-copy` finding before review.
5. Run independent intent, truth, compression, and voice reviews with unique
   execution receipts across at least two models. Receipts cite every candidate
   ID and the exact review digest. The digest binds the section brief, claims,
   evidence, control, and candidate; changing any of them invalidates every
   receipt. The truth receipt must cover every cited claim ID.
6. Use `createMarketingCopyTasteInboxItem()` for Tim’s approval. Model
   agreement cannot promote copy.

The complete visible control and candidate must include every rendered label,
field state, CTA, and supporting line. Hidden draft fields do not count. An
`edited` taste decision carries the complete edited copy and must change it.
Taste decisions carry stable IDs and are applied once. Persisted taste profiles
reject unknown schema versions, malformed or unsafe counts, and duplicate
decision receipts; they are never silently coerced.

Compression order: lead with why, delete the introduction, replace abstraction
with the real action, remove repeated meaning, read aloud, and stop only when
one more cut would remove meaning or cadence.

Canonical adaptive-profile fixture: `One Profile. For Every Fan.` The supporting
line must explain the real behavior: show the release, link, or action that
fits where the fan came from and what they came to do. The heading is allowed
because it names the customer outcome; it does not describe the profile
component or the writing brief.

The anti-slop gate rejects artifact-selling, stock promotion (`seamless`,
`unlock`, `elevate`, `world-class`, `all-in-one`), “not just X,” generic
`from X to Y`, vague attribution, rhetorical headings, repeated conclusions,
formulaic threes, chat residue, and em-dash cadence. Run the subject-swap test:
if an unrelated product noun fits without weakening the line, rewrite it.

Research basis: Apple’s public guidance says to make writing meaningful, clear,
direct, benefit-led, filler-free, spoken aloud, and reviewed with people. See
[Design principles](https://developer.apple.com/design/human-interface-guidelines/designing-for-ios),
[Make a big impact with small writing changes](https://developer.apple.com/videos/play/wwdc2025/340/),
and [Writing for interfaces](https://developer.apple.com/videos/play/wwdc2022/10037/).
The slop filter also uses maintained editorial signals from
[Signs of AI writing](https://en.wikipedia.org/wiki/Wikipedia:Signs_of_AI_writing)
and Last 30 Days practitioner research: generic sameness, template rhythm,
invented significance, and prose that outlives its idea.

Typed authority: `apps/web/data/marketing/copy.ts`. The Artist Profiles brief,
claim evidence, and rendered-copy adapter live with its copy in
`apps/web/data/artistProfileCopy.ts`. The Taste Inbox producer is live; shared
consumer ingestion and experiment ranking remain JOV-4796 and must not be
described as shipped.

### 4. Render the sections

Each `sections[i]` gives you `{sectionId, variantId, ctaPosition, proofVerified,
degradationRung}`. Look up the section + variant in `MARKETING_SECTIONS`
(`sections.ts`) for: required/optional inputs, content budgets, responsive
contract, accessibility requirements, the shipped `component` path, failure
modes, neverUse rules.

**Render rules:**
- `revalidate = false` (fully static — hard invariant).
- Dark-first editorial marketing language on the unified token system.
- Copy-in-data: copy lives in `apps/web/data/*Copy.ts`, not inline in the page.
- Customer-facing copy sells the product outcome, never the artifact. Do not mention mockups, concept renders, screenshots, registries, annotations, design decisions, or how proof media was produced. Asset provenance belongs in code, alt text, review notes, or manifests—not the rendered marketing story.
- One body face, one container width (`page` | `prose`), spacing-only transitions.
- `data-testid="marketing-section-{sectionId}"` on each section wrapper.
- Proof sections render only if `proofVerified: true` (the resolver already
  dropped unverified proof sections — but double-check at render).
- Motion budget: scroll-reveal OFF, max 1 cinematic moment/page (hero media
  only), reduced-motion mandatory.
- Content budgets: over-budget slot = check failure. Use `text-wrap: balance`.
- CTA: one primary, `primaryCtaLabel`, with the same label wherever it
  appears, within the declared `ctaCadence` (COMPOSITION_RULES Law 5).
- **Correct-by-default primitives (2026-10-20).** Build pages from these, not
  page-local copies:
  - Section frame and spine: `ArtistProfileSectionShell` (and its
    `.ap-section-container` for a hero) owns rhythm, the content width, and
    the one page gutter. Do not declare another `--*-page-gutter` or width.
  - Type: `.marketing-type-display` (page h1), `.marketing-type-section`
    (h2), `.marketing-type-lede`, all bound to the `--ds-marketing-*` ramp.
    The `marketing-*-linear` classes are retired; no `uppercase` labels.
  - Prices: `MarketingOfferSummary plan=…` renders price, badge, and terms
    from `lib/billing/offer-truth.ts`; each inclusion names its
    `PRICING_COMPARISON` row. Never type a plan price into copy
    (`offer-price-source-guard` blocks it).
  - Product imagery: `MarketingPhoneStateGallery` / `MarketingPhoneImage`
    with screenshot-registry scenario ids; one real state per phone.
  - Locks derive from the recipe and manifest. A page gets one rendered
    contract test (see `tests/unit/home/homepage-contract.test.tsx`), not a
    set of per-component source-string locks.
- Verify with the route-health observer, real Playwright screenshots at
  320/390/768/1024/1440, axe, and the Clef screenshot evaluator when
  available. The route DOM detector fails clamped headings that crop
  descender ink.

### 4.5 Closed-loop generation

Generated landing pages must move through the typed stages in
`apps/web/data/marketing/generation.ts`: product truth, narrative, copy,
section design, asset generation, adversarial review, then Taste admission.
Select models by the required capability and current role score; page recipes
must never name a provider or model. Narrative planning happens before copy and
must give every section a unique question, responsibility, belief change, and
evidence object. A failed stage may repair at most three times.

Jovie-owned generated brand imagery must embed Scene Palette v1 from
`apps/web/data/marketing/imageColorPolicy.ts`
(`jovie-image-color-policy/v1`). The invariant is: the camera must find the
palette. Controllable wardrobe, props, furniture, paint, locations, signage,
practical lights, vehicles, and set dressing must be chosen as an Ion, Ultra,
Pulse, or low-chroma neutral scene color before capture/generation. Protected
real-world, biological, cultural, safety, trademark, creator-owned, and
identity-bearing colors stay truthful. Conflicts are art-directed, reframed,
replaced, removed, reduced in salience, or rejected, never fixed with post-hoc
recoloring or a fake grade. Product screenshots, customer evidence,
documentary material, album art, merch artwork, and artist retouching remain
truthful source material rather than palette-controlled set pieces.

Generated imagery that includes a Jovie marketing character must also embed
`MARKETING_ASSET_GENERATION_CHARACTER_CONTRACT`; independent visual review
uses the matching `MARKETING_VISUAL_REVIEW_CHARACTER_CONTRACT`. Both project
the casting, persona, ICP, individuality, scene-coherence, and physical-world
rules from `canon/virtual-models.json` through
`apps/web/data/marketing/characterSystem.ts`. Run
`auditMarketingCharacterGenerationBrief` before generation; a prompt cannot
substitute for the required structured persona and physics brief.

Only one candidate may reach Taste. It needs one digest-bound passing receipt
for every gate in `MARKETING_TASTE_GATE_IDS`, including independent visual
review, product truth, design-system fidelity, responsive accessibility, and
asset consent. The asset generator cannot review its own output. Automated
review admits work for human taste; it never substitutes for that decision.

### Product callout assembly

Select the medium from the communication goal first. The homepage editorial
section rejects dense screenshot callouts; apply MKT-D05 in the
[founder register](./DESIGN_INVARIANTS.md#mkt-d05--choose-the-medium-before-the-component).
The library below applies when product proof is the selected medium.

Use the shared callout library instead of creating one-off marketing chrome:

- **Canvas:** `MarketingSurfaceCard variant="product-callout"` owns the
  editorial surface, frame, material, lighting, and optional product-state
  labels.
- **Stable state:** render a registry-backed `MarketingScreenshot` or
  `ProductScreenshotFrame` by default.
- **Active state:** reuse an existing dependency-safe product component only
  when its focused, typing, submitting, or completed state directly explains
  the feature. Keep the fixture read-only and side-effect free.
- **Interaction language:** elevated pills, teal-blue focus, and input motion
  are optional proof cues. Apply them only to the active control, run motion
  once, preserve layout, and resolve reduced motion to the completed state.
- **Responsive/accessibility:** one product state per callout, one frame
  hierarchy, page-grid alignment, no horizontal page overflow, meaningful alt
  text, figure caption, or group name, 44px interactive targets, and non-color
  status cues.

The existing product component language leads. Do not invent controls, chrome,
or decorative interaction states for a marketing page. See
[`COMPOSITION_RULES.md`](./COMPOSITION_RULES.md#law-8--product-callouts-prove-one-real-state)
for the selection order and rationale.

## Inherited invariants (NOT restated in the registry)

These apply to EVERY composition; the registry does not restate them:
- **General company identity** is one product for presence, relationships, and growth across artists, founders, authors, creators, and independent experts. General `/about`, metadata, structured data, auth defaults, and machine-readable identity must not define Jovie as artist-only. Labeled Artists solutions, founder biography, and specialist artist APIs keep exact music semantics. Do not replace every "artist" with "creator", and do not require Spotify, a catalog, or a follower threshold on shared templates.
- **Dark-first editorial language** on the unified token system.
- **Fully static** (`revalidate = false` — `.claude/rules/ui.md`).
- **Copy-in-data files** (`apps/web/data/*Copy.ts` pattern — `.claude/rules/code-style.md`).
- **One body face, one container width** (`page` | `prose`), spacing-only transitions.
- **Layout-stability contract** (system-initiated changes reserve/overlay; explicit disclosures collapse fully and own only bounded local geometry — `.claude/rules/ui.md`).
- **Screenshot registry** (`lib/screenshots/registry.ts` — proof assets bind to `SCREENSHOT_SCENARIO_IDS`).

## Worked example (brief-01 from the golden fixtures)

**Brief:**
```json
{
  "businessObjective": "Convert artists to claim their Jovie profile",
  "targetAudience": "artist",
  "desiredConversion": "claim-handle",
  "trafficSource": "social",
  "intent": "artist-profile",
  "availableAssets": {
    "socialProofVerified": true, "artistFaces": true, "artistFacesTwoRung": true,
    "takeRateReal": true, "phoneProfileAsset": true, "productScreenshots": true
  },
  "brandConstraints": { "darkOnly": true, "fullyStatic": true, "waitlistEnabled": false }
}
```

**Decision trace:**
1. **Recipe selection:** audience=artist + intent=artist-profile + conversion=claim-handle → `artist-lp` (decision-table row 2 — artist audience wins on any intent per A7/R8/R9).
2. **Section sequence:** `hero → feature-split → feature-grid → capture → feature-split → monetization → spec-wall → how-it-works → social-proof → faq → cta` (recipe.sectionOrder).
3. **Substitution (A4):** `feature-split` (first instance) → `ownership` fires because audience=artist + intent=artist-profile (competing with DSPs/link-in-bio per creator R9). Section list becomes: `hero → ownership → feature-grid → capture → feature-split → monetization → spec-wall → how-it-works → social-proof → faq → cta`.
4. **Audience-legality filter:** no sections dropped (all legal for artist; comparison/monetization-against-fan not in sectionOrder).
5. **Zero-proof filter:** `social-proof` KEPT (socialProofVerified=true); `logo-cloud` and `stats` NOT in sectionOrder.
6. **Ordering legality:** `ownership` legalAfter `cta` only (not immediately after cta — fine); `monetization` requiresPrior `['hero', 'feature-grid']` — both present. No drops.
7. **Variant selection (with occurrence index per A2):**
   - `hero/centered-handle-claim` (audience=artist + conversion=claim-handle + recipe=artist-lp; checked FIRST as the more-specific variant).
   - `ownership/control-block` (audience=artist + recipe=artist-lp; first use requires humanOptIn per DX2 — ownership is status: unproven).
   - `feature-grid/3-large` (default).
   - `capture/product-demo` (audience=artist + phoneProfileAsset=true).
   - `feature-split/bordereded-screenshot-left` (occurrence=2 — reactivation instance per shipped exemplar).
   - `monetization/take-rate-transparency` (audience=artist + takeRateReal=true).
   - `spec-wall/dense-compact-grid` (default).
   - `how-it-works/3-step-strip` (default).
   - `social-proof/artist-carousel` (audience=artist + artistFaces=true; two-rung-aspiration also matches but artist-carousel is checked first).
   - `faq/objection-handler` (default).
   - `cta/final-single-claim` (audience=artist).
8. **CTA positions:** hero=primary, capture=primary (conversion section), cta=primary (terminal), others=none.
9. **Primary CTA label:** "Claim your Jovie" (recipe.ctaCadence.primaryLabel).

**Result tuple:**
```json
{
  "specVersion": "1.0.0",
  "recipeId": "artist-lp",
  "sections": [
    {"sectionId": "hero", "variantId": "centered-handle-claim", "ctaPosition": "primary", "proofVerified": false, "degradationRung": 1},
    {"sectionId": "ownership", "variantId": "control-block", "ctaPosition": "none", "proofVerified": false, "degradationRung": 1},
    {"sectionId": "feature-grid", "variantId": "3-large", "ctaPosition": "none", "proofVerified": false, "degradationRung": 1},
    {"sectionId": "capture", "variantId": "product-demo", "ctaPosition": "primary", "proofVerified": false, "degradationRung": 1},
    {"sectionId": "feature-split", "variantId": "bordered-screenshot-left", "ctaPosition": "none", "proofVerified": false, "degradationRung": 1},
    {"sectionId": "monetization", "variantId": "take-rate-transparency", "ctaPosition": "none", "proofVerified": false, "degradationRung": 1},
    {"sectionId": "spec-wall", "variantId": "dense-compact-grid", "ctaPosition": "none", "proofVerified": false, "degradationRung": 1},
    {"sectionId": "how-it-works", "variantId": "3-step-strip", "ctaPosition": "none", "proofVerified": false, "degradationRung": 1},
    {"sectionId": "social-proof", "variantId": "artist-carousel", "ctaPosition": "none", "proofVerified": true, "degradationRung": 1},
    {"sectionId": "faq", "variantId": "objection-handler", "ctaPosition": "none", "proofVerified": false, "degradationRung": 1},
    {"sectionId": "cta", "variantId": "final-single-claim", "ctaPosition": "primary", "proofVerified": false, "degradationRung": 1}
  ],
  "primaryCtaLabel": "Claim your Jovie",
  "ctaCadence": "every-2-3-sections-after-proof"
}
```

> **Note:** `ownership/control-block` is `status: 'unproven'` — first real use requires `humanOptIn` per DX2 (see §Deviating from the system). The golden fixture exercises the variant selection path; a real `/artist-profiles` deployment that uses `ownership` must add `humanOptIn: { prUrl, date }` to the route's manifest entry.

## Source contract versus mounted-route certification

`renderedSections` is the declared source contract: production component path,
approved section, active variant, and optional occurrence ID in exact order.
It is not self-certifying metadata.

The existing route-health browser gate observes the mounted production route
under exactly one `main`. It inventories semantic outer sections, ignores only
explicitly declared and runtime-proven fallbacks, and compares the visible DOM
to `renderedSections`. A `data-marketing-owner` value proves identity
consistency only; import/callsite provenance must still pass the source gate.

Keep `bindingEvidence.status: 'unverified'` until the actual route passes that
observer on the exact reviewed head. A source contract, unit render, screenshot,
human review, merge, deploy, and production recurrence are separate receipts.
If any production beat lacks a truthful source or Pen contract, leave the route
unverified and let the observer fail closed.

## Failure table (every manifest-gate failure message)

Every failure follows the PROBLEM / CAUSE / FIX (exact two-line edit) / DOCS
template. Common failures:

| Failure | Cause | Fix |
|---|---|---|
| `recipeId not found in MARKETING_RECIPE_IDS` | Manifest references unknown recipe | Add the recipe to `recipes.ts` OR fix the manifest entry |
| `proven recipe has no referenceRoute` | Proven recipe missing `referenceRoute` | Add `referenceRoute` OR change status to `stub` |
| `proven recipe referenceRoute not in manifest` | Route missing from `routeManifest.ts` | Add the route OR change status to `stub` |
| `section id not kebab-case` | Non-kebab id violates charter delta #9 | Rename to kebab-case |
| `section has no valid defaultVariant` | Missing no-match fallback | Add `defaultVariant` |
| `split variant missing mediaPosition` | Orthogonal-axis rule violation | Add `mediaPosition: 'right' \| 'left' \| 'bottom'` |
| `exempt entry missing linearId/approvedBy/prUrl` | DX2 sanctioned-exemption violation | Add all three fields OR remove the exemption |
| `unsanctioned exemption count > baseline` | Exemption ratchet violation | Add the three fields to sanction the new exemption |
| `manifest entry has both recipeId and exempt` | Mutually exclusive | Keep exactly one |
| `manifest glob-count < floor (26)` | Route-group rename went unmapped | Add the missing `(marketing)/*` routes |
| `section anchor #section-{id} missing from SECTION_CATALOG.md` | Docs⇔registry anchor parity drift | Add the H2/H3 anchor to the catalog |
| `recipe anchor #recipe-{id} missing from RECIPE_CATALOG.md` | Docs⇔registry anchor parity drift | Add the H2/H3 anchor to the catalog |
| `ARCHITECTURE.md spec-version marker drift` | Spec-doc version drift (E13) | Update the `spec-version:` marker |
| `decision table not total for brief (...)` | RECIPE_DECISION_TABLE missing a catch-all | Add a catch-all entry |
| `artist-lp recipe has a problem/agitation arc beat` | Creator R9 violation | Remove the problem/agitation beat |
| `[composition-root]` | Mounted route has zero or multiple production `main` roots | Restore one layout-owned `main`; do not hide a nested root with metadata |
| `[unverified-bindings]` | Route source ownership has not been reconciled | Resolve every production beat and update evidence truthfully; do not flip status to bypass the gate |
| `[unregistered-section]` / `[unresolved-source]` | A mounted outer section lacks canonical registry/source ownership | Register or extract the real production owner, then bind it in the manifest |
| `[section-order]` / `[occurrence-order]` | Mounted beat order differs from the declared contract | Fix the declaration or route using the actual intended composition; preserve repeated-beat occurrence IDs |
| `[wrong-variant]` / `[wrong-owner]` | Mounted identity differs from the active source contract | Bind the production component and active variant; stamped paths alone are not provenance |
| `[runtime-hidden]` / `[runtime-fallback-*]` | A production beat is hidden or fallback exclusion is not exactly declared and proven | Restore visible production output or fix the explicit runtime fallback contract |

## Deviating from the system (DX2 escape hatch)

Two machine-verifiable hatches — use them when the system genuinely cannot
serve the brief. Mis-declaring or forking silently is worse than honest deviation.

### (a) Route exemption

A route that is NOT recipe-composable (dynamic content page, internal render
surface, noindex brief) is `exempt` in `routeManifest.ts` with REQUIRED fields:
```ts
exempt: {
  reason: string,
  linearId: 'JOV-XXXX',      // mandatory per no-orphan rule
  approvedBy: string,
  prUrl: string,
  expires?: string,         // ISO date; optional
}
```
The exemption ratchet applies to unsanctioned exemptions only; sanctioned
exemptions (all three fields) are ratchet-exempt.

### (b) `humanOptIn` for unproven variants / banned-by-default sections

To use a `status: 'unproven'` variant or a `requires-human-opt-in` section,
add to the manifest entry:
```ts
humanOptIn: { prUrl: string, date: string }
```
The PR URL is the approval artifact (per post-2026-07-06 autonomy doctrine —
approval artifact = PR/Linear, not a pre-merge human). First use goes through
taste feedback, then a variant can promote to `status: 'active'`. Missing
section types follow `DESIGN_GAPS.md` and enter production only as approved
registry sections.

## When the spec version bumps

`MARKETING_SPEC_VERSION` lives in `apps/web/data/marketing/spec.ts` (and is
re-exported by `composition.ts`), echoed into docs via the `spec-version:`
freshness marker. When it bumps:
1. Read `ARCHITECTURE.md` §Lifecycle + §Extension Rules.
2. If minor (addition): add the new section/recipe/variant + a golden-fixture
   brief that exercises it + the docs anchor.
3. If major (removal/deprecation): add lifecycle fields (`status: 'deprecated'`,
   `deprecatedSince`, `replacedBy`); update the canon precedence table; schedule
   the canon-deletion PR (smoke-lane class).
4. Update the `spec-version:` marker in every docs/marketing/*.md header.

## Claude Design synchronization

The code repo is the source of truth. The Claude Design project mirrors
(per prior decision). Spec states this direction explicitly: design projects
are reverse-engineered FROM code, not the reverse.

## Documentation map

- `ARCHITECTURE.md` — master spec + grammar + naming/versioning/precedence/evolution.
- `SECTION_CATALOG.md` — per-section rationale + exemplar.
- `RECIPE_CATALOG.md` — per-recipe rationale + arc + decision tree.
- `COMPOSITION_RULES.md` — composition-rule rationale (9 laws + page-class rules).
- `AGENT_GUIDE.md` (this file) — meaning-first copy, evidence, panel, Taste
  Inbox workflow, and sole entrypoint.
- `DESIGN_GAPS.md` — proposed-section review, conversion workflow, migration matrix.
- `MODEL_USAGE.md` — model-role and cost evidence ledger.
