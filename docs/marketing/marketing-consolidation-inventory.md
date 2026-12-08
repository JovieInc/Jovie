# Jovie public marketing consolidation inventory

Status: Stage 3 acquisition source/observer contracts prepared; Stage 4 route certification remains fail-closed
Owner: Marketing/UI consolidation lane (source); governed certification task (founder queue)
Source contract: marketing spec `1.3.0`; exact-main and deployed SHAs belong in per-run receipts, not this document
Prepared: 2026-08-08

This artifact is the saved handoff between the inventory, diagnosis, and
implementation stages. It is intentionally source-first: route titles and
historical screenshots are not treated as proof of current behavior.

## Current acquisition certification update (2026-09-08)

- The homepage and `/youtube-thumbnails` now declare the production section
  owner, active variant, ordered occurrence, and runtime fallback expected for
  their existing rendered compositions. This is an output-preserving source
  contract, not a visual redesign.
- The mounted-section observer extends the existing marketing route-health
  gate. It requires exactly one production `main`, inventories semantic outer
  sections through canonical identity markers, preserves repeated beats by
  occurrence, verifies active variants and resolved registry sources, and
  rejects missing, extra, reordered, hidden, nested, or detached claims.
- DOM owner attributes are identity-consistency evidence only. Import/callsite
  provenance remains a separate source gate, and route `bindingEvidence` stays
  `unverified` until the actual route passes the exact-head observer.
- The terminal CTA on both acquisition routes has truthful source ownership
  under JOV-5356 (#17477): `section.cta` resolves to `MarketingCtaSection`.
  JOV-6853 binds it to the canonical Pen registry entry `y8oKXI`, which points
  at design owner `K4ar1`; every marketing registry identity is now Pen-bound.
  HomepageClose (`editorial-search`) plus the YouTube inline CTA
  (`included-single`) are source-bound variant occurrences — never aliases of
  MarketingTerminalCta. No footer/final-shell Pen ID or metadata alias may be
  borrowed to manufacture certification.
- This composes the existing registry, route-health Playwright gate, visual
  snapshots, and governed review flow. It does not add a second registry,
  screenshot service, review UI, queue, CI lane, or design system.

## Current lane update (2026-09-02)

- `MARKETING_ROUTE_DISPOSITION_LEDGER` and
  `MARKETING_EXACT_PUBLIC_ROUTE_TARGETS` are generated from
  `MARKETING_ROUTE_MANIFEST`. The exact public target currently expands to 27
  routes and 54 desktop/mobile capture cases; `/renders` harness routes and
  non-page expectations stay excluded.
- `/pay`, `/support`, and the signed-out public `/waitlist` state now have
  source-backed component and runtime-selector bindings. This closes their
  manifest evidence gap only. Authenticated waitlist behavior is not claimed.
- Every exact public target is enrolled in the existing visual-QA and Product
  Screenshots systems. Enrollment is not screenshot, diff, runtime, or founder
  certification evidence.
- The first exact-head browser attempt correctly failed closed on `/pay`: its
  first main input has no visible keyboard focus indicator, the public capture
  receives a same-origin `/api/ovie/summer` 404, and reduced-motion rendering
  reports a `MobileNav` / `AnimatedIconSwap` hydration mismatch.
- The governed certification task remains the sole founder-review queue owner.
  No route is eligible for that queue until responsive, accessibility,
  layout-stability, console/network, visual-diff, and exact-head evidence pass.

## Stage gates

| Stage | Inputs | Deliverable | Pass condition |
| --- | --- | --- | --- |
| 1. Factual inventory | `apps/web/app`, route manifest, recipe/section registries, shared shell sources, design tokens, existing guards | This file and the generated route list | Every public route in the manifest has one source glob, lifecycle, binding status, and shell classification; aliases and sanctioned exemptions are explicit |
| 2. Diagnosis and narrow objective | Stage 1 plus current source diffs and design-system policy | First non-overlapping batch below | Each change removes a measured source divergence without changing route, content, auth, analytics, or an approved visual contract |
| 3. Implementation | Approved batch only | One focused branch/PR | Diff is limited to the batch, normal tests pass, and no new raw visual primitive is introduced |
| 4. Source-blind verification | Built route plus existing unit/style gates and responsive/a11y checks | Verification receipt in the PR | Routes render at narrow and desktop widths, keyboard focus and reduced motion remain valid, no overflow/console regression, and route/link/analytics assertions pass |
| 5. Ship proof | Native CI, merge queue, production controller | Separate source/CI, exact-main, and deployed evidence | Required checks are green and the native queue/controller lands the change; no direct merge or manual deploy |

## Source of truth

Normative design and route sources are:

- `apps/web/data/marketing/routeManifest.ts` (route-to-recipe/exemption
  binding and alias metadata).
- `MARKETING_ROUTE_DISPOSITION_LEDGER` and
  `MARKETING_EXACT_PUBLIC_ROUTE_TARGETS` in the same module (generated
  disposition and exact public capture targets; never hand-maintained).
- `apps/web/data/marketing/recipes.ts`, `sections.ts`, and `composition.ts`
  (page grammar, responsive contracts, motion budget, and section legality).
- `apps/web/design/tokens.json`, `apps/web/design/system-release.json`,
  `packages/ui`, and `packages/ui/theme/motion-policy.ts` (tokens, primitives,
  and motion policy).
- `apps/web/components/site/PublicPageShell.tsx`,
  `MarketingHeader.tsx`, `MarketingFooter.tsx`, and
  `apps/web/components/marketing/MarketingContainer.tsx` (shared public
  chrome and page grid).
- `docs/marketing/ARCHITECTURE.md`, `COMPOSITION_RULES.md`, and
  `AGENT_GUIDE.md` (rationale only; typed registries remain normative).

The durable design policy requires one shared Jovie vocabulary across product
and marketing, mobile-first composition, canonical tokens/primitives, one
page grid, real product evidence, and reduced-motion-safe interaction. The
historical full audit in gbrain reported 37 reachable URLs. The baseline
snapshot below recorded 28 manifest route globs, including aliases and
internal/noindex surfaces. Current counts are generated from the checked-in
manifest and intentionally are not copied into this prose artifact.

## Historical route inventory (28-entry 2026-08-08 baseline)

This table preserves the consolidation baseline used for the first batches; it
is not the current exhaustive route list. The generated ledger and exact public
targets in `routeManifest.ts` are authoritative. “Verified” in this baseline
means the manifest had a recipe and approved source bindings; it never implied
visual acceptance, deployed behavior, or recurrence proof.

### Active recipe-bound routes

| URL | Source glob | Recipe | Binding | Alias/noindex | Current shell evidence |
| --- | --- | --- | --- | --- | --- |
| `/` | `(home)/page.tsx` | homepage | verified | — | `PublicPageShell` homepage variant; feature-flagged story variants are not certified by the manifest |
| `/new` | `(marketing)/new/page.tsx` | homepage | verified | alias of `/` | `PublicPageShell` + `MarketingPageShell` via `HomepageV2Route` |
| `/pricing` | `(marketing)/pricing/page.tsx` | pricing | verified | — | `MarketingPageShell` + `MarketingContainer` |
| `/artist-profiles` | `(marketing)/artist-profiles/page.tsx` | artist-lp | verified | — | shared `PublicPageShell`; mobile-first artist family with scoped CSS |
| `/artist-profile` | `(marketing)/artist-profile/page.tsx` | artist-lp | verified | alias of `/artist-profiles` | same `ArtistProfileLandingRoute` and chrome |
| `/artist-notifications` | `(marketing)/artist-notifications/page.tsx` | feature | verified | — | `MarketingPageShell` + shared sections/containers |
| `/download` | `(marketing)/download/page.tsx` | feature | verified | — | shared shell and containers; intentionally cinematic page surface |
| `/pay` | `(marketing)/pay/page.tsx` | feature | verified | — | `PayLanding` delegates its hero to `MarketingHero`; `[data-testid="pay-hero"]` is the public binding selector |
| `/voice` | `(marketing)/voice/page.tsx` | feature | verified | noindex | shared `MarketingHero`, but local `max-w-5xl` section wrapper diverges from the canonical page grid |
| `/instant-merch` | `(marketing)/instant-merch/page.tsx` | feature | verified | — | `MarketingPageShell` + shared containers |
| `/launch` | `(marketing)/launch/page.tsx` | launch | verified | — | `MarketingPageShell` + shared containers; legacy visual fork remains a separate decision |
| `/about` | `(marketing)/about/page.tsx` | seo | verified | — | shared `MarketingHero`/`MarketingContainer` |
| `/support` | `(marketing)/support/page.tsx` | seo | verified | — | shared `MarketingHero` plus route support sections; `[data-testid="support-hero"]` is the public binding selector |
| `/compare/*` | `(marketing)/compare/[slug]/page.tsx` | comparison | verified | — | shared comparison recipe and containers |
| `/alternatives/*` | `(marketing)/alternatives/[slug]/page.tsx` | comparison | verified | — | shared comparison recipe and containers |
| `/blog` | `(marketing)/blog/page.tsx` | blog-landing | verified | — | shared `MarketingHero`/`MarketingContainer` |
| `/blog/category/*` | `(marketing)/blog/category/[slug]/page.tsx` | blog-landing | verified | — | shared `MarketingHero`/`MarketingContainer` |
| `/waitlist` | `waitlist/page.tsx` | waitlist | verified | auth-sensitive | signed-out public state binds `AuthLayout` and `AuthShell` at `[data-testid="waitlist-public-landing"]`; authenticated redirects/states remain outside this claim |

### Sanctioned exempt/internal routes

| URL | Source glob | Why it is separate today | Safe treatment in this workstream |
| --- | --- | --- | --- |
| `/profile-personalization` | `(marketing)/profile-personalization/page.tsx` | noindex public brief, hand-rolled layout; JOV-4063 exemption | Preserve content and noindex; normalize only the shared page grid in the first batch |
| `/blog/*` | `(marketing)/blog/[slug]/page.tsx` | dynamic article body | Keep content organism; no shell rewrite in first batch |
| `/blog/authors/*` | `(marketing)/blog/authors/[username]/page.tsx` | dynamic author/post list | Keep content organism; no shell rewrite in first batch |
| `/changelog` | `(marketing)/changelog/page.tsx` | generated `CHANGELOG.md` content | Already uses shared hero/container; defer visual review |
| `/demo/video` | `(marketing)/demo/video/page.tsx` | noindex demo surface | Keep separate until demo owner review |
| `/demovideo` | `(marketing)/demovideo/page.tsx` | noindex legacy duplicate | Preserve route behavior; consolidation/redirect is a separate decision |
| `/investors` | `(marketing)/investors/page.tsx` | noindex investor brief, hand-rolled layout; JOV-4063 exemption | Preserve content/noindex; normalize only the shared page grid in the first batch |
| `/renders` | `(marketing)/renders/page.tsx` | internal screenshot index | Keep render harness surface separate |
| `/renders/*` | `(marketing)/renders/[state]/page.tsx` | internal render state | Keep render harness surface separate |
| `/renders/surfaces/*` | `(marketing)/renders/surfaces/[surface]/page.tsx` | internal surface render | Keep render harness surface separate |

## Shared-shell graph and divergences

```text
PublicPageShell (layout-owned header, main, footer, skip link)
├── (marketing)/layout.tsx
│   ├── MarketingPageShell (minimal page wrapper) on most recipe routes
│   ├── route-owned MarketingContainer / section primitives
│   └── sanctioned hand-rolled briefs: /profile-personalization, /investors
└── (home)/layout.tsx
    └── homepage variant (icon logo, minimal footer, no main offset)
```

Observed source signatures:

- The shared chrome is real and reused: `PublicPageShell` owns
  `MarketingHeader`, `main#main-content`, `MarketingFooter`, and the skip link.
- `MarketingPageShell` is intentionally only a relative/grow wrapper (JOV-4872:
  no `min-h-screen` — the layout shell owns viewport height, and nesting it
  double-applied the header offset as extra scroll height). It does not
  replace the layout shell. This is correct for pages under the
  marketing layout, but must not be mistaken for a second header/footer.
- `MarketingContainer` is the canonical centered grid (`page`/`landing` map to
  the public-content token; `prose` maps to the prose token). Local
  `max-w-5xl` + bespoke horizontal padding is a measurable divergence.
- `/voice`, `/profile-personalization`, and `/investors` carry local max-width/padding wrappers.
  They preserve the shared outer layout but bypass the canonical page-grid
  primitive. `/voice` is recipe-bound; `/profile-personalization` and `/investors` are sanctioned
  noindex exemptions.
- `/download` has a named cinematic surface and already uses canonical page
  containers; its surface treatment is an approved content choice, not a
  duplicate shell.
- `/pay`, `/support`, and signed-out `/waitlist` have verified source
  composition bindings. Their browser and visual certification remains
  separate; `/waitlist` is still an auth/redirect boundary outside the
  signed-out state.
- Internal render routes intentionally use black/inline render-harness
  surfaces and remain out of marketing consolidation batches.
- Artist Profiles already use `ArtistProfileLandingRoute`, shared containers,
  canonical product-callout primitives, and scoped motion/a11y guards. The
  remaining artist work must stay mobile-first and source-backed; no
  desktop-first carousel or new imagery is authorized by this inventory.

## First fix batch (Stage 2 decision)

Batch A is limited to the three static brief/feature pages that currently use
local page-grid wrappers:

1. `/voice`: replace the local `max-w-5xl` wrapper with
   `MarketingContainer width='page'` while preserving the existing sections,
   copy, CTAs, analytics hooks, noindex metadata, and token surfaces.
2. `/profile-personalization`: use the same canonical page container inside the existing `main`;
   preserve the sanctioned JOV-4063 exemption, noindex metadata, and links.
3. `/investors`: use the same canonical page container inside the existing
   `main`; preserve the sanctioned JOV-4063 exemption, noindex metadata, and
   links.

This batch is intentionally spacing/grid-only. It does not remove approved
route exemptions, alter aliases, add imagery, change auth, or change analytics.
It is independently verifiable and does not touch the queued/landed alias
performance fix.

### Later non-overlapping batches

- B: source binding for `/pay`, `/support`, and signed-out `/waitlist` is
  complete. Browser defects listed in the current lane update must pass through
  the existing visual-QA and governed certification owners before any founder
  review candidate exists.
- C: artist-profile source-backed mobile pass (outcomes rail/ledger and any
  remaining bespoke motion) with narrow/desktop screenshots, reduced-motion,
  keyboard, and overflow evidence. Do not revive desktop-first layouts.
- D: legacy duplicate decision (`/new`, `/launch`, `/demovideo`) only after a
  route/analytics/SEO decision; no redirect or deletion is inferred here.
- E: dynamic/content/render surfaces only with their owning contracts. A
  founder-visible taste decision or unavailable Magic Patterns access is a
  bounded blocker, not an invitation to invent a direction.

## Acceptance and ship proof for Batch A

- Source checks: existing marketing recipe manifest and System B guards pass;
  a focused source contract asserts all three pages use the canonical
  `MarketingContainer width='page'` and contain no local `max-w-5xl` shell.
- Behavior: existing page tests plus route metadata/link assertions pass;
  no route, content, auth, or analytics source changes outside the wrapper.
- Responsive: narrow (375px) and desktop (1280px) renders show the same
  content, no horizontal overflow, and 44px-or-larger interactive targets.
- Accessibility/motion: keyboard focus remains visible; no new animation or
  `transition-all`; reduced-motion remains governed by existing primitives.
- Ship: required CI green, native merge queue lands the PR, then exact-main and
  production-controller/deployed SHA are reported separately. A merged PR is
  not a deployment claim.
