# Design Tokens

> Canonical machine-readable source for migrated base-token families:
> `apps/web/design/tokens.json`. The compiler emits CSS, TypeScript, and the
> agent manifest; generated files are never edited by hand. Color hexes are
> owned by Pen node ZiaWI (`apps/web/design/ziawi-color-sot.json`,
> `ziawi-color-sot-v1`). `oklch-palette.json` and `design-system.css` project
> that node — they are not a parallel React-only color root.

## Write-path freeze (Drift W1 / T0.1)

**Invariant:** one canonical token set; components consume tokens only.

| Role | Path | Status |
|---|---|---|
| Phase 2 write SoT (target) | repo-root `design.tokens.json` | Export today; Tim owns flip timing |
| Live semantic emitter | `apps/web/styles/design-system.css` | Write here for unmigrated families |
| Compiler-owned families | `apps/web/design/tokens.json` | Write here when the family is compiler-owned |
| Color SoT | `apps/web/design/ziawi-color-sot.json` | Pen ZiaWI projection only |

**Frozen bans (ship without Phase 2 flip):**

1. Do not hand-edit `design.tokens.json` or any generated CSS/TS export.
2. Do not add new `--linear-*` definitions or consumer references (shrink-only
   `linear-namespace` ratchet).
3. Do not add carbon shell / profile / desktop hex overrides beside ZiaWI /
   `--noir-ion-*` / semantic surfaces.
4. Do not add feature-local token packs or one-off profile radius literals;
   extend or alias System B scales.

Skill detail: [`.claude/skills/design-system/guides/tokens.md`](../.claude/skills/design-system/guides/tokens.md).

## Overview

Jovie uses one token system across three surface families:

- Marketing
- Public surface
- Dashboard / app

The tokens are shared. The component families differ in layout and chrome, not
in separate design-token files.

The current canonical surface contract lives in
[`apps/web/lib/canonical-surfaces.ts`](../apps/web/lib/canonical-surfaces.ts).

## Token Files

### `apps/web/design/tokens.json`

This is the authored source for token families already moved into the compiler:

- generated brand constants
- the shared gray scale
- the System B radius scale

Run `pnpm --filter @jovie/web run tokens:build` after editing it. The compiler
writes `styles/generated/design-tokens.css`,
`lib/design/generated/design-tokens.ts`, and
`lib/design/generated/design-tokens.manifest.json`. CI freshness is enforced by
`tokens:check`; do not hand-edit those outputs.

### `apps/web/styles/design-system.css`

This is the live semantic emitter and projection layer for token families that
have not yet moved into the compiler. Color hexes project Pen node ZiaWI
(`ziawi-color-sot-v1`); do not author a second color root here:

- color tokens
- surface tokens
- text hierarchy tokens
- border tokens
- shadow tokens
- button tokens
- focus tokens
- duration tokens
- shell V1 semantic aliases for app chrome geometry and audio/sidebar chrome

It imports the generated CSS. Do not redefine generated brand, gray, or radius
tokens here. A new token belongs in its existing canonical registry; if its
family is compiler-owned, extend `tokens.json` and rebuild the outputs. Do not
open a third write root (feature packs, carbon overrides, or new `--linear-*`).

### `apps/web/styles/theme.css`

This file is for:

- feature accent tokens that extend the base system (not a second palette)
- animation keyframes
- scoped visual effects that extend the base token system

Do not duplicate base surface or text tokens here. Do not grow this file into a
feature token pack.

### `apps/web/app/globals.css`

This file imports the token layers and applies base HTML styling. It should not
become a second token registry.

Required import order:

```css
@import "tailwindcss";
@import "../styles/design-system.css";
@import "../styles/theme.css";
```

## Surface Families

### Marketing

Marketing pages use the shared primitives in
[`apps/web/components/marketing`](../apps/web/components/marketing).

These routes include:

- `/new`
- `/artist-profiles`
- `/pricing`
- `/launch`
- `/launch/pricing`

`/artist-profiles` is a marketing acquisition page. It is not the canonical
public profile surface.

### Public Surface

The shared public shell lives in
[`apps/web/components/organisms/public-surface`](../apps/web/components/organisms/public-surface).

It provides the outer framing used by public-facing release and profile
surfaces:

- `PublicSurfaceShell`
- `PublicSurfaceStage`
- `PublicSurfaceHeader`
- `PublicSurfaceFooter`

The canonical live public profile path is:

- `StaticArtistPage -> ProfileCompactTemplate`

Legacy profile templates remain in the repo for source history, stories, and
tests, but they are not the live production path.

### Dashboard / App

Dashboard and authenticated app surfaces use the same token layer, but their
component structure remains under the app and dashboard feature families. They
are not described by the marketing or public-surface shell libraries.

Shell V1 app chrome should prefer the semantic `--app-shell-*` aliases for
shared geometry and surfaces. These aliases live in `design-system.css` and
resolve to Linear-derived geometry with **Jovie Noir Ion** dark color anchors
(JOV-4635 / Pen node ZiaWI, Tim KEEP 2026-09-10): canvas `#030406`, shell `#07080A`,
card `#131417`, elevated `#1A1B1E`, floating `#232427`. Product focus is [ion](../apps/web/design/ziawi-color-sot.json). Panel / glass are retired. Product tokens project `--noir-ion-*`
from `ziawi-color-sot-v1` (no parallel theme provider or React-only color root).

- `--app-shell-sidebar-width`
- `--app-shell-header-height`
- `--app-shell-header-height-compact`
- `--app-shell-gap`
- `--app-shell-content-inset`
- `--app-shell-radius`
- `--app-shell-radius-nested`
- `--app-shell-border`
- `--app-shell-frame-seam`
- `--app-shell-content-surface`
- `--app-shell-audio-bar-max-height`
- `--app-shell-audio-compact-height`

## Canonical Surface Contract

The four current canonical design-system surfaces are defined in
[`apps/web/lib/canonical-surfaces.ts`](../apps/web/lib/canonical-surfaces.ts):

- `homepage`
- `public-profile`
- `release-landing`
- `dashboard-releases`

This contract is used to align design review and screenshot/admin tooling.

Routes that are explicitly not in the canonical review set:

- `/ai`
- `/investors`

Both are live marketing pages, not canonical design-system review surfaces.

## Rules

- Add generated brand, gray, and radius tokens in `design/tokens.json` and
  rebuild; never duplicate them in `design-system.css`.
- Keep color hexes in `design/ziawi-color-sot.json` (Pen node ZiaWI). OKLCH in
  `design/oklch-palette.json` and live CSS in `design-system.css` are
  projections of that SoT.
- Keep `theme.css` as an extension layer, not a competing token source.
- Reuse `components/marketing/*` for shared marketing-page primitives.
- Reuse `components/organisms/public-surface/*` for shared public-facing shell
  chrome.
- Do not add route-specific token files for a single marketing page or a single
  public surface.
- Do not treat redirect routes as canonical surfaces.
- Honor the [write-path freeze](#write-path-freeze-drift-w1--t01): no new
  `--linear-*`, carbon shell overrides, or feature token packs; Phase 2 flip
  stays Tim-gated.

## Naming

Use the existing token prefixes:

- `--color-bg-*`
- `--color-text-*`
- `--color-border-*`
- `--color-btn-*`
- `--sidebar-*`
- `--accent-*`
- `--shadow-*`
- `--duration-*`

## DS_FOUNDATION_V1 canonical decisions

These are the canonical semantic aliases established by Wave 0 of the
DS_FOUNDATION_V1 consolidation. Downstream tokens and components should consume
these, not redefine them.

- **Public/marketing content width = 1298px** (Linear.app parity).
  - CSS: `var(--ds-public-content-max)`
  - Tailwind: `max-w-public-content`
- **Prose exception = 680px** for long-form reading surfaces.
  - CSS: `var(--ds-prose-max)`
  - Tailwind: `max-w-prose-canonical`
- **Motion taxonomy** — only two intents are canonical:
  - `subtle` — micro-interactions (hover, focus, color, icon swap, toast).
    150ms.
    - CSS: `var(--ds-motion-subtle-duration)` + `var(--ds-motion-subtle-easing)`
    - Tailwind: `duration-subtle ease-subtle`
  - `cinematic` — high-impact reveals (drawers, modals, audio player open/close).
    420ms.
    - CSS: `var(--ds-motion-cinematic-duration)` + `var(--ds-motion-cinematic-easing)`
    - Tailwind: `duration-cinematic ease-cinematic`
  - Raw durations and easings in route code are forbidden (will be enforced in
    Wave 4).
- **Canonical button variants** — `primary`, `secondary`, `tertiary`, `ghost`,
  and `link`; destructive styling is `destructive`, not a variant.
- **Canonical button sizes** — `sm`, `marketing`, `md`, and `lg` share one
  28px visible ActionButton (weight 510, radius 999) inside a 44px mobile
  tap target. Not 32-in-44. `icon` uses the `md` control height with equal width.
- **Button state motion** — opt-in `pendingPresentation="morph"` uses the
  `pill-state-continuity` contract in [the motion reference](design-system/DETAILS.md#pill-state-continuity).
  It consumes existing geometry constants and duration/easing tokens; it adds
  no token tier. Keyboard and reduced-motion state changes have no shape travel.

### Concentric radius-by-elevation

Nested System B surfaces use a shared geometric rule: **outer radius = inner
radius + inset**. Use the semantic CSS aliases rather than a one-off `rounded-*`
value when creating a reusable card, overlay, or panel.

| Surface | Outer token | Inset | Inner token |
| --- | --- | --- | --- |
| Card | `--system-b-radius-card` (`--radius-xl`) | `--space-1` | `--system-b-radius-card-inner` (`--radius-lg`) |
| Overlay | `--system-b-radius-overlay` (`--radius-xl`) | `--space-1` | `--system-b-radius-overlay-inner` (`--radius-lg`) |
| Panel/dialog | `--system-b-radius-panel` (`--radius-3xl`) | `--space-1` | `--system-b-radius-panel-inner` (`--radius-2xl`) |

The typed contract is `SYSTEM_B_CONCENTRIC_SURFACES` in
`apps/web/lib/design/system-b-radius.ts`. Shared `Card`, dropdown/popover, and
dialog primitives consume the outer aliases. An inset child surface should use
the matching `*-inner` alias; pill/circle geometry is excluded from this rule.

## Source guards (composer + header radius/padding)

Composer and app-shell header surfaces must not reintroduce off-token corner
radius or padding magic numbers. Enforced by:

- `apps/web/tests/unit/chat/composer-header-radius-padding-source-guard.test.ts` (JOV-3532)
- Numeric px map: `apps/web/lib/design/system-b-radius.ts` (`SYSTEM_B_RADIUS_PX`)

**Forbidden in scoped files** (`ChatInput.tsx`, `ChatComposerToolbar.tsx`,
`chat-motion.ts`, `HomeComposerHero.tsx`, `components/shell/*`):

- `borderRadius: 28` (or any bare number) — use `SYSTEM_B_RADIUS_PX['3xl']` etc.
- `rounded-[…]` arbitrary Tailwind radius
- `p-[…]` / `px-[…]` / `py-[…]` (and `pt|pb|pl|pr-[…]`) arbitrary padding

**Escape hatch** (previous line or same line, with reason + Linear ID):

```ts
// system-b-allow: safe-area inset requires calc(); no spacing token covers env() (JOV-3532)
className='… pb-[calc(1rem+env(safe-area-inset-bottom))]'
```

To widen the guard: clean the new surface of un-allowlisted violations first,
then add its path to the test's scoped file list.

Admin page titles are owned by the shell breadcrumb — `AdminPage` must not
re-render the route title (JOV-3527;
`apps/web/tests/unit/app/admin-page-header-dedupe.test.ts`).

## Common Failure Modes

- Defining the same token in multiple CSS files
- Adding new base tokens in `globals.css`
- Creating a second reusable marketing component family outside
  `components/marketing/*`
- Treating `/artist-profiles` as the public profile canonical surface
- Treating `/ai` or `/investors` as canonical review surfaces
- Adding bare `borderRadius: N` or `rounded-[Npx]` on composer/header surfaces
  (use `SYSTEM_B_RADIUS_PX` / named utilities; see source guards above)
