---
paths: ["apps/web/**/*.tsx", "apps/web/**/*.css", "packages/ui/**", "DESIGN.md", "docs/design-system/**"]
---

# UI System

Read the [taste sheet](../../docs/design-system/TASTE.md) first for any page, component or email. Where this file disagrees, the taste sheet wins.

Design system, component hierarchy, surfaces, taste rules. Always read `DESIGN.md` before making any visual decisions.

This contract covers every rendered Jovie surface, including internal HTML
artifacts, rendered specs, approval consoles, review pages, admin tools, and ops
tools. Internal or generated output has no exemption and must not introduce a
parallel design system or review standard.
Every HTML artifact carries `apps/web/public/brand/Jovie-Logo-Icon-White.svg`, faded above the first line or in a top corner, never top center.
Every skeleton loader fades from full strength at the top to nearly gone at the bottom, built into the shared loader and following however many rows show.
Left-aligned words put their actions on the right. The phone profile is the exception: its two buttons fill the row, one at each edge.
On any row with Approve, Reject or Undo, those buttons are the last thing on the right. Hide the date, service icons, chips, progress and people on that row; keep the picture, the title and one short line that says what is decided and whether it is due today. Rows with no buttons keep their right-hand columns.
The logo only ever turns clockwise, as if it has a tail. A handover to or from a cover is one quarter turn of about 250 ms, ease-out, no bounce; it never unwinds, and what arrives lands upright. Syncing turns without stopping, tail behind. Reduced motion only fades.

Use the [interface rule table](../../docs/design-system/interface-rules.md) for source attribution, local decisions, and lint ownership.

## Entity identity

Follow [the founder-locked entity identity contract](../../docs/design-system/entity-identity.md): circular people, square uncropped releases, calendar events. Reuse shared media/fallback/verification owners; choose supported density and layout variants. Provider connection is not Jovie verification. The executable invariant projects from `canon/invariants.jsonl`, and the current [consumer audit](../../docs/design-system/entity-identity.md) names the owners.

## Interaction Quality Contract

Jovie is a focused work surface. Every feature must make its frequent work feel
direct, quiet, and predictable for a power user without making keyboard use or
accessibility a cleanup task. This contract governs behavior, not a visual
redesign, and inherits the canonical components, tokens, and platform
conventions in `DESIGN.md` and the frontend skill.

### Feature Definition Gate

Before implementation, write the following in the feature plan, issue, or PR
description for every user-facing behavior change:

1. **Primary task and direct action:** what the user is trying to finish, the
   visible control that starts it, and the observable outcome. A frequent action
   normally completes end-to-end within two deliberate activations, and in one
   when the input is already complete. Starting and finishing a capture may use
   the two-activation budget. Three or more requires one named exception:
   review, safety, ambiguity, irreversible impact, or recovery. The exception
   reason must be visible or documented and covered by an executable interaction
   contract or focused behavior test when the surface has a test substrate.
2. **Context contract:** what focus, selection, text/caret, scroll position,
   and open context remain stable, and the explicit user action that may change
   each one.
3. **State contract:** idle, pending, empty, success, error, and offline or
   recovery states when the feature can reach them. Name the user-visible
   status and the next recovery action for each failure state.
4. **Input matrix:** the pointer/touch path, keyboard path where the platform
   has a hardware keyboard, and screen-reader/text-scaling/reduced-motion
  behavior. iOS uses native input and accessibility conventions; web and Mac
  may add power-user shortcuts. Semantic and behavioral parity matter, not
  identical pixels or bindings. Choosing native vs web vs Electron for a
  surface follows
  [ENGINEERING.md](../../canon/ENGINEERING.md#native--web--electron-boundary),
  not pixel parity alone.

Do not hide a primary action behind hover, a gesture, a magic shortcut, or a
second surface when a direct visible control fits. Touch and pointer controls
remain available even when a keyboard accelerator is useful.

Follow [tooltip eligibility and input](../../DESIGN.md#tooltip-eligibility-and-input):
measure title clipping, preserve mouse/keyboard hints on hybrids, let touch
activate immediately, and retain rail-owned interactive portals until dismissal.

### Input, Shortcuts, and Discoverability

- Prefer semantic native controls. Use ARIA composite roles only when the
  interaction actually implements that pattern. For example, a filter toolbar
  uses pressed buttons and toolbar navigation, while tabs require tab/panel
  semantics and conventional arrow-key behavior.
- Every interactive control has an accessible name, visible focus treatment,
  and native keyboard activation. Custom keyboard handling must not steal
  Enter, Space, Escape, arrows, typing, or assistive-technology behavior from
  a focused child control or editable field.
- Add a keyboard accelerator only when it removes repeated work. Use a stable
  platform convention where one exists, scope it to its surface, preserve
  browser/OS shortcuts and text editing, and provide a visible or documented
  discovery path. Global web/Mac shortcuts belong in the canonical keyboard
  registry and shortcuts sheet, with a tested handler and collision check.
- Gesture input accelerates a direct action; it never becomes the only way to
  perform it. Keep an equivalent touch-safe visible control.

### Focus, Selection, and Stability

- A user-triggered update keeps focus on the initiating control when it still
  exists. If it is removed, move focus to the next logical actionable item,
  the updated result, or the originating control group, never silently to
  `body`.
- Preserve selection, caret, scroll position, filters, and surrounding context
  through refreshes, optimistic updates, and recoverable errors unless a named
  navigation or disclosure action intentionally changes them.
- Use roving focus only for a true composite control and test its arrow/Home/End
  behavior. Do not turn ordinary link or button collections into custom
  keyboard widgets without a user benefit.
- Follow the mandatory layout-shift contract below. Pending, success, error,
  and recovery feedback must not shift unrelated content or move a target away
  from the user's pointer or focus.

### Feedback, Recovery, and Performance

- A direct action gets immediate local acknowledgement: a controlled pending
  state, stable status slot, or canonical toast as appropriate. Do not leave a
  user guessing whether an action registered.
- Errors explain what failed in user terms and leave the failed work, input,
  and recovery path available whenever it is safe to retry. Offline/degraded
  states say what remains available and how to recover; never silently discard
  user input.
- Reuse canonical loading, empty, error, toast, dialog, and motion primitives.
  Feedback may change semantic content but must preserve stable geometry unless
  the user explicitly opened, closed, navigated, or disclosed it.
- Treat interaction latency as a product behavior. Do not invent a generic
  millisecond target; use the route's existing performance budget or record a
  same-method before/after measurement. Preserve the equivalent non-motion
  outcome under reduced motion.

### Inclusion and Component Ownership

- Web targets WCAG 2.2 AA. Test semantic names/roles, keyboard operation,
  focus order, contrast, non-color state cues, text zoom, and touch targets.
  Test native accessibility, Dynamic Type, and input conventions on iOS.
  A 44px touch target is the **hit container**, not a larger visible control:
  keep the visual size (`h-7` / `h-8` / `h-9` / icon) and expand the
  invisible target (`before:absolute before:h-11 before:min-w-11`, see
  `packages/ui/atoms/button.tsx`). Do not bump the control to `h-11` to
  satisfy the lint.
- Respect user text scaling and reduced-motion preferences. Never encode status
  in color alone, rely on hover alone, or require precise pointer movement.
- Reuse the canonical component family before composing a new control. A
  shared correction belongs in its owner; a feature-specific interaction stays
  local only when its behavior cannot be expressed by that owner.

### Evidence and Enforcement Matrix

Use the real check that can prove the rule. A green static check is not a claim
that unautomatable behavior was manually verified.

| Rule | Automated evidence when applicable | Manual/device or design-review evidence |
|---|---|---|
| Component ownership and changed interaction behavior | `pnpm component-ship-gate` requires a changed shared component's real test and story plus fail-closed rendered certification receipts; focused Vitest asserts the user-visible transition for shared and feature components | Confirm the component belongs to the existing family, not a fork |
| Semantic controls, names, and keyboard behavior | Focused Testing Library/Playwright behavior tests, `apps/web/tests/utils/a11y.ts`, and `pnpm --filter @jovie/web run a11y:ci` for affected routes | Screen-reader reading/order and hardware-keyboard pass |
| Contrast and touch alternatives | `pnpm --filter @jovie/web run lint:contrast-ratchet` and `pnpm --filter @jovie/web run lint:touch-target` | Touch target usability at device scale and non-color cue review |
| UI-feel properties (tabular numerals, heading balance, 40px hit-area floor, concentric radii) | `pnpm --filter @jovie/web run lint:ui-feel` — repo-wide ratchet of the `@jovie/ui-feel` ESLint checks against `apps/web/ui-feel-ratchet.baseline.json`; fix violations then rerun with `-- --update` and commit the lower baseline | Judgment calls the heuristics cannot see (whether a numeral actually changes, whether a small visible control has an adequate invisible hit container) |
| Focus, selection, layout, and state retention | Focus assertions plus the applicable Playwright bounding-box, visual, or layout-stability test | Real browser checks for scroll/caret/selection and unexpected movement |
| Loading, error, offline, recovery, and reduced motion | Focused tests for every changed deterministic state; existing visual/performance route checks where configured | Failure/retry, offline/degraded, text scaling, and reduced-motion pass on the target platform |
| Interaction responsiveness | Existing route performance budget or `pnpm --filter @jovie/web run perf:interactions` when the surface is in scope | Same-method before/after receipt when no route budget exists |

Every UI or interaction PR records the exact focused commands and the manual
evidence still required in the PR template. Do not claim comprehensive
accessibility, device, performance, or release proof from an import test, a
single screenshot, or CI alone.

## Component Architecture

Components follow atomic design with feature-based grouping:

```
packages/ui/atoms/          → Pure design system (Radix + CVA, NO Next.js/app imports)
apps/web/components/
├── atoms/                  → App-level atoms (may use Next.js, hooks)
├── molecules/              → Composed atoms
├── organisms/              → Complex shared widgets (includes table/ subsystem)
├── features/               → Feature modules (dashboard, admin, home, auth, etc.)
│   └── {feature}/          → May have internal atoms/molecules/organisms
├── providers/              → Context providers
├── hooks/                  → Shared hooks
├── site/                   → Site chrome
├── seo/                    → SEO components
└── effects/                → Visual effects
```

**Dependency direction (strictly enforced via eslint-plugin-boundaries):**

| Layer | Can import from |
|-------|----------------|
| `@jovie/ui` | React, Radix, CVA, Tailwind only |
| `atoms/` | `@jovie/ui` |
| `molecules/` | `atoms/`, `@jovie/ui` |
| `organisms/` | `molecules/`, `atoms/`, `@jovie/ui` |
| `features/{x}/` | `organisms/`, `molecules/`, `atoms/`, `@jovie/ui`, own internals |

**Forbidden imports:**
- `atoms/` must NOT import from `molecules/` or `organisms/`
- `molecules/` must NOT import from `organisms/`
- `features/{x}/` must NOT import from `features/{y}/` — if a component is needed by 2+ features, **promote it** to the shared `atoms/`, `molecules/`, or `organisms/` layer

**Token reference style:** Use Tailwind-named utilities (`text-primary-token`, `bg-surface-1`, `border-subtle`), NOT CSS variable arbitrary values (`text-(--linear-text-primary)`). Arbitrary Tailwind values (`w-[327px]`, `text-[#fff]`) are tracked by shrink-only ratchets — the count may only go DOWN. Shared UI foundation: `packages/ui` via `pnpm design:shared-ui-visual-arbitrary:check`. Broader web surfaces: `apps/web/tests/unit/design-system/arbitrary-values-ratchet.test.ts`. Converge to tokens; never add new arbitrary values.

**Server-import isolation:** `apps/web/components/{atoms,molecules,organisms}` are shared presentation layers that must bundle for the browser. Files in these layers must not import server-only specifiers (`server-only`, `@/lib/auth/better-auth`, `drizzle-orm`, `@/lib/db/*`, `next/headers`, `/actions` modules, etc.) or contain `'use server'`. Violations are tracked by a drift ratchet (`apps/web/tests/unit/design-system/server-imports-ratchet.test.ts`) — the count may only go DOWN. Move server dependencies to a feature wrapper or API route.

## New Component Pattern

| Type | Location | When to use |
|------|----------|-------------|
| Design system atom | `packages/ui/atoms/MyComponent.tsx` | Pure UI, no Next.js/app imports |
| App atom | `apps/web/components/atoms/MyComponent.tsx` | Small, reusable, may use Next.js hooks |
| Molecule | `apps/web/components/molecules/MyComponent.tsx` | Composes 2+ atoms |
| Organism | `apps/web/components/organisms/{feature}/MyComponent.tsx` | Complex shared widget |
| Feature component | `apps/web/components/features/{feature}/MyComponent.tsx` | Feature-specific, can have internal atoms/molecules |

```typescript
'use client'; // ONLY if using hooks (useState, useEffect, etc.) — omit for server components

import type { ReactNode } from 'react';

interface MyComponentProps {
  readonly title: string;        // Every prop MUST be readonly
  readonly children?: ReactNode;
  readonly onAction?: () => void;
}

export function MyComponent({ title, children, onAction }: MyComponentProps) {
  return <div>{title}{children}</div>;
}
```

## Styling

- Tailwind utility classes only (no custom CSS unless necessary)
- Follow existing design tokens in `tailwind.config.ts`
- Mobile-first responsive design

### Card intent: no extra carding

A card is any box that sets content apart with its own fill, border or shadow. The default is no card: content sits flat on its surface and is grouped by space and type. A divider appears only when truly needed, and it fades out at both ends ([taste sheet](../../docs/design-system/TASTE.md) rule 13); existing hairlines are the baseline, so add none. A card is allowed only when the box says something true about the object inside it. The five allowed intents:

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

Enforcement:

- Card primitives (`Card`, `ContentSurfaceCard`, `DrawerSurfaceCard`) take an `intent` prop typed as `CardIntent` (the five intents above). Set it on every card you add or touch; it renders as `data-card-intent`.
- `node scripts/invariants/card-intent-ratchet.mjs` (wired into `pnpm invariants:check`) counts card-primitive usages without an `intent` against `scripts/invariants/card-intent-ratchet.baseline.json`. The count may only go down: add an intent or remove the card, and run the script with `--write` to lock the lower floor. Never raise the baseline.
- The same script fails if any empty, loading or error-state component (a file named `*Empty*`, `*Loading*`, `*Skeleton*`, `*Error*`, or a route `loading.tsx` / `error.tsx`) renders a card primitive, with or without an intent. Those states have no baseline: they are always flat.
- Tests for empty, loading and error states assert flatness with `expectFlatState` from `apps/web/tests/utils/flat-state.ts`.

### Surface Elevation Rules (Card/Background Consistency)

The main content area (`<main>`) uses `bg-(--app-shell-content-surface)`, the shell-owned canvas tone. In dark mode it must stay distinct from both recessed wells (`bg-surface-0`) and shared cards (`bg-surface-1`).

**Allowed patterns:**
- A card that passes the intent test above, on the app-shell canvas parent → `bg-surface-1`
- Recessed/"well" element for an input or code block → `bg-surface-0`. Empty, loading and error states are never wells: they sit flat
- Sticky shell chrome (toolbars, table headers, shell frame) → `bg-(--app-shell-content-surface)`
- Card with elevation → `Card` component as-is (has `bg-surface-1 border border-subtle shadow-card`)
- A card inside a card is banned (see "Card intent"); the inner element is flat. A recessed well for an input is not a card
- Table/workspace routes → consume the shell-owned canvas by default. A nested bordered `LINEAR_SURFACE.contentContainer` canvas is allowed only when the screen declares `canvasOwner: 'screen'` in the app-screen canvas manifest (`apps/web/data/appScreens/canvas.ts`); undeclared nested canvases are rejected by the canvas-ownership guardrail

**Banned patterns (will cause invisible cards):**
- `bg-(--app-shell-content-surface)` on card-like elements inside the shell unless the element is shell chrome (toolbar/header/frame)
- Undeclared canvas-sized surfaces nested inside the shell canvas (for example, a second `LINEAR_SURFACE.contentContainer` without an app-screen canvas-manifest exception)
- `bg-surface-1` on elements inside a `surface-1` parent WITHOUT border+shadow — same color on same color
- `bg-surface-1/XX` (semi-transparent) — low opacity surface-1 on surface-1 parent is nearly invisible
- `Card className='border-0 shadow-none'` — strips all elevation from a surface-1 card, making it invisible on surface-1 parent
- `bg-surface-0/XX` (semi-transparent) — use solid `bg-surface-0` instead
- Card-within-card nesting (e.g., `DrawerSurfaceCard variant='card'` inside another card) — use `variant='flat'` for inner elements
- A card of any kind in an empty, loading or error state, or around a section, form, chart, stat or table to give it structure (see "Card intent")

**Quick test:** If removing the element would cause no visual change, it's an elevation bug.

### Color & Accent Discipline

`DESIGN.md` is canonical for tokens. Long form with tables and rationale:
[DETAILS.md, accent rotation rule](../../docs/design-system/DETAILS.md).

**How this applies (founder, Dec 5 2026).** These are ship-time rules: an
editorial lint on code and PR screenshots, not a creative constraint. "Don't
block creative, but obviously you can't ship." Don't copy them into Pen briefs,
art-direction prompts or generation loops. When one fails, fix it at its source
(the token, the component or the Pen master) and rebuild the screen; never
grade the finished output with filters, blends or overrides (ASR-058, FS-010).

**Framing (founder, Nov 22 2026).** Be very Apple in our color approach. The
picture is the iPod nano lineup, set at night:

- A near-black neutral canvas does the work.
- Color shows up only as a row of equal-weight, saturated peers, like the nano
  lineup, glowing against the dark.
- Functional color is Apple-sparing: one tint per context. Green and red keep
  success and failure. Nothing relies on color alone.

**Mood.** A monochrome editorial world: high-contrast greys, black and white.
Color appears only as light: thin hairline strokes, rings and small precise
points, at most a soft .12 tint. Hues are vivid but used lean and sharp, like a
downtown fashion editorial, never lush, glossy, rounded or toy-like. One equal
color per item, with Apple-like restraint. Color is high-fashion and premium:
saturated but refined, never primary-colored or cartoonish.

#### Accent pack

1. **Pack only.** Accents come from the six-color pack in
   [ZiaWI](../../apps/web/design/ziawi-color-sot.json) plus neutrals.
   Aqua, gold and flare are aliases. No Tailwind
   palette colors, `--geist-*` variables or raw accent-like hex or rgb in
   components.
2. **Neutrals dominate.** Greys, black and white make up most of every screen.
   Accents are small in area. No single accent carries more visual weight than
   its peers: same tint strength and size per item. No accent is a full-bleed
   page or hero fill.
3. **Light, not paint.** An accent shows up as light: an edge, ring, glow or a
   mark in a chart. Never text, a fill (soft tints included) or an icon tint. Text and CTAs stay neutral,
   except the focus/link ion.
4. **One accent per section; rotate only to encode.** A section gets one
   accent. Rotate accents across items only when each color encodes a distinct
   series or value: six progress bars for five companies each with a
   benchmark, metrics where each value has its own color, or chart marks where
   only the marks rotate and the rest stays black and white. When one item is
   highlighted among peers (three pricing cards with one picked), only that
   item gets the one accent; never rotate colors to decorate peers. One item
   never carries two colors (Tim, 2026-12-14).
5. **Fixed order: ion, ultra, pulse.** Accents are blue, purple and pink only
   (Tim, 2026-12-05: 90%+ of every frame grayscale or blue, purple, pink).
   Orange, mint and red are never accents. A rotation list equals this order
   or a prefix of it, wrapping so two adjacent items never share an accent.
6. **Green, amber and red mean status.** They appear only as real success,
   warning and error status, beside a word or icon, at any set size; never as
   decoration or a series color ([taste sheet](../../docs/design-system/TASTE.md)
   rule 7). The legacy `GREEN_RED_MIN_SET` pool is being removed. Status
   components are exempt by role (status props, variants), not by path. Use `getRotationAccent(index, setSize)` from
   `apps/web/lib/ui/accent-palette.ts` for dynamic sets.
7. **No two-tone gradients, anywhere.** A gradient, shader or background uses
   one accent and shades of that hue, peaking at the exact token value. An
   accent glow sits off-centre as a lit wedge, never a centred spot (Tim,
   2026-12-14).
8. **Image anchor.** A card carrying album art, release artwork or a photo
   picks the accent that complements the image by color theory and anchors the
   rotation; the next item cannot reuse it. Lower OKLCH chroma only (never
   lightness or hue) for contrast, and more strongly behind art.
9. The focus/link ion never rotates. CTAs stay neutral high-contrast pills.
   Color never carries status alone.

**Enforcement.** `scripts/invariants/art-direction/accent-pack.mjs`, run by
`pnpm invariants:check` and the art-direction lane, with a shrink-only baseline
in `accent-pack.baseline.json` and thresholds in `accent-pack-config.mjs`:
(a) off-pack color, (b) two-tone gradient, (c) rotation order and adjacency,
(d) one accent per item or section, (e) green and red minimum set,
(f) equal weight across peers, (g) solid accent fills on containers. Rules
(d) to (g) are heuristics: they read the token stream, allow indexed rotations
and data-viz paths (the allowlist lives in the config), and keep every finding
reviewable. Do not add ids to the baseline; fix the code or shrink it.
`pnpm design:accent-pack:inventory` prints the ranked sweep.

For Jovie-owned intentionally art-directed/generated brand imagery, use
Scene Palette v1 from `apps/web/data/marketing/imageColorPolicy.ts`. The
softened scene references are for set design, light, material, wardrobe, and
prompt contracts only; they do not replace the shipped Noir Ion UI anchors.

Marketing page sections and those images follow
[Imagery and color](../../canon/MARKETING.md#imagery-and-color). One primary
color per image, never mixed. Each section gets exactly one accent, chosen
per section and image from [Scene Palette v1](../../apps/web/data/marketing/imageColorPolicy.ts): Ion, Ultra, or Pulse,
never blended. A gradient's key color is that accent hue; other tones are
only neutral black falloff. Fades and light reveals in images are strongly asymmetric:
a lit wedge, and the rest to black. Separator lines and edge lights differ: they
fade out at both ends (ASR-051). Image-generation prompt templates name
the single hue and forbid secondary hues. Orange as a scene or cue color, and
a literal triad, stay forbidden. The item rotation above
does not apply to these marketing images or section accents. The prose
frontend skill (summer-config `skills/frontend-skill`) ranks itself below this
contract and carries none of these accent or imagery rules; this contract wins. Blocking source checks are
`scripts/invariants/art-direction/accent.mjs` and `hue.mjs`; they ratchet
source violations without certifying generated pixels or prompt compliance.

### Do not fuck with art (founder-locked 2026-08-13)

Hard product and marketing rules from `DESIGN.md`. Not aesthetic taste.
`DESIGN.md` is authority.

1. Never crop album art. Respect the square. `object-fit: contain`, not `cover`.
2. Do not fuck with art. No gradient, overlay, play button, or chrome on album art, merch, or a face. Never cover a face or a person.
3. Only acceptable control on art: optional mostly-transparent glass play/pause. Nothing else.
4. Border radius scales down as the asset gets smaller. Hard radii break printed borders (Never Say A Word).
5. Profile/avatar: no overlay except an approved tiny verification badge on an approved avatar component.
6. Press photo: designed one-sheet ok only if it does not cover a face.
7. Ad/marketing scale is not web scale. Pills and type can go larger.

### Locked Marketing Geometry and Review

- Marketing controls are visibly 32px high inside a 44px minimum target,
  except the header CTA pill: 18px on the wordmark x-height band (Tim,
  2026-12-05 05:37Z: "the cta button needs to match it as one continuous bar for
  the most optical weight minus the j"). The 44px target stays.
- The logo is the name alone: its o is the mark. The mark alone is for app
  icons and spots too tight for the name. Never both side by side (Tim,
  2026-12-23, JOV-17949).
- The header wordmark is 24px, with no reveal or motion, and shares the control alignment. The standalone O mark stays 32px. Tokens: `--mk-wordmark-height`, `--mk-header-height` (64px).
- Decorative icons and emoji have no border, ring, circle, or badge container.
- Reuse one canonical component family; encode supported states as variants and
  consume instances. Do not create route-local masters.
- Founder review contains only canonical masters and intentional variants. Put
  receipts, duplicates, mappings, and process copy in operator artifacts.
- Ship UI from invariants + constraints → code
  (`docs/design-system/INVARIANTS_TO_CODE.md`, DESIGN.md). Pen is optional:
  when a binding exists, `pnpm design:pen-refs` loads stills for parity;
  `pnpm design:pen-diff` enforces match on bound routes. No lock is not a
  blocker for invariant-first code — record drift or a lock request separately.
  Figma is supporting only: `pnpm design:tokens-export` writes
  Figma variables to `docs/design/figma/` from code tokens (see
  `docs/design/FIGMA_VARIABLES.md`); never edit them by hand, and never use a
  Figma frame as a gate or implementation reference. Unmapped Pen nodes stay
  proposal until source identity, save/readback, and persistence contracts
  pass. Visual similarity is not source backing. Paper is scratch/reference.
- Marketing pages share one spine and one type ramp: sections use
  `ArtistProfileSectionShell`, heroes use `.ap-section-container`, and type
  uses `.marketing-type-display` / `-section` / `-lede`.
- Marketing plan prices render only through `MarketingOfferSummary` or
  `getPublicPriceClaim` from offer truth; never type a price into copy.
- Marketing images and cards use a radius token. The wide cinematic corner
  is `.marketing-rounded-frame` (`--system-b-radius-panel` / `--radius-3xl`).
  Exempt only the full-bleed hero start (it rounds as it zooms out), logos,
  icons, SVG marks, and already-round avatars. See MKT-D17.
- Marketing and public pages have one boxed width (`.public-container`, via
  `MarketingContainer` or `Container`) and one full-bleed override (`bleed`).
  Header, hero, sections and footer share it. No other page `max-w-*`, no
  container padding of your own. See MKT-D18.

### No Duplicate Page Titles (Breadcrumb + Toolbar)

The `DashboardHeader` breadcrumb already renders the page name prominently. Do NOT repeat the page name in `PageToolbar start={}`. The toolbar should only contain contextual metadata (counts, status) and action buttons.

**Allowed:** `<PageToolbar start={<span>3 matched platforms</span>} end={<ActionButton />} />`
**Banned:** `<PageToolbar start={<span>Earnings</span>} />` — duplicates the breadcrumb

A `PageToolbar` may contain **at most one primary pill CTA**, and that primary
action belongs in `end={}`. The canonical `Button` is pill-shaped and defaults
to `variant='primary'`, so an omitted variant counts as primary. Filters,
display controls, navigation, cancel, and overflow actions must use secondary,
tertiary, ghost, or `PageToolbarActionButton` treatment.

### Tables and lists (Linear parity)

Measured against Linear's list (40-44px rows, 13px medium titles, tertiary meta, dot-or-icon status, hairline label pills, no row numbers, no empty columns).

- Row height: user-facing rows are at least 40px (`rowMode='compact'`, single line) and 44px (`list`) or taller for two-line content. `dense` (32px) is for admin/debug tools only. `table-density-contract.test.tsx` ratchets `dense`/`rowHeight={32}` call sites down to 0.
- Type: primary cell text is `system-b-table-primary-text` (13px) `font-medium text-primary-token`; secondary and meta text is `text-app` (12px) `text-tertiary-token`. Row-mode custom properties own row height; cells set horizontal padding only.
- Status is quiet: a dot or icon plus text (`StatusCell`), never a filled pill. Pills are for labels and tags only: hairline, no fill, at most 20px tall (`TableBadge`). Keep semantic color on the dot/icon/text.
- No row-number column on user-facing tables. `rowNumber` is for admin/debug tables only.
- No empty columns: set `meta.hideWhenEmpty` (optionally `meta.hasValue`) and UnifiedTable hides the column while no loaded row has a value.
- Data marks (meters, bars) keep at least 3:1 against the row in both themes; inactive marks stay visibly distinct from the background.
- Every row has an identifying primary label (name, then email or handle, then a descriptor from existing fields). A bare "Visitor" is not a label.
- No banner cards above tables. An empty, waiting or loading status draws nothing; a populated one is a flat one-line row (no border, fill or radius).
- Table cells compose the kit in `organisms/table/cells` (`StatusCell`, `MeterCell`, `IdentityCell`, `RelativeTimeCell`). A surface-specific cell may map data to a kit cell but must not set its own typography, color or spacing.

### One Workspace Left Seam

Authenticated workspace primitives use the canonical `px-3` seam for the
header/breadcrumb, `PageToolbar`, table/list header cells, first-column cells,
and status/footer rows. Do not recreate the seam with `px-3.5` or route-local
padding. Optional selection columns may occupy their own reserved track, but
the primary content column must return to the shared seam when that track is
absent.

### No dead ends (JOV-INV-046)

- Every control you render must work in the current runtime. Decide with a capability check (`isDesktopApp`, speech/mic support, entitlement) and render nothing when it fails.
- Banned UI: "not available", "unavailable", "not supported", "coming soon", "check back", "use X instead", "only available on Y"; `disabled` with no reason (`title`, `disabledReason`, `aria-describedby`); empty or no-op handlers; `href="#"`; links to routes that do not exist.
- Allowed: permission or entitlement prompts that lead to a working path (Allow microphone, a real checkout) and transient errors that offer retry. Mark a deliberate exception with a `dead-end-ok: <reason>` comment on the same or previous line.
- `pnpm design:no-dead-ends:check` fails on new violations; grandfathered ones live in `packages/copy/dead-ends.baseline.json` and only shrink (`pnpm design:no-dead-ends:update` locks a shrink). If a dead end can still reach a user, call `trackDeadEndShown(surface, reason)` so Summer can find it.

## Taste Rules (Hard Invariants)

### No ICP-specific language on general pages

- Homepage, pricing, about, brand, and other general marketing routes stay generic. Jovie is an identity product for any creator.
- Do not write segment copy there: music, artist, musician, DJ, producer, label, founder, investor, fan, author, or a creator-type niche. “Creator” is the generic word.
- Dedicated audience routes may use that language. The allowlist is `scripts/invariants/icp-language/config.json`.
- The company line “Be found. Be understood.” is locked. The homepage H1 is “Make your work easy to find.” (Tim, 2026-11-29).
- The homepage is never an audience route (Tim, 2026-11-29: “repeatedly i have insisted the homepage be icp agnoistic”). Never exempt a homepage file, and never propose music- or segment-specific homepage copy, headline options included.
- `scripts/invariants/icp-language/check.mjs` is a blocking PR Ready check. Existing hits are a shrink-only baseline. See MKT-D16 in `docs/marketing/DESIGN_INVARIANTS.md`.
- In-app surfaces apply the same rule per creator type (JOV-9679). Segment-specific advice, features and notifications live in the tagged registry `apps/web/lib/creator/segment-registry.ts`. `scripts/invariants/segment-language/check.mjs` ratchets untagged music words in in-app string literals (shrink-only). An unknown segment gets neutral language.

### Quiet Surfaces: Hard Bans (founder, 2026-10-28)

- **No bordered or filled containers around icons or emoji.** Show the bare icon at the right size and colour token, aligned to the text grid. `IconBadge`, `IconTile` and `IconGlyphFrame` are retired. `apps/web/scripts/lint-design-noise.mjs` (`icon-tile`) ratchets existing debt; new sites fail.
- **Cards carry at most title + body + one optional bare visual.** Labels that restate structure ("Step 1", "Feature") are never visible text. Order comes from an `<ol>`; keep the count `sr-only`. No visible step numbers, oversized numerals included (critic rubric `step-n`).
- **One email-capture control: `InlineSubscribe`** (`@jovie/ui/atoms/inline-subscribe`, built on `CompositeField`). One short title, one attached field and button, at most one microcopy line. No visible label (aria-label), no subtitle, no helper that restates the title or CTA.
- **A primary button is never grey-disabled by field validity.** Validate on submit. Disable only for a genuinely unavailable service.
- **Composite fields (prefix/suffix, search pill, composer) use `CompositeField`**, which owns the radius-following focus ring. Never a raw `outline`/`ring-0` on the inner input (`lint-composite-field.mjs`).
- Rendered counterpart: `tests/e2e/marketing-noise-budget.spec.ts` (text-layer budget, icon tiles, "Step N") with deliberate-red cases for the vision critic.
- **Imagery and hero frames pass the taste critic before done** (`scripts/vision/taste-critic.mjs`, any agent: [TASTE_LIBRARY](../../docs/design-system/TASTE_LIBRARY.md#retrieval-critic)). A `kill` or `fix` is fixed at the source, never shipped.

### Email: One Layout, One Button (JOV-17955)

- Every email builder composes `apps/web/lib/email/layout.ts` (`renderEmailLayout` plus its helpers). No builder writes its own HTML chrome, inline styles or colours; `apps/web/lib/email/theme.ts` picks every colour from the canonical design tokens (`apps/web/design/tokens.json`), so no email file holds a hex literal.
- One sentence-case heading, one pill button (black on light, white on dark), quiet footer. Fan email uses `sender: { kind: 'artist' }`, which adds the single "Powered by Jovie" line.
- Guard: `apps/web/tests/unit/lib/email/email-layout-guard.test.ts`. A new builder joins the case list in that test with a demo-artist build.

### Copy Is the Message, Never the Brief

Reject AI instructions, editing rules, and unfinished text in every user-visible string, including metadata, accessibility labels, emails, errors, empty states, and demos. Use the copy system.
Run `node scripts/invariants/copy-leak/check.mjs` before review: it blocks PR Ready and merge groups. Fix real leaks; its baseline only shrinks.
Exact exceptions in `scripts/invariants/copy-leak/config.json` require reasons.

### No Emoji in UI — Use Icons

- **NEVER** use emoji characters in component markup, mock data, or UI strings.
- Emoji looks cheap and undesigned — always use proper SVG icons instead.
- For decorative indicators, use small SVG icon components (Lucide icons or inline SVGs).
- Applies to marketing pages, dashboards, mockups, and all user-facing surfaces.

### Icon and Text Alignment

- **Geometric centering is the default** for icon-and-text pairs and icon controls. Lucide and arbitrary web SVGs do not provide a guaranteed typographic baseline.
- Use **baseline alignment only when both paired assets expose compatible, meaningful baselines**. System symbols with baseline metadata are the exception, not a reason to baseline-align arbitrary SVGs.
- A **1–2px optical correction** is allowed only after screenshot evidence across the affected sizes and both themes. It must live in the shared primitive, helper, or token that owns the pair.
- Never add an optical correction as a call-site margin or translate utility. It must be static, preserve layout and hit-target geometry, and must not appear on hover.

### Text Casing Rules

- All user-facing text must follow `DESIGN.md` casing rules.
- **Title Case** for labels, buttons, badges, column headers, nav items.
- **Sentence case** for headings (app H1-H4, section and dialog titles; Tim, 2026-12-14), body text, descriptions, tooltips, toasts.
- **Marketing surfaces** use sentence case for headlines, section headings and CTA labels (`docs/design-system/DETAILS.md` casing table, `docs/marketing/AGENT_GUIDE.md`). The Title Case lines above are for app UI.
- Never lowercase the first word of a visible label or heading.
- Use `capitalizeFirst()` from `apps/web/lib/utils/string-utils.ts` for dynamic data from the database.

### Line Break Quality

- Hero headlines, subheads, section leads, card titles, CTA labels, and nav items must be checked for orphaned final lines on desktop, tablet, and mobile.
- A single word on the last line is a design bug. Fix it with `text-wrap: balance`, a better `max-width`, nonbreaking phrase groups, or a copy edit.
- Do not add hard `<br>` tags unless the break is a natural phrase boundary and has been verified at responsive widths.
- Browser QA for marketing sections must include a visual scan for awkward wraps, clipped text, and lines that feel visually unbalanced.

### Subtraction Principle (Tim White Canon)

- UI cleanup must follow the subtraction principle: remove before adding.
- Before building a child component, open the parent container file and list what chrome (title, header, card surface, borders) it already renders — then omit those from the child.
- When a screen feels messy, agents should first look for duplicated labels, redundant helper text, nested containers, extra borders, repeated actions, and unnecessary variants.
- Prefer one clear heading, one clear action cluster, and one clear surface hierarchy instead of layering multiple decorative cues.
- If an existing label, icon, placeholder, or layout already communicates the action, remove the extra explanatory UI around it.
- Agents should not "solve" weak hierarchy by adding more badges, more cards, more copy, or more controls unless subtraction has clearly failed.
- During refactors and polish passes, explicitly audit for what can be deleted, merged, flattened, or simplified before introducing anything new.

### No AI-Slop Product UI

The machine-readable rule list is `docs/design-system/anti-slop-rules.json` (ASR ids; `node scripts/anti-slop/run.mjs list`). Run `node scripts/anti-slop/run.mjs check --files <paths>` before showing UI. Agent-first default for app and admin: ASR-031. Redundant chrome: ASR-035. Eyebrows: ASR-022.

- Jovie product UI must feel closer to Linear than generic AI-generated dashboards: compact, quiet, precise, and premium.
- Default to small typography, restrained weight changes, and clean spacing before adding decorative treatment.
- Do **NOT** use all-caps labels, eyebrow text, or section headers as a default styling move; use normal Title Case labels unless an existing canonical pattern explicitly calls for something else.
- For marketing sections, the default composition, eyebrow rules, above-the-fold contract, AI-mockup bans, and fake-proof/founder-first bans are now owned normatively by the marketing registry (`apps/web/data/marketing/`) — see `docs/marketing/AGENT_GUIDE.md`. The rules below are retained only where they apply to non-marketing UI.
- Do **NOT** wrap content in a Card when the parent surface (Sheet, Drawer, existing Card) already provides visual grouping; first solve hierarchy with spacing, alignment, type, and surface contrast.
- Nested decorative carding around a phone, screenshot, or demo is banned by default. If the visual already lives inside a phone, drawer, or screenshot, do not wrap it in extra floating cards just to make it feel designed.
- Borders are a supporting tool, not the main design language; if a border can be removed without losing meaning, remove it.
- Prefer one compact, well-set label and one clear body line over stacked label, headline, description, and chrome all saying the same thing.
- When revising a marketing layout and the direction is unclear, do not add explanatory copy or chrome as a hedge. The fallback is subtraction: headline, subhead, one visual.
- When implementing or revising UI, compare the result against this smell test: if it looks like a generic AI admin template, it is off-style and should be simplified.

### No Redundant Chrome (Container-Aware Design)

Before adding a title, header, card wrapper, or label to a component, **read the parent container** that will render it. Containers already provide chrome — do not duplicate it.

| Container | Chrome it provides | Do NOT add inside it |
|---|---|---|
| `EntitySidebarShell` | `DrawerHeader` via `title` prop | Card header or heading repeating the drawer title |
| `Sheet` / `Dialog` | `SheetHeader` / `DialogHeader` + title | Second heading or Card wrapping the body content |
| `Card` with `CardHeader` | `CardTitle` | Nested Card or redundant heading inside `CardContent` |
| `DrawerSurfaceCard` | Card surface + optional header | Do not nest another `Card` inside; use `variant='flat'` for inner elements |
| `DashboardHeader` breadcrumb | Page name | `PageToolbar start=` repeating the page name |
| `PageToolbar` | Contextual action cluster | More than one primary pill CTA, or the same CTA repeated in page content |
| `SidebarNavItem` | Shell nav row, icon, active, focus, collapsed, and density chrome | Bespoke link/button classes that recreate sidebar navigation chrome |

**Checklist (run before every UI component PR):**

1. **Read the mount point** — open the parent layout/page and identify what container renders your component. What title, header, and surface does it already provide?
2. **Grep for repeated text** — search the route tree for your title/label string. If the same label appears 3+ times on one screen, deduplicate.
3. **Check surface nesting** — if the parent is already a Card, Sheet, or `DrawerSurfaceCard`, do not wrap children in another Card. Use `variant='flat'` or plain `div`.
4. **One heading per visual section** — a section gets exactly one title. If the container already renders one, your component renders zero.
5. **One primary toolbar action** — a `PageToolbar` gets zero or one primary
   pill CTA. Demote every supporting action.

**SidebarNavItem invariant:** every authenticated-shell sidebar row—link or
button—must compose `SidebarNavItem` or its exported
`getSidebarNavRowClassName` and `getSidebarNavIconClassName` helpers. Active,
focus, collapsed, nested, and density chrome belong to that primitive. Do not
copy its class string or create route-specific sidebar row styling.

**Banned patterns:**
- `EntitySidebarShell title="X"` → child renders `<CardHeader><CardTitle>X</CardTitle></CardHeader>` (double title)
- `Sheet` body wrapped in `Card` when Sheet already provides the surface (redundant carding)
- Same CTA label (e.g., "Get notified") appearing in header, body, AND footer of one screen
- Two primary pill buttons inside one `PageToolbar`
- A shell navigation link or button with bespoke row/icon chrome instead of the `SidebarNavItem` primitive/helpers

This is the subtraction principle applied specifically to container boundaries. When in doubt, remove the inner chrome.

### No Decorative Hover Motion

- Hover states must not move layout or shift components without a product reason.
- Do **NOT** use `translate`, `scale`, lift-on-hover, or floating-card motion on buttons, cards, screenshots, auth surfaces, or marketing panels as a default polish move.
- Every clickable presses through the shared `press` utility (scale `--scale-press` and a slight darken on pointer down, spring release, darken only under reduced motion; disabled, static and busy never press). No ripple, no hardcoded press scale; see `motion.md` Press feedback.
- Menus, panels, drawers, and sidebars may use intentional `translate`/`scale` motion for open/close because the movement communicates spatial state.
- Prefer background-color, border-color, text-color, opacity, or shadow changes for hover feedback.
- If motion is necessary because the UI is directly manipulating something spatial, it must be intentional and clearly tied to that interaction.

### No Native Browser Dialogs

- **NEVER** use `alert(...)`, `confirm(...)`, or `prompt(...)` — bare or via `globalThis` / `window` / `self` — anywhere in production app code.
- Native dialogs are blocking, unstyled, and break design-system + a11y guarantees.
- The Biome rule `noRestrictedGlobals` (level: error) catches bare calls; `pnpm --filter web lint:no-native-dialogs` catches `globalThis.X` / `window.X` forms — both run in CI.
- Canonical replacements:
  - **Confirmations (irreversible actions)** → `<ConfirmDialog>` from `@/components/molecules/ConfirmDialog`
  - **Notifications / async errors** → `toast.error()` / `toast.success()` from `@/components/feedback` (canonical feedback system; never import `sonner` directly)
  - **Reversible actions** → optimistic update + undo-toast (pattern not yet codified — file a Linear ticket if you need this)
  - **One interrupt at a time** → toasts, sheets, OS push, and in-flow prompts (vlog, pairing, What’s New) share one bus. A feature may not ship its own stacked popup. See `docs/NOTIFICATION_GUIDELINES.md` → “One interrupt bus”.
- See `DESIGN.md` → "Confirmations & Destructive Actions" for the full decision rule and copy guidance.
- Storybook stories (`*.stories.tsx`) and CLI scripts (`apps/web/scripts/**`) are exempted via the Biome override; they may use `alert()` for handler-fired signals.

### Performance Must Not Replace Route UIs

- **NEVER** replace a route's component with a different layout/design as a performance optimization.
- Use code-splitting (`dynamic()`), skeleton states, `Suspense`, and progressive hydration to make the *same* design faster.
- Screenshot test: before and after a perf PR, the fully-loaded page must look identical.
- If a route needs a genuinely different UI, that is a product decision requiring explicit approval, not a perf side effect.

### Layout Shift Prevention — Mandatory for All Agents

Before touching **any** component or surface, an agent **must** explicitly enumerate every possible visual state it can render (loading, empty, error, partial data, success, authenticated vs anonymous, with/without banners/status lines/status text, mobile vs desktop, collapsed vs expanded, first-message vs ongoing, securing/awaiting vs ready, etc.).

For every state transition, prevent **unexpected or uninitiated layout instability** and geometry changes unrelated to the state transition the user requested. Preserve scroll position, focus, selection, caret position, and hit targets unless changing one is the explicit interaction result.

Geometry changes are valid when they are the **direct, local, and deterministic result** of an explicit disclosure or navigation action and remain inside the declared interaction boundary. A collapsed accordion answer must have no footprint; opening it may move the following rows in that disclosure flow by exactly the opened panel's height.

For an async, loading, error, or content change, reserve space or use an overlay when reflow is not the component's semantic behavior. Skeletons, fixed status slots, and stable media aspect ratios are appropriate for system-initiated changes, not for hiding the semantic expansion of a disclosure.

No unrelated siblings outside the disclosure flow may jump because of animation mechanics. Animate only paint- or compositor-safe properties; semantic geometry changes should resolve directly. Under reduced motion, resolve height immediately and remove nonessential motion.

Add or update tests (Playwright layout guards, visual regression snapshots, bounding-box assertions on key containers, CLS metrics, or stability specs) for any non-trivial state changes. CLS excludes shifts shortly after qualifying user input, so browser metrics do not replace source guards that prove the change is bounded, local, deterministic, and owned by the requested state transition.

This rule is non-negotiable and applies to **all product work** (including onboarding, chat, dashboards, marketing, and shell surfaces). Violations block design review and PR landing. See also `DESIGN.md` (visual stability section), `docs/TESTING_GUIDELINES.md` (risk-based visual QA), and `AGENTS.md` (verification).

### Global UI Components Render Once

Global UI elements must only render in root `app/layout.tsx`:
- Cookie banners
- Toast providers
- Modal providers
- Analytics scripts

**NEVER** render these in individual pages or nested layouts — causes duplicate overlapping UI elements. Nested layouts must not mount `CookieBannerSection`, `ToastProvider`, or other analytics/provider singletons directly.

## Marketing Pages Must Be Fully Static

- All marketing, blog, and legal pages **must be fully static** (`export const revalidate = false`): no `headers()`, `cookies()`, `fetch` with `no-store`, or per-request data/nonce in `app/(marketing)` and `app/(dynamic)/legal` pages/layouts.
- Any non-`false` `revalidate` value under `app/(marketing)` is a bug unless a human explicitly documents an exception in the PR.
- `app/layout.tsx` must not read per-request headers for marketing; theme init belongs in static `/public/theme-init.js` (no nonce).
- Middleware (`proxy.ts`) should only issue CSP nonces for app/protected/API paths. Marketing routes must not depend on nonce or geo headers for rendering.
- Homepage "See It In Action" must not hit the database during SSR; use static `FALLBACK_AVATARS` only.
- Marketing copy must not invent adoption metrics, customer counts, waitlist sizes, or traction claims. If a number is not verified and current, use non-quantified launch-stage copy instead.
- Blog and changelog pages must be fully static, reading content from filesystem at build time only.
- Cookie banner remains client-driven (localStorage + server cookie write) without server-provided `x-show-cookie-banner` headers.
- Structured data on marketing pages should be rendered without `biome-ignore`; use string children inside `<script type="application/ld+json">` and `safeJsonLdStringify()` whenever user-controlled content is involved.
- Public profiles (`/[username]`) use ISR (1h revalidate) for real-time updates, with cache tag invalidation for instant profile updates.

**Why:** Fully static marketing pages eliminate cold start 500 errors, reduce Vercel costs (no serverless invocations), and provide instant TTFB (<100ms from CDN).

## Marketing Screenshots

Marketing pages reference product screenshots through `apps/web/lib/screenshots/registry.ts` only — never via `<Image src="/product-screenshots/..." />` literals. Use `<MarketingScreenshot scenarioId>` or `<MarketingPhoneImage scenarioId>`. See `docs/CANONICAL_SURFACES.md` → "How to add a marketing screenshot". Do not build a parallel registry.

## Founder / Featured Creator Identity Must Be Canonical

- **NEVER** invent, substitute, or mix placeholder creator identities on the homepage or marketing demos when Tim White or a real featured creator from canonical data should be used.
- For Tim White specifically, agents must use the canonical homepage identity source instead of hardcoded fallback assets or guessed values.
- If Tim White appears in homepage mocks, use `TIM_WHITE_PROFILE` from `apps/web/lib/tim-white.ts` and `TIM_WHITE_SPOTIFY_ID` from `apps/web/lib/spotify/blacklist.ts`; do not duplicate or truncate the identifier.
- Calvin Harris demo fixtures must not include `Blessings`, Clementine Douglas, or any Tim White credit. Those names create an obvious founder-identity collision and must be treated as forbidden in Calvin demo content.
- When fixing one wrong Tim White reference, search for sibling homepage/demo references and fix all of them in the same pass.

**Why:** Using the wrong founder photo or wrong Spotify identity undermines trust in the product and makes the AI experience look careless.

## Artist Profiles Landing Page

When building or iterating on the Artist Profiles landing page:

- Keep the page premium and restrained.
- Prefer real product renders over invented UI.
- Do not use customization messaging, theme builders, or open-ended template language.
- Keep one big idea per section.
- Prefer fewer, stronger sections over more sections.
- Keep this page distinct from generic bio-link competitors and generic creator-site tools.
- Keep copy in data files, not inline JSX.
- Iterate section by section in browser instead of trying to style the whole page in one pass.
- Marketing fake-proof/founder-first rules are now owned normatively by the marketing registry (`apps/web/data/marketing/`) — see `docs/marketing/AGENT_GUIDE.md` (zero-proof path: proof/trust sections illegal without verified data).

## Lesson Guard References

- Register new Tailwind v4 utility tokens in `@theme` or `@theme inline` in
  `globals.css`; a CSS variable declared only in `:root` does not emit utilities.
- Marketing signup CTAs use `/signup`. Do not send them to `/claim`, `/register`
  or `/waitlist`; the artist profile claim flow has a different intent.
  Exception: the paid Pro CTA is that claim intent and routes to `/claim`
  (EVENT: Tim, 2026-10-20, $12/month self-serve artist profile).
- Honor the marketing registry's above-the-fold hero contract: do not use a
  full-height hero shell that pushes the first proof element below the fold.
  Keep the opening proof in the composition without decorative inset cards.
- An affordance never outruns its contents. A disclosure caret, flyout trigger,
  or count badge renders only when something is behind it: zero items render
  nothing (or a plain label), one item renders a plain link, a count of 0 hides
  its badge. Derive the caret from non-empty children by type, not a flag
  (`apps/web/components/organisms/headerNavEntries.ts`). Enforced by the
  shrink-only `scripts/invariants/art-direction/empty-affordance.mjs`.
