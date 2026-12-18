# Jovie Marketing Surface — design-agent guidance

The marketing surface is built on the same System B design system as
`@jovie/ui` (Noir Ion dark tokens; the old carbon palette is retired). The same taste rules apply — quiet, premium, Linear-adjacent. Not
generic AI template style.

## Dark carbon default

All backgrounds use the Jovie carbon tokens:
- `bg-(--linear-bg-page)` (`#06070a`) as the page canvas
- `bg-surface-0` for recessed wells, `bg-surface-1` for cards that pass the card-intent test below
- `text-primary-token` / `text-secondary-token` / `text-tertiary-token` for text

Previews render on a dark canvas (`DesignSyncCanvas`) — light-on-dark is the
intended reading direction. Do not flip to a light background.

## Section composition (artist-profile landing)

Sections are self-contained components, each accepting typed copy props and a
`id` anchor for deep-linking. The page orchestrator (`ArtistProfileLandingPage`)
sequences them; the components do not depend on each other.

| Component | Role |
|---|---|
| `ArtistProfileHeroAdaptiveIntro` | Cinematic hero with film-grain edge-glow and phone mock |
| `ArtistProfileOutcomesCarousel` | Horizontal scroll of outcome cards |
| `ArtistProfileCaptureSection` | Fan capture / "capture every fan" feature callout |
| `ArtistProfileReactivationSection` | Re-engagement / bring-them-back feature callout |
| `ArtistProfileMonetizationSection` | Monetisation feature callout |
| `ArtistProfileSpecWall` | Grid of feature tiles (spec wall) |
| `ArtistProfileHowItWorks` | Numbered step section |
| `ArtistProfileSocialProof` | Testimonials / social proof (flag: SOCIAL_PROOF) |
| `ArtistProfileFaq` | FAQ accordion (flag: FAQ) |
| `ArtistProfileFinalCta` | Bottom call-to-action |

Read `ArtistProfileLandingPage.tsx` for the exact section sequence and which
flags gate which sections.

## CTAs are white-on-black pills

Primary actions render as white pills on a black/near-black background:
`bg-black text-white rounded-full`. Never use a saturated colour fill on a CTA
button. The accent colour (`--color-accent`: `#7170ff`) is for emphasis text and
interactive states, not CTA backgrounds.

## No eyebrows

Eyebrow text (small uppercase label above a heading) is banned on marketing
sections. Sections lead with the main headline directly.

## No emoji

Use `lucide-react` icons. Never use emoji in component markup or copy strings.
Marketing headlines and CTA labels are sentence case, like body copy (`.claude/rules/ui.md` casing table).

## Image stubs

`next/image` is stubbed to a plain `<img>`. The `src` prop is forwarded as-is.
Marketing images (phone frames, screenshots) reference `/images/…` or
`/product-screenshots/…` public paths — they resolve in the real app but will
appear broken in the Claude Design preview sandbox. This is expected; the
composition (layout, spacing, type) is what the agent designs, not the images.

## Feature flags in this tree

| Flag | Source | Default |
|---|---|---|
| `FULL_PAGE` | `lib/featureFlags.ts:ARTIST_PROFILE_FLAGS` | `true` |
| `SOCIAL_PROOF` | `lib/featureFlags.ts:ARTIST_PROFILE_FLAGS` | `true` |
| `FAQ` | `lib/featureFlags.ts:ARTIST_PROFILE_FLAGS` | `true` |

All flags are build-time booleans (no runtime API calls). Safe to read in the
design-sync preview sandbox.

## Card intent: no extra carding

A card is any box that sets content apart with its own fill, border or shadow. The default is no card: content sits flat on its surface and is grouped by spacing, type and hairline dividers. A card is allowed only when the box says something true about the object inside it. The five allowed intents:

1. `transient`: it appears and goes away (toast, popover, menu, dialog, hover preview, inline notice the user dismisses).
2. `movable`: the user drags, reorders, pins or dismisses the object (kanban card, sortable row, draggable chip).
3. `collection`: one of a set of peer objects the user browses or compares (carousel, gallery, grid of releases or artists, pricing tiers, opportunity cards).
4. `selectable`: the whole box is one target that opens or selects one entity (option card, link card).
5. `floating`: a live object layered over the page (chat composer, sticky player).

Banned, whatever the reason:

- Empty, loading and error states: always flat, no card, no fill, no border.
- A card around a page section, settings group, form, single chart, single stat or single table just to give it structure.
- A card inside a card, or inside a drawer, sheet or dialog body.
- A card used as a heading or hierarchy device.

The test: if removing the box loses nothing the user can do with, or understand about, the object, the box goes.

Marketing note: a carousel of outcome cards or a grid of pricing tiers is a `collection`; a spec wall, how-it-works step list, FAQ or section callout is not, so it sits flat with spacing and hairline dividers. Empty, loading and error states are flat.
