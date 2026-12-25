# Shell and IA Canon

Status: Canon (taste default, shipped 2026-10-29; founder review after ship)
Registry: [`apps/web/data/surfaceIa/registry.json`](../../apps/web/data/surfaceIa/registry.json)
Guard: `JOV-INV-047` ([`scripts/invariants/shell-ia.mjs`](../../scripts/invariants/shell-ia.mjs))
Inherits: [`canon/PRODUCT.md`](../../canon/PRODUCT.md) (one shell for Jovie and Ovie),
[`canon/DESIGN.md`](../../canon/DESIGN.md), [`DESIGN.md`](../../DESIGN.md),
[`.claude/rules/ui.md`](../../.claude/rules/ui.md), [`.claude/rules/motion.md`](../../.claude/rules/motion.md)

One page for how every Jovie surface is framed and navigated: the logged-in
app, Ovie, public profiles and smart links, and the marketing site. The
registry is the machine copy; this page explains it. Route-level scaffold
detail stays in [`app-shell-route-scaffold-matrix.md`](./app-shell-route-scaffold-matrix.md)
and the app-screen registry (`apps/web/data/appScreens`). Do not restate them.

## North star: the canvas is the product

Tim White, 2026-10-29 ([JOV-9748](https://linear.app/jovie/issue/JOV-9748)):
the main content area is a free, living, transforming canvas, a cinematic
window into the user's world. Jovie is a circle that spins up and animates into
the composer, then compacts back to a circle in full-duplex voice. What you do
is already on the big screen.

What this means for every change made now, before the full language ships:

1. **Chrome recedes, the canvas leads.** The sidebar, header and toolbars stay
   quiet, near-monochrome and thin. Any new chrome must justify itself against
   giving the pixels back to the canvas.
2. **Views, not tab stacks.** New destinations are canvas views that can be
   pinned to the sidebar (generative views, `docs/architecture/generative-views.md`),
   not new fixed tab rows or new root nav items.
3. **One motion grammar: circle, composer, voice.** The Jovie O (`packages/ui/brand/JovieO.tsx`)
   expands into the composer capsule and compacts back to the circle for voice.
   Pills compacting to a circle while pending ([JOV-8176](https://linear.app/jovie/issue/JOV-8176))
   is the same grammar at control scale. Do not invent a second loading, morph
   or presence motion.
4. **Static matte ground.** No animated backgrounds, gradients as wallpaper or
   glass plates. Motion lives in content and in the O, never in the floor.

## Surfaces and their shells

| Surface | Shell (mounted once by the layout) | Navigation source | Page header |
|---|---|---|---|
| App (Jovie creator) | `AuthShell` → `AppShellFrame` | `primaryNavigation` (dashboard-nav/config.ts) | `DashboardHeader` breadcrumb |
| Ovie (operator) | Same `AuthShell`, `ov` workspace mode | `lib/app-shell/sidebar-ia.ts` (shared with Jovie) | `DashboardHeader` breadcrumb |
| Public profile | `ProfileShell` | `PUBLIC_PROFILE_NAVIGATION` (lib/profile/route-config.ts) | Profile identity block |
| Smart link | `ProfileDrawerShell` (release landing) | None, one action per page | Release identity block |
| Marketing | `PublicPageShell` with `MarketingHeader`/`MarketingFooter` | Site-chrome content record (`lib/content-records/site-chrome.ts`) | Page-spec hero (#23600) |

Jovie and Ovie are one shell with two workspaces (`lib/app-shell/workspaces.ts`).
An improvement to a shell owner lands in both. Primary sidebar slots are
shared (`sidebar-ia.ts`); Ovie resolves different hrefs on the same structure.
Deep operator tools stay in `ADMIN_NAV_REGISTRY` / the command palette.

## App shell anatomy (Jovie and Ovie)

```
┌ rail (sidebar) ──┐┌ canvas ─────────────────────────────────────┐
│ toggle · bell    ││ header: title (left) · actions              │
│ search (1 row)   ││ toolbar: sub-nav (start) · ≤1 primary (end) │
│ New chat         ││                                             │
│ primary nav (≤4) ││                                             │
│ threads          ││ content (one surface, shell-owned canvas)   │
│ account          ││                                             │
└──────────────────┘└─────────────────────────────────────────────┘
```

## Flat sidebar rail (Jovie + Ovie)

The shell sidebar is one component. Jovie and Ovie render the same slots in the
same order (`SHELL_SIDEBAR_SLOTS` in `lib/app-shell/sidebar-ia.ts`):
titlebar → primary rows → follow-up row → groups → spacer → footer. Workspaces
differ only by data from `resolveShellSidebarShipRailItems(workspace)`.

- Rows are 244×28 at x=8 with icon x=20 and text x=44.
- Section labels and footer glyphs share the icon edge at x=20 (`data-seam`).
- The user menu and workspace switcher live only in the footer account row.
- The footer account row is one logo button. Open, Jovie shows the wordmark
  from the icon column's left edge with a pill hover; folded, the mark alone
  centres on the icon column; OV keeps its own mark. Never mark and wordmark
  side by side (JOV-17949).
- Free space sits in the spacer slot above the footer, never inside `<nav>`.

**Generation checklist:** before writing a sidebar change, name the slot you are
editing and its target x/y from this section.

- **Rail.** Rows use `SidebarNavItem` only. Root destinations are the four in
  `primaryNavigation`; everything else is a contextual view, the command palette
  or a pinned view. Never add a root item without a product decision.
- **Header.** `DashboardHeader` owns the page name. Content never repeats it
  (`.claude/rules/ui.md`, no duplicate titles). The breadcrumb name must equal
  the active rail label (owner: #22986 / #23183).
- **One search, first sidebar row (`sidebar-search-row`, JOV-16959, Dec 24).**
  On desktop the sidebar's first content row is the one shell search, full
  width, with its magnifier on the global icon column and its text where rows
  start. A page with a contextual index (Tasks) puts its filter in that row;
  every other screen gets global search, which opens the same palette as ⌘K.
  Folded, only the magnifier stays. While the row exists the header shows no
  second search; phones and Settings keep the header search. This supersedes
  the Dec 7 `search-centered-top` header pill. Owner: `SidebarSearchRow`;
  guards: `apps/web/tests/unit/design-system/search-centered-top-guard.test.ts`
  and `apps/web/tests/e2e/storybook-anchored-rail-icons.spec.ts`.
- **Anchored rail icons (JOV-16959).** Every global icon sits at one x/y on
  every screen and in both modes: centred on the folded rail's column
  (`--sidebar-width-icon / 2`), under the search row, with no gap after Chat.
  The open, folded and contextual sidebars share it; Ovie shares the column
  and the first row. Guard: `storybook-anchored-rail-icons.spec.ts`.
- **Inline / toolbar search (`AppSearchField`).** Work, tasks, threads and other
  toolbars use `components/molecules/AppSearchField.tsx`: `CompositeField` +
  `HostDrawnInput` only (never the standalone `Input` inside the frame). The
  container owns the single radius-following focus ring; the inner control paints
  no border or ring (`min-w-0 flex-1` so query text is not clipped in tight
  toolbars). Guard:
  `apps/web/tests/unit/design-system/app-search-field-composite-contract.test.ts`.
- **Filter dropdown search (`FilterSearchInput`).** Submenu filter search uses
  `CompositeField` + `HostDrawnInput` (`surface='field'`, `shape='md'`) — not a
  raw `<input>` with both `focus-visible:border-*` and `focus-visible:ring-*`.
  Guard: `apps/web/tests/unit/design-system/filter-search-input-composite-contract.test.ts`.
- **Toolbar.** `PageToolbar`. Sub-navigation goes in `start`; at most one primary
  pill in `end`. The left seam is `px-3` for header, toolbar, first column and
  footer.
- **Canvas.** `AppShellContentPanel` (or the `PageShell` adapter). The shell owns
  the canvas tone; cards sit on it as `bg-surface-1`; wells are `bg-surface-0`.

## Three-screen app shell contract

Every app launches into the main canvas. The sidebar holds destinations and
the right rail holds context for the current work. On touch surfaces, swipe
toward the sidebar or right rail to reveal it, then swipe back toward the
center to dismiss it. The shell owns these gestures across root surfaces.
The right rail floats over the main canvas on its own elevation, pinned or
previewed; it never narrows or pushes the route (Tim, 2026-12-05, confirmed
2026-12-14). Keep the route's last column reachable under it.
Desktop surfaces expose pane controls and use the shell's keyboard bindings
where available.

The registry's `appShells` section declares the launch pane, source owner and
opening model for iOS, Mac Jovie, Ovie, Electron desktop and mobile web.
Electron and Ovie host the shared web shell. The Mac Jovie development target
is currently under `apps/ios/JovieMac`; `apps/macos` also has standalone
utilities such as Menu Monitor.

Check 6 of JOV-INV-047 verifies the pane owners, center launch declaration,
iOS tab-independent gesture policy and named UI test, and mobile web shell
touch-handler wiring. A new app directory requires a registry entry. Existing
gaps are indexed by app and rule in the `threeScreen` baseline. When a fix
passes, run `pnpm design:shell-ia:update` to remove its entry. The command
rejects growth.

Mobile web gives vertical scrolling and horizontally scrollable regions
priority over shell navigation. Controls that own a horizontal drag declare
`data-shell-swipe-exclude` on their gesture region. The narrow canvas does not
resize when a pane opens. The authenticated shell fixture shows the
[main canvas](../screenshots/jov-16664/mobile-main.png),
[open sidebar](../screenshots/jov-16664/mobile-sidebar.png), and
[open right rail](../screenshots/jov-16664/mobile-right-rail.png).

## Media deck and playback

Tim White, 2026-12-05 (voice): media is a big part of Jovie, so it looks
gorgeous everywhere and the content is the focus. The bar is a dailies review
room, a pro review and pick system. Frames: Pen brief
[`media-deck`](./pen-briefs/media-deck.md).

- **The deck sits under the canvas**, where a video editor puts its timeline,
  and shows only the top controls for the work at hand: the music player for a
  track, stem lanes for multitrack, a filmstrip with pick and reject for photo
  culling, a shot strip with timecode for video review. It is contextual and
  collapses away, because Jovie does most of that work; it is never a
  permanent timeline (consistent with `docs/product/creative-workspace.md`).
- **Collapsed, playback lives in the O.** The sidebar mini player is the
  bottom-left Jovie O (`SidebarOPresence`, JOV-6545), faded while idle. It plays
  and pauses, and it opens full-duplex voice. This is the same circle,
  composer and voice grammar above, not a second presence.
- **Playback persists.** Audio and video keep playing across navigation. A
  playing video collapses into a rounded-corner tile in the sidebar.
- **Lights down.** Full-screen media drops all chrome except the picture and a
  minimal transport to near black. This is a content state, not an animated
  background, so rule 4 above still holds.
- **One motion each way.** Expand, collapse, lights down and the video tile use
  the existing rail and O motion tokens; nothing shifts layout.

## Sub-navigation (one treatment)

In-page views are flat text segments with no rail plate. The active segment
gets a `bg-surface-1` pill; inactive segments are tertiary text.

| Case | Primitive |
|---|---|
| View changes the URL | `RouteSegmentControl` with `surface='ghost'` |
| View is local state | `PageToolbarTabButton` |

Banned: bordered pill rails around tabs, `Button variant='secondary'` used as a
tab, two stacked tab rows for one decision, oversized text tabs.

## Section, card, list and table

- **Section.** One heading per section, sentence case, `text-balance`. No eyebrow
  or all-caps labels.
- **Card.** Only when the content needs a boundary the canvas cannot give.
  `bg-surface-1 border-subtle`, radius steps down as the element gets smaller.
  No card inside a card. No bordered icon tiles.
- **List and table.** `UnifiedTable`. Row height is set by the table density
  token, not by the route. Numbers use `tabular-nums`. Empty columns render
  nothing, not "n/a" or a dash wall.

## Empty, loading and error

- **Empty on the canvas** uses `EmptyState presentation='quiet'`: one centered
  line and at most one action, no card, no icon tile. The action starts an agent
  conversation when that is the fastest path to value (agent-first).
- **Empty inside a panel** may use `presentation='workspace'`.
- **Loading.** Route `loading.tsx` renders the route skeleton
  (`DashboardSegmentSkeleton`, `AppShellSkeleton`). No spinner where the shape
  is known. Skeletons match the final geometry so nothing shifts.
- **Error.** `PageErrorState` with a retry. Never truncate error copy in the
  rail; use the shell toast.
- **No dead ends** (`JOV-INV-046`): no "coming soon", "not available" or
  disabled controls without a reason.

## Motion

Motion tokens and rules live in `.claude/rules/motion.md`. Shell additions:

- Route changes do not animate the canvas. Content swaps resolve in place.
- Rails and drawers use `rail-motion.ts`. The composer and the O follow the
  circle, composer and voice grammar above. Reduced motion substitutes state
  without travel.

## IA across surfaces

- **App and Ovie.** Home first (what matters, then what is blocked on you, in
  flight, done today, releases). Four shared primary slots: **Home**, Work,
  Audience, Profile (`lib/app-shell/sidebar-ia.ts`). Jovie hrefs stay on creator
  routes; Ovie mirrors the same labels onto company routes. Follow-up below:
  **Tasks** (Jovie) or **Operator Inbox** (Ovie). Deeper operator destinations
  live in the command palette (`ADMIN_NAV_REGISTRY`), not duplicated in the rail.
- **Public profile.** One right thing per visitor. Destinations come only from
  `PUBLIC_PROFILE_NAVIGATION` (Home, Music, Events, About).
- **Smart link.** One release, one primary action, no site nav.
- **Marketing.** Header and footer come only from the site-chrome content
  record. Page order and sections come from page specs and the certified section
  library. Every nav label names its destination (`JOV-INV-038`).

## Shared IA contracts (Drift W1)

These contracts lock meaning. They do **not** authorize public tab reshuffles,
root renames, or settings UI migrations — those land in later tracks after the
contract is stable.

### C1 — Creator root job tuple (Home)

EVENT: Creator root visible label is **Home** (Drift T0.2; JOV-7159). Stable
semantic id remains `home`. `/app` still hosts the opportunity / attention
stack; chrome, breadcrumbs, tab titles, and the header bell all say Home —
never Inbox, Presence, Profiles, or Library.

- Visible labels: **Home · Profile · Work · Audience**
  (`primaryNavigation` / `CREATOR_ROOT_LABELS`; identity job facet, not the retired
  **Identity** chrome noun).
- Stable semantic ids may lag routes only with an explicit compatibility map;
  UI copy never uses `previousLabels`.
- Capacity: ≤4 roots; More overflow only for `experimental` tier.
- **Ovie Operator Inbox** is a separate operator job (`/app/ov/inbox`). Cross-
  workspace copy and Ovie chrome use the qualified label **Operator Inbox** so
  it never collides with creator Home.

### C2 — Profile representation isomorphism

The shared **Profile** object has one logical IA across visitor, editor, and
creator app. Surfaces may use specialist nouns; they must map to the same job
facets. Unjustified peer systems (Earn↔Events, Social↔Home) need a mapping row
or a merge — not a second taxonomy.

| Job facet | Visitor (`PUBLIC_PROFILE_NAVIGATION`) | Editor | Creator app |
|---|---|---|---|
| Landing / overview | Home | Summary | Identity |
| Published work | Music (specialist) under Work umbrella | Music | Work |
| Live appearances | Events | Touring settings / Work contextual | Work contextual |
| Bio & story | About | About | Identity |
| Social presence | Under Home / About | Social | Identity; Links contextual |
| Monetization | Pay modes / actions | Earn | Earnings / Money contextual + Payments settings |

Marketing “Artist profiles” / “Smart links” explain these jobs; they do not
invent a fourth Profile taxonomy. Vocabulary: [`docs/marketing/LANGUAGE.md`](../marketing/LANGUAGE.md).

### C3 — Audience absorption

- **Primary door:** `/app/contacts?tab=audience` (or one future canonical path —
  never two).
- **Contextual views:** Insights and chat cards are views of the same Audience
  job, not alternate roots.
- **Settings “Audience & Tracking”:** consent / preference / verification only.
  The row must not read as a second Audience workspace.
- Retained `/app/audience` is redirect / compatibility only — never a second
  mental model in chrome or copy.

### C4 — Settings admission monopoly

- **SoT:** `userSettingsNavigation` + `artistSettingsNavigation` (+ gated
  `paymentsNavItem`) in `dashboard-nav/config.ts`, with admission metadata from
  `settings-decision-admission.ts`.
- Every settings row carries `userJob` + scope + canonical route. Groups stay
  Account | Profile (workspace scope only when a real multi-member product job
  ships).
- `/exp/shell-v1` and future shells must project `SETTINGS_ADMISSION_GROUPS` /
  the live admission lists, or stay labeled non-customer demos outside customer
  IA claims. Parallel `SETTINGS_SECTIONS` inventories are drift.

## Primary focus after navigation (JOV-16975)

After client-side shell navigation, `AuthShell` focuses each route's declared
**primary-focus target** when policy allows. This is **not** focus-return after
modals (owned under JOV-16948 audit / Summer) and does **not** change focus-ring
tokens or `focus-ring-themed` usage.

- Registry: `apps/web/data/surfaceIa/registry.json` → `primaryFocus` (route →
  target id).
- Resolver and hook: `lib/app-shell/primary-focus-registry.ts`,
  `useAppShellPrimaryFocus`.
- DOM: `data-primary-focus-target="<id>"` on the focusable control.
- Never autofocus `data-destructive` controls.
- Skip text fields on coarse pointer (no unasked mobile keyboard per HIG).
- Focus uses `preventScroll` for reduced-motion-friendly behavior.

| Route | `primaryFocusTarget` | Owner |
|---|---|---|
| `/app/chat` (prefix) | `chat-composer-input` | `chat-composer-copy` → `ChatInput` textarea |

Reference: `G then T` → `/app/chat` → composer is `document.activeElement`
(guardrail in `useAppShellPrimaryFocus.test.tsx`).

## Guardrails

`JOV-INV-047` (`pnpm design:shell-ia:check`) enforces this page:

1. Every registry source exists and exports the named primitive.
2. Every registered route reaches its surface shell through its layouts.
3. Ad-hoc `<nav>` and `<aside>` chrome outside registered shell owners is
   ratcheted in `scripts/invariants/shell-ia.baseline.json`. New sites fail;
   a shrink passes with a notice and is locked
   with `pnpm design:shell-ia:update`.
4. Ad-hoc sub-navigation (a plate-rail segment control in an app route) is
   ratcheted the same way.
5. Primary-focus registry targets are present in their owner sources and stay
   wired in `primary-focus-registry.ts`.

It extends the layout guard (`scripts/layout-guard-pen-contracts.mjs`) import
walker and sits beside the ui-feel ratchet and the art-direction invariants. It
does not replace them.

## Changelog

| Date | Change | Source |
|---|---|---|
| 2026-11-20 | Drift T0.2: lock creator root label Home (C1); ban previousLabels in UI; qualify Ovie Operator Inbox. | Tim White taste decisions |
| 2026-11-20 | Drift W1 contracts: Profile isomorphism (C2), Audience absorption (C3), settings admission monopoly (C4). | Drift remediation plan |
| 2026-10-29 | Created: one shell and IA registry for app, Ovie, public and marketing; canvas north star; JOV-INV-047. | Design lead; Tim White (JOV-9748) |
