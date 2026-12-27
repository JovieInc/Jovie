# Jovie design details

Read [DESIGN.md](../../DESIGN.md) first. This is its on-demand reference, subordinate
to root authority and current source registries. Load the section needed for the
current task. The Decisions Log is historical evidence, not a second rule source.

## Entity details

Use one right rail. Add the kind with `defineEntityRail<T>()` in the typed registry and pass data and the row's existing actions to `EntityRail`. Follow the [contract and 20-line example](entity-rail.md) for geometry, states and checks.

## Settings decisions

Founder-locked 2026-10-02.

- A user decision must earn a control or screen. Explain the user job, scope,
  consequence and why the existing task context or grouped screen is insufficient.
  Do not use a fixed number of controls as a screen-admission rule.
- Prefer sensible automatic behavior. Preserve informed consent, privacy controls,
  data export/deletion and meaningful manual overrides; explain an override when
  documenting an automatic default. Convenience must not silently grant consent.
- Group related decisions and disclose advanced choices progressively. Keep task
  options and approvals in their workflow. Keep operator controls in Ovie.
- Connections owns service status, permissions, consent and access recovery.
  Suggested content or booking approvals belong to their appropriate inbox cards.
- Reuse the live settings lists in `dashboard-nav/config.ts`, shared admission
  metadata in `settings-decision-admission.ts`, and UnifiedSidebar renderer.
  Admission joins the existing app-screen registry; aliases do not earn
  duplicate screens. Update the existing snapshot/admission tests deliberately.
- **Settings admission monopoly (Drift W1 / C4):**
  `userSettingsNavigation` + `artistSettingsNavigation` (+ gated payments) are
  the only settings IA. Experiment shells (`/exp/shell-v1` and successors)
  project those admission groups or stay non-customer demos. Do not invent a
  parallel Workspace / Channels / Danger settings inventory.
- **Audience & Tracking (Drift W1 / C3):** that settings row is consent /
  preference / verification only. The primary Audience door remains
  `/app/contacts?tab=audience`; Insights is contextual. `/app/audience` is
  compatibility only.
- Contextual menus contain relevant secondary actions, not unrelated settings or
  hidden essential consent. Usage surfaces show one truthful snapshot and status.
- Verify behavior through existing local, weekly and shadow checks. Metadata and
  structural validation are review evidence, not runtime or app-wide certification.

## Marketing north star

**North star (founder, 2026-12-05, judged before every other marketing rule):**
Jovie is the operator's interface. The marketing site sells the ops console of a
stylish sci-fi protagonist: sleek dark mode, matte black-card finish, futurist
precision, built for tech-wear DJs and producers. Restraint clause: calm,
reserved surface; soft glow felt more than seen; power implied, never shouted.
Operationally, accent glows peak near 25% alpha, edge lights are 1px, no
saturated fills, no motion louder than the 420ms cinematic tier, and flashy
effects (glitch, scramble, plasma) stay rejected. Ledger rows `north-star` and
`color-focal-point` carry the verbatim wording and the colour rules. Use it as
the first criterion of design review, `llm-review` and the Pen review packet.

## Requests for design review

Lead with the scope, before the mockup or approval controls. Every request
states:

- **Review type:** Visual, IA/interaction, or copy. For mixed reviews, name
  each type and which part of the artifact it applies to.
- **Decision:** The one exact decision the reviewer is being asked to make.
  Split independent decisions into separate requests.
- **Open:** The specific variables the reviewer can change.
- **Fixed / not for approval:** What is intentionally held constant and what
  the reviewer is not signing off on, even if it appears in the artifact.

Approval applies only to that decision, on the revision shown. For example:
“Visual review: choose the crop for the homepage hero. Open: framing and scale.
Fixed / not for approval: headline, copy, and navigation.” Seeing those other
elements in the mockup does not approve them.

## Surface Classification

> **Direction (2026-06-18, founder-locked): one design system, two languages.**
> Jovie is converging on a single token foundation, one color palette, and one core
> typeface (Inter), expressed as a compact **product language** (operational, Linear-like)
> and a more editorial **marketing language** (more spacing, larger type scale, more
> cinematic motion — same tokens underneath). **System B is canonical.** The historical
> "System A vs System B" split documented below is being **actively retired**: System A
> surfaces are reskinned onto System B tokens with their editorial layouts preserved.
> DM Sans was retired 2026-06-18 — Inter is the sole body/UI face; **Satoshi is the one
> approved display exception** (hero / large display). This supersedes the earlier
> "full retirement deferred 3 months" note. The table below reflects migration *state*,
> not the target.

Jovie historically used two related but distinct design systems based on surface purpose
(now converging — see the banner above):

| Surface | System | Mood | Routes |
|---------|--------|------|--------|
| Homepage / chat-intake | System B | Product surface, utility-first, inevitable | `(home)/*` |
| Marketing (editorial) | Unified system, editorial language | Cinematic, editorial, proof-led | `(marketing)/*`, blog, changelog, pricing, support |
| Product app shell | System B | Compact, operational, tool-like | `app/*`, settings, admin, dashboard |
| Auth / onboarding / waitlist | System B | Funnel-focused, product family | `(auth)/*`, `onboarding/*`, `waitlist/*` |
| Public profiles | System B (public variant) | Expressive but product-native | `[username]/*` |
| Legal / informational | Unified system, editorial language | Clean, readable | `(dynamic)/legal/*` |

**Decision tree:** Everything → System B. Marketing/selling surfaces (blog, pricing, legal) use the editorial marketing language on System B tokens — System A is retired (founder-directed 2026-06-18, see banner above).

Migration status: homepage migrated 2026-04-22; pricing, download, launch, artist-notifications, and pay since. **Full System A retirement is now in progress (founder-directed 2026-06-18), superseding the earlier 3-month deferral.** Remaining holdouts being reskinned onto System B tokens: `(marketing)/{about, ai, artist-profile, artist-profiles, blog, changelog, compare/[slug], alternatives/[slug], support, investors, voice, new}` and `(dynamic)/legal/*`. Each surface ships with its own `*-system-b-style-guard` test, and a global ratchet keeps the holdout list shrink-only.

See the [Surface Classification](#canonical-surface-split) section below for full route mapping.

---

## Typography

### Marketing language — display type (Satoshi) — formerly "System A"

> **DM Sans retired 2026-06-18.** Marketing body + UI is now **Inter** (the single body/UI
> face). **Satoshi** is retained only as the approved **display** exception for headings /
> hero on the editorial marketing language. `--marketing-font-body` now resolves to Inter
> (`var(--font-sans)`); `--marketing-font-display` stays Satoshi.

The editorial marketing language uses Satoshi at display sizes only:

- **Display/Hero:** Satoshi Variable (weight 800, letter-spacing -0.025em)
- **Section headlines:** Satoshi Variable (weight 700, letter-spacing -0.02em)
- **Subsection:** Satoshi Variable (weight 600, letter-spacing -0.015em)
- **Buttons:** Inter (weight 600) — buttons are product controls, on the product UI face
- **Body:** Inter Variable — unified body face (was DM Sans, retired 2026-06-18)
- **Captions/meta:** Inter Variable

Font files: `apps/web/public/fonts/Satoshi-Latin.woff2`. The DM Sans web font is no longer
loaded in `app/layout.tsx`. (`DMSans-Regular.ttf` remains only for server-side OG-image
Satori rendering, which is a build-time asset, not live page type — tracked for cleanup.)

CSS variables: `--font-satoshi` (set by `next/font/local`); `--marketing-font-display`
(Satoshi) and `--marketing-font-body` (Inter) scoped to the `.linear-marketing` wrapper.

### No-serif product rule (founder-locked 2026-08-12)

Product source uses no serif fonts. Inter is the body/UI face and Satoshi is
the sole display face. This includes live routes, static public HTML, Storybook,
generated review artifacts, SVG text, and product-controlled social media.

An exact, registered UGC or media exception may retain a serif only when the
typeface is intrinsic to the supplied media or the approved media composition.
Exceptions are path-and-match specific, carry an owner and reason, and must be
enforced by the serif ratchet. Generic directory, route-family, or prose-based
exceptions are invalid.

### System B — App (Inter)

**Font:** Inter Variable (self-hosted, weight range 100–900)

**Hero exception (homepage `(home)/*`):** the homepage hero H1 uses **Satoshi
Variable** at 80px / weight 600 / letter-spacing -0.045em. Satoshi is loaded
globally in `app/layout.tsx` so the variable resolves outside the marketing
wrapper. Everything else on the homepage (subhead, CTAs, body, section
headings) stays Inter. This deviation is approved as of 2026-04-28 — the
hero needed a wider, heavier display character to match the Frame.io-inspired
poster composition; Inter at 80px reads narrow and tech-y in this context.

**Marketing H1 visual-line contract:** public marketing and homepage H1s paint
at most two visual lines. The complete authored text stays in the DOM and
accessibility tree; this is a visual constraint, not a shortened accessible
name. Do not lock superseded Quiet-hero copy (`Own your story…`) or competing
Get started / Drop Music CTAs onto `/` — name search `Find me` is the certified
primary conversion (#17055 / JOV-5864).

### Font Weights

| Name | Value | Usage |
|------|-------|-------|
| normal | 400 | Body text, nav links, secondary content |
| book | 450 | Linear's default UI weight — app body, labels, descriptions |
| medium | 510 | Headlines, nav items, workspace name, captions |
| semibold | 590 | Section headings, emphasis |
| bold | 680 | Strong emphasis, rare |

### Type Scale — Marketing

| Level | Size | Weight | Letter-spacing | Line-height | Usage |
|-------|------|--------|----------------|-------------|-------|
| H1 | 64px | 800 | -1.6px (-2.5%) | 67.84px (1.06) | Hero headlines (Satoshi) |
| H2 | 48px | 700 | -0.96px (-2.0%) | 48px (1.0) | Section headlines (Satoshi) |
| H3 | 20px | 600 | -0.3px (-1.5%) | 26.6px (1.33) | Sub-section titles (Satoshi) |
| H4 | 18px | 600 | -0.18px (-1.0%) | 24px (1.33) | Card titles (Satoshi) |
| Body LG | 24px | 400 | -0.288px (-1.2%) | 31.92px (1.33) | Lead paragraphs |
| Body | 16px | 400 | -0.176px (-1.1%) | 25.6px (1.6) | Body text (marketing reading floor) |
| Body SM | 14px | 400 | -0.182px (-1.3%) | 21px (1.5) | Small body |
| Caption | 13px | 510 | -0.13px (-1.0%) | 19.5px (1.5) | Captions, meta |
| Label | 12px | 400 | — | 19.2px (1.6) | Labels, tags |

### Type Scale — App (System B)

Runtime tokens (`--text-app`, `--text-2xs`, `--text-mid`) are authoritative.
App default consolidated to **12px** (2026-09-27); do not reintroduce 13px as
the product default. Inter uses OpenType `"cv01", "ss03"` (+ `rlig`/`calt`).

| Level | Size | Weight | Token / usage |
|-------|------|--------|---------------|
| 2xs | 12px | 450 | `--text-2xs` — counts, badges, small indicators |
| App default | 12px | 450 | `--text-app` — product UI body (Linear-compact) |
| Nav item | 12px | 510 | Sidebar navigation (`--font-weight-nav`) |
| Workspace name | 12px | 510 | Sidebar workspace label |
| Mid | 14px | 450 | `--text-mid` — denser secondary copy |
| Heading | 12–14px | 510 | List/view headings |
| Body | 12px | 450 | `--text-app` — document body, descriptions |

### Responsive Typography

| Level | Small (mobile) | Medium | Large (desktop) |
|-------|---------------|--------|-----------------|
| H1 | 38px | 56px | 64px |
| H2 | 24px | 36px | 48px |
| Body LG | 16px | — | 17px |

### Line Break Quality

- Marketing headlines, hero subheads, CTA copy, card titles, and nav labels
  must not leave a single orphan word on the final line at desktop, tablet, or
  mobile widths.
- Prefer `text-wrap: balance`, tighter `max-width` values, nonbreaking phrase
  groups, or copy edits over manual `<br>` tags. Use manual breaks only at a
  natural phrase boundary and verify every responsive breakpoint.
- When a line has to wrap, it should break at the sentence's logic: clause,
  object, or paired phrase. Never accept a wrap that strands one word or makes
  the final line visually weaker than the line above it.

### OpenType Features

```css
font-feature-settings: "cv01", "ss03";
```

## Copywriting

Jovie copy should feel precise, calm, and inevitable.

### Core Standard

- Be concise by default
- Say the thing once
- Earn every word
- Prefer clarity over warmth when they conflict
- Prefer usefulness over personality when they conflict

### Meaning Before Media

- Brief the section before writing it: state its job, customer outcome, message
  subject, visual evidence, and allowed product claims
- Write the belief the visual must prove, not a caption for the visible object
- Treat phones, screenshots, annotations, materials, and motion as evidence;
  never sell the mockup, design treatment, or production process
- Read only the display headlines in page order. They must form a complete
  argument in which every line advances a different story beat
- Reject a headline that could move to another section unchanged or survive an
  unrelated product-noun swap
- Cite product evidence for every public claim; compression never licenses an
  invented implication
- Bind every visible line to a registered customer outcome, product claim,
  proof, or action. Brief adjectives and process instructions constrain the
  work; they are not the message.
- Use the deterministic gate and adversarial review in
  [`docs/marketing/AGENT_GUIDE.md`](../../docs/marketing/AGENT_GUIDE.md#3-lock-meaning-before-writing)
  before copy enters Taste Inbox

### Product Copy Rules

- One clear line is better than a headline plus explanatory filler
- Avoid stacked copy that repeats the same idea in an eyebrow, headline, and body sentence
- If an input placeholder or control label already explains the action, remove redundant supporting text nearby
- Use concrete verbs and specific nouns
- Cut throat-clearing phrases like "tell Jovie what you need", "get started", "welcome", "you can", and other generic setup copy unless they add real information
- Avoid anthropomorphic filler and assistant self-description unless it is functionally necessary

### Voice

- Apple-level polish: spare, exact, controlled, never chatty for the sake of it
- YC-grade communication: direct, legible, high-signal, no fluff, no fake grandeur
- Launch-stage honesty: do not overclaim, oversell, or add decorative marketing language to product surfaces

### UI Hierarchy

- Labels and placeholders should carry more of the instructional load than paragraphs
- Default empty states to a single headline or a single sentence, not both, unless both are necessary
- Prefer short action language:
  - `Ask Jovie`
  - `Search Tasks`
  - `Filter`
- Avoid redundant combinations like:
  - eyebrow: `Jovie Assistant`
  - headline: `Welcome to Jovie`
  - body: `Ask anything or tell Jovie what you need`

The example above says one thing three times. Jovie should say it once.

### Anti-Patterns To Avoid

- Generic AI-dashboard styling: oversized rounded cards, visible borders on every container, repeated chrome, and stacked explanatory copy
- Generic marketing headings that describe the media (`A closer look`, `Built
  for artists`, `One profile, annotated`) instead of the customer consequence
- All-caps eyebrows or section labels as a default hierarchy tool
- Long helper paragraphs inside cards when a short label or one sentence would do
- Multiple nested surfaces whose only job is to create the feeling of "designed"
- Treating borders as the primary way to separate content instead of using spacing, alignment, contrast, and typography
- Hover motion that makes panels, buttons, screenshots, or cards jump, lift, or slide for no functional reason
- **Selling the artifact instead of the product** — customer-facing copy must never describe how the page was designed, produced, captured, annotated, or verified. Ban phrases such as "no mockups," "not a concept render," "real screenshot," "captured from the registry," and similar provenance commentary. Replace them with the customer outcome or product capability the visual proves.
- **Emoji/symbol on colored background square** — explicitly banned. This pattern cheapens the brand and reads as consumer-grade AI slop. Decorative icons remain unboxed; semantic color is reserved for meaning.
- **Gold colors in brand/CTA expression** — banned. Avoid prestige-signaling metallic tones for identity or primary actions. Orange and amber are warning status only, never an accent.
- **Saturated brand colors** for CTAs — CTAs are white-on-black (Apple approach). Accent colors are semantic only.
- **"Fun" fonts** — Jovie's audience is world-class touring DJs who take themselves seriously. Typography should be utilitarian, clean, and modern.

### Product UI Taste

- Jovie app surfaces should feel calm, dense, and expensive, not loud or overcomposed
- Linear is the baseline: small text, tight vertical rhythm, restrained emphasis, and very selective use of borders
- Hierarchy should come primarily from layout and typography, not from uppercase text or extra boxes
- If a section still reads clearly after removing its border or eyebrow label, that simpler version is usually the right one
- Hover feedback should stay visual, not positional. Prefer color, border, or shadow changes. Do not make the interface jump on hover unless the motion communicates direct manipulation.
- Before shipping a UI, run this check: does it look like a generic AI-generated SaaS mockup? If yes, remove chrome until it feels native to Jovie

### Icon and Text Alignment

- **Geometric centering is the default** for icon-and-text pairs and icon controls. It is the stable choice for Lucide and other arbitrary web SVGs, whose CSS baseline is synthesized rather than a compatible typographic metric.
- Use **baseline alignment only when both items expose meaningful, compatible baselines**. Apple SF Symbols are the model: they carry baseline information and are designed to align with adjacent text. Do not infer that guarantee for arbitrary SVG assets.
- A component may apply a **1–2px optical correction** only after screenshot evidence at the affected sizes and in both light and dark themes. Put that correction in the shared primitive, helper, or token that owns the pairing, never in a call-site margin or translate utility.
- Optical correction must preserve the control's box, hit target, and layout geometry. It is static, never a hover effect or other motion.

### Ovie Ops Cockpit Guardrail

Ovie UI/UX work must use the make-interfaces-better path: load gstack `/design-review`, load `design-taste-frontend` where available, and run the checklist in `docs/ovie-design-guardrails.md`.

Before changing Ovie UI, include the Design Read line:

`Reading this as: <page kind> for <audience>, with a <vibe> language, leaning toward <design system or aesthetic>`

Ovie should read as a macOS ops cockpit: dense but calm, fast, native-feeling, and focused on operator decisions. Do not import landing-page patterns, decorative AI-dashboard chrome, oversized hero/card structures, or motion that makes controls jump.

Ovie UI PRs require before/after screenshots or component evidence and explicit pass/fail for hierarchy, spacing, typography scale, visual density, interaction states, contrast, macOS-native affordances, and no layout jank.

---

## Subtraction Principle

This is part of the Tim White canon for Jovie product taste:

- When a surface feels off, remove before adding
- Prefer one strong signal over three medium ones
- Repetition is usually a design bug, not reinforcement
- If a label, layout, or icon already explains the action, remove the extra helper copy or chrome around it
- Fewer containers, fewer borders, fewer badges, fewer variants
- Empty space should create focus, not deadness

### Practical Rules

- Remove duplicated titles, headings, and section labels
- Collapse nested cards when a single surface can carry the structure
- Avoid stacked explanation patterns like eyebrow + headline + helper text unless each layer adds distinct information
- Default to one primary action per region
- When auditing a UI, ask:
  - what can be deleted?
  - what can be merged?
  - what is repeating work already done by another element?

### Canonical Test

If removing an element makes the screen clearer and does not reduce comprehension, that element should stay removed.

---

## No dead ends

JOV-INV-046. Every rendered control works in the current runtime. A control that cannot work here is not rendered.

- Decide with a capability check: desktop or web or iOS, browser support, entitlement. Render nothing when the check fails.
- Do not explain the absence. Banned copy: "not available", "unavailable", "not supported", "coming soon", "check back", "use X instead", "only available on Y".
- Do not ship a disabled control with no actionable reason (`title`, `disabledReason`, or `aria-describedby`), an empty or no-op handler, `href="#"`, or a link to a route that does not exist.
- Allowed: a permission or entitlement prompt that leads to a working path, and a transient error that offers retry. Mark a deliberate exception with a `dead-end-ok: <reason>` comment on the same or previous line.
- `pnpm design:no-dead-ends:check` fails new violations. Grandfathered findings live in `packages/copy/dead-ends.baseline.json` and only shrink (`pnpm design:no-dead-ends:update`). If a dead end can still reach a user, call `trackDeadEndShown(surface, reason)`.

The agent checklist is `.claude/rules/ui.md`. The canon statement is JOV-INV-046 and `canon/PRODUCT.md`.

---

## Color System

> **Canonical source:** Pen node **ZiaWI** (`ziawi-color-sot-v1` in
> `apps/web/design/ziawi-color-sot.json`). React OKLCH and CSS project those
> hexes. Do not invent a parallel React-only color root. When a locked color
> changes, update the ZiaWI SoT, then the OKLCH projection, CSS emitter, and
> these tables in the same PR.

### Theme Generation

Three input variables generate the entire palette:

```css
--theme-base-hue: 282;       /* Blue-purple neutral foundation */
--theme-base-chroma: 0.015;  /* Very low — nearly neutral grays */
--theme-contrast: 65;        /* 0–100 contrast scale */
```

### App Colors — Light Mode (System B)

Text secondary/tertiary/quaternary follow the **cinematic depth** ramp
(founder-locked, Tim, 2026-09-25): one big step down from primary, then a
compressed ordered tail. Each light value is ≥4.5:1 against white, and the
tail also clears 4.5:1 on the table row hover/selected tints in both themes
(JOV-7861, `tests/unit/design-system/table-row-state-contrast.test.ts`); secondary
and tertiary are also gated at 4.5:1 against `--color-bg-base`/`surface-1` by
`contrast-pairs.config.json` (dark values follow the same ramp via the
Noir Ion anchors below).

| Token | Value | Hex approx | Usage |
|-------|-------|-----------|-------|
| `--color-bg-base` | `#F3F4F6` | canvas | Page / canvas |
| `--color-bg-surface-0` | `#F9FAFC` | shell | Sidebar / chrome |
| `--color-bg-surface-1` | `#FFFFFF` | card | Cards / content |
| `--color-bg-surface-2` | `#FFFFFF` | elevated | Hover / raised |
| `--color-bg-surface-3` | `#FFFFFF` | floating | Pressed / overlays |
| `--color-bg-primary` | `lch(98.94% 0.5 282)` | `#fcfcfd` | Primary content area |
| `--color-bg-secondary` | `lch(95.94% 0.5 282)` | `#f3f3f5` | Secondary surfaces, sidebar |
| Text primary | `lch(9.894% 0 282)` | `#0c0c0c` | Headings, primary text |
| Text secondary | `#5A606A` | `#5a606a` | Body text, labels |
| Text tertiary | `#626872` | `#626872` | Descriptions, meta |
| Text quaternary | `#646A72` | `#646a72` | Placeholders |
| Border subtle | `oklch(0% 0 0 / 6%)` | — | Dividers |
| Border default | `oklch(0% 0 0 / 10%)` | — | Borders |
| Border strong | `oklch(0% 0 0 / 18%)` | — | Emphasis |
| Accent / focus | `#11AFFF` | ion | Focus rings, active states, links |

### App Colors — Dark Mode (System B · **Jovie Noir Ion**, JOV-4635)

Dark mode is the authenticated product default. Neutral near-black graphite
carries structure; bright color is sparse intent (~90% neutral / 7% soft accent
/ 3% bright accent). Neon is seasoning. Canonical hexes live on Pen node ZiaWI
(`ziawi-color-sot-v1`). `--noir-ion-*` in `apps/web/styles/design-system.css`
projects that node into product tokens (rollback path: remap product tokens to
prior anchors without a second theme provider).

| Role | Anchor | Product token(s) | Usage |
|------|--------|------------------|-------|
| Canvas | `#030406` | `--color-bg-base`, `--color-bg-page`, `--linear-bg-page` | App page |
| Shell | `#07080A` | `--color-bg-surface-0`, sidebar rgb `7 8 10` | Sidebar / chrome |
| Card | `#131417` | `--color-bg-surface-1`, `--app-shell-content-surface` | Cards / content |
| Elevated | `#1A1B1E` | `--color-bg-surface-2` | Inputs, raised |
| Floating | `#232427` | `--color-bg-surface-3` | Modals, tooltips |
| Text primary | `#F5F7FB` | `--color-text-primary-token` | Body / headings |
| Text secondary | `#A0A5AF` | `--color-text-secondary-token` | Labels |
| Text muted | `#9DA2AC` | `--color-text-tertiary-token` | Meta |
| Text tertiary | `#8C939E` | `--color-text-quaternary-token` | Placeholders |
| Text disabled | `#77839D` | `--color-text-disabled-token` | Disabled |
| Text inverse | `#020307` | `--linear-text-inverse` | On light CTAs |
| Border subtle | `rgba(168,176,195,.10)` | `--color-border-subtle` | Dividers |
| Border default | `rgba(168,176,195,.16)` | `--color-border-default` | Borders |
| Border strong | `rgba(199,237,255,.26)` | `--color-border-strong` | Emphasis |
| Focus / selection | Ion `#11AFFF` | `--color-accent`, `--color-border-focus` | Focus, links, active nav, selection |

**Accent semantics (founder-locked 2026-09-09–10, exactly six):**

| Role | Hex | Soft | Meaning |
|------|-----|------|---------|
| Ion (blue) | `#11AFFF` | `rgba(17,175,255,.12)` | Focus, active nav, links, selection; rotation slot 1 on backgrounds |
| Ultra (violet) | `#8E56F5` | `rgba(142,86,245,.12)` | Agent intelligence or ranking state; rotation slot 2 on backgrounds |
| Pulse (pink) | `#F52BB5` | `rgba(245,43,181,.12)` | Launch or creative-status state; rotation slot 3 on backgrounds |
| Mint (green) | `#3FFA8B` | `rgba(63,250,139,.12)` | Success status only, beside a word or icon. Never an accent. Aqua aliases this hex. |
| Orange | `#FF7800` | `rgba(255,120,0,.12)` | Warning status only, beside a word or icon. Never an accent or a rotation slot. Gold aliases this hex. |
| Red | `#F72A36` | `rgba(247,42,54,.12)` | Danger / error status only, beside a word or icon. Never an accent. Flare aliases this hex. |

CTAs remain high-contrast light pills (not saturated Ion fills) per the
neutral-CTA rule. Ion carries focus, links, selection, and active navigation.
Every status also uses text, icon, shape, or pattern — color alone never carries meaning.

Accent color follows the founder rotation rule (Tim, 2026-09-26; mood and
light-only update 2026-11-22). The short contract is "Accent pack" in
[.claude/rules/ui.md](../../.claude/rules/ui.md#accent-pack). It applies
app-wide: web, mobile web, iOS, macOS, marketing, and public profiles.

- **Neutral by default.** Color appears only through the rotation below. The
  interactive focus/link accent never rotates. Red and green keep their status
  meaning. CTAs stay neutral high-contrast pills.
- **Light, not paint.** Supersedes the earlier "background only" bullet. An
  accent shows up as an edge, ring, dot, underline or glow, or at most as a
  faint soft (.12) tint behind a single peer item. Never a solid fill on a
  card, section, panel or button. Text and CTAs stay neutral, except the
  focus/link ion.
- **Neutrals dominate, peers stay equal.** Greys, black and white make up most
  of every screen. Accents are small, and no accent carries more weight than
  its peers: same tint and size per item.
- **Rotate only to encode.** A section gets one accent. Rotate accents only
  when each color encodes a distinct series or value (bars per company,
  metrics per value, chart marks with the rest black and white). One
  highlighted item among peers, like the picked pricing card, gets the one
  accent and the rest stay neutral (Tim, 2026-12-14; `.claude/rules/ui.md`
  accent rule 4).
- **Visual-order rotation.** When rotating, assign blue (Ion) → purple (Ultra) →
  pink (Pulse) in reading order. Two adjacent items never share an accent.
  Accents are blue, purple and pink only. Orange, green and red are never
  accents at any set size: they mean status, beside a word or icon
  ([taste sheet](./TASTE.md) rules 5 and 7).
- **Image anchor.** When a card carries album art, release artwork, or a photo,
  choose the accent that best complements the image by color theory, and reject
  accents that clash with it (skin tones included). That choice anchors the
  rotation, and the next section cannot reuse it.
- **One accent per gradient.** A gradient, shader, or background uses one
  accent only, never two in the same section. Its central hue is the exact accent
  token value, with the most weight there. Other stops are shades of that hue.
- **Saturation is the contrast lever.** Colors are OKLCH. When the foreground
  needs to pop, lower chroma only (keep lightness and hue), by an optically
  equal amount across accents. Behind album art or a profile picture,
  desaturate strongly so the art wins. Text-only cards keep more chroma.

Never use accent title text as ornament or put a decorative icon on a colored square.

Specimen: Storybook `Design System/Noir Ion Specimen`.

### Marketing Colors (Dark by Default)

**No brand color.** Black, white, and gray are the brand. The restraint is the identity.

| Token | Value | Usage |
|-------|-------|-------|
| Background | `#000000` | Pure black |
| Primary text | `#F7F8F8` | Headlines, primary |
| Body text | `#A2A7AF` | Paragraphs |
| Muted text | `#8A8F98` | Nav items, secondary |
| Quaternary text | `#62666d` | Subtle, disabled |
| Primary CTA bg | `#ffffff` | White-on-black (Apple approach) |
| Primary CTA fg | `#08090a` | Dark text on white button |
| Secondary CTA bg | `transparent` | Glass with white border |
| Secondary CTA fg | `#F7F8F8` | White text |
| Login button bg | `rgba(255,255,255,0.1)` | Subtle glass |
| Header bg | `transparent` | Blur backdrop |

### Generated Brand Imagery - Scene Palette v1

Founder-approved 2026-08-21: **the camera must find the palette**. For
Jovie-owned, intentionally art-directed or generated brand imagery, every
high-salience controllable color must be chosen as a physically plausible
Jovie scene hue or low-chroma neutral before capture/generation. Human biology
and identity-bearing objects keep truthful real-world color.

This does **not** change production UI hue anchors. The UI keeps the current
Noir Ion anchors; generated scene work uses softer scene references so color
can exist as light, material, wardrobe, set dressing, and atmosphere.

| Role | Current UI anchor | Scene reference | Hue corridor |
|------|-------------------|-----------------|--------------|
| Ion | `oklch(71.95% 0.1626 240.25)` / `#11AFFF` | `oklch(72% 0.14 240)` / `#3FAFF3` | 220-258 |
| Ultra | `oklch(59.95% 0.2254 294.86)` / `#8E56F5` | `oklch(70% 0.15 296)` / `#A789F0` | 276-314 |
| Pulse | `oklch(66.00% 0.2586 345.13)` / `#F52BB5` | `oklch(71% 0.19 340)` / `#EB6AC6` | 322-358 |

Operational source: `apps/web/data/marketing/imageColorPolicy.ts`
(`jovie-image-color-policy/v1`). That policy owns Scene Palette v1, the
neutral rule, protected classes, reflection/source consistency, subject
separation, skin/material protection, failure actions, and the post-merge
30-image validation tier.

Rules:
- Controllable wardrobe, props, furniture, paint, locations, signage,
  practical lights, vehicles, and set dressing use a scene hue or low-chroma
  neutral before generation/capture.
- Natural, biological, semantic, safety, cultural, trademark, creator-owned,
  and identity-bearing colors stay truthful.
- A conflicting protected object is reframed, replaced, removed, reduced in
  salience, or rejected. It is never falsified with recoloring.
- Emitted light, spill, haze, glass, chrome, puddles, and reflections must
  agree with one physically plausible source.
- Subject/background separation is evaluated through OKLCH lightness, chroma,
  hue, wardrobe, edge light, focus, and composition. No material is banned by
  default.
- Skin keeps believable hue, texture, pores, and local specular response.
  Prevent oily or clipped highlights through lighting, exposure, material,
  makeup, and restrained local correction.
- Grading is restrained finishing. It cannot fake set design or rewrite
  material response.
- Saturated green, yellow-green, orange, and red are not decorative
  controllable scene colors. Protected real-world occurrences remain truthful
  and visually subordinate, or the composition changes.

### Semantic feature colors (never decorative)

These colors identify named product states or data categories. They are never
used to decorate a section, CTA, title, icon, or emoji. Dark values follow Noir
Ion (JOV-4635).

| Token | Light | Dark (Noir Ion) | Feature |
|-------|-------|-----------------|---------|
| `--accent-analytics` | `#11AFFF` | `#11AFFF` (Ion) | Analytics |
| `--accent-conv` | `#8E56F5` | `#8E56F5` (Ultra) | Conversion / agent |
| `--accent-beauty` | `#F52BB5` | `#F52BB5` (Pulse) | Beauty/Design |
| `--accent-links` | `#3FFA8B` | `#3FFA8B` (Mint; aqua alias) | Retired as an accent; success status only |
| `--accent-speed` | `#3FFA8B` | `#3FFA8B` (Mint) | Retired as an accent; success status only |
| `--accent-pro` | `#FF7800` | `#FF7800` (Orange) | Retired as an accent; warning status only |

Mint and orange feature accents break [taste sheet](./TASTE.md) rules 5 and 7.
Use them for no new feature; existing uses are the baseline to remove.

**Usage rules:**
- Assign an accent only to a named semantic state or data category
- Never use accent colors on CTAs, brand identity, icon backgrounds, ordinary feature titles, or decorative elements
- Feature accents are defined in `design-system.css` (lines 572-588 light, 840-856 dark, 1395-1401 aliases)

### Gray Scale (Radix-style)

Pure neutral HSL — no hue tint. Used across both systems.

| Token | Value | Approx hex |
|-------|-------|-----------|
| `--gray1` | `hsl(0, 0%, 99%)` | `#fcfcfc` |
| `--gray2` | `hsl(0, 0%, 97.3%)` | `#f8f8f8` |
| `--gray3` | `hsl(0, 0%, 95.1%)` | `#f3f3f3` |
| `--gray4` | `hsl(0, 0%, 93%)` | `#ededed` |
| `--gray5` | `hsl(0, 0%, 90.9%)` | `#e8e8e8` |
| `--gray6` | `hsl(0, 0%, 88.7%)` | `#e2e2e2` |
| `--gray7` | `hsl(0, 0%, 85.8%)` | `#dbdbdb` |
| `--gray8` | `hsl(0, 0%, 78%)` | `#c7c7c7` |
| `--gray9` | `hsl(0, 0%, 56.1%)` | `#8f8f8f` |
| `--gray10` | `hsl(0, 0%, 52.3%)` | `#858585` |
| `--gray11` | `hsl(0, 0%, 43.5%)` | `#6f6f6f` |
| `--gray12` | `hsl(0, 0%, 9%)` | `#171717` |

### Semantic Status Colors

Mint = success, Orange = warning, Red = danger. Authored OKLCH lives in
`apps/web/design/oklch-palette.json`; hex is the sRGB lock. Dark accents use
hue-specific energy bands (no equal-lightness target, no pastel chroma cap).
Derived colors are equal-step interpolation or symmetric focals only; gradients
must declare those endpoints. Elevation is `surface-0`…`surface-3` (dark
recessed→raised; light peaks at surface-1). Guard: `pnpm design:oklch-palette:check`.

| Token | Light OKLCH | Dark OKLCH | Usage |
|-------|-------------|------------|-------|
| Success (Mint) | `oklch(61.72% 0.1624 146.43)` | `oklch(81.65% 0.1857 155.04)` | Confirmations |
| Warning (Orange) | `oklch(77.03% 0.1741 64.05)` | `oklch(86.15% 0.1423 82.66)` | Cautions |
| Danger (Red) | `oklch(61.14% 0.2422 24.90)` | `oklch(71.03% 0.1852 14.41)` | Errors, destructive |

---

## Spacing

**Base unit:** 4px

| Token | Value | Usage |
|-------|-------|-------|
| space-1 | 4px | Tight gaps (icons, badges) |
| space-2 | 8px | Button gaps, inline spacing |
| space-3 | 12px | Content padding, list gaps |
| space-4 | 16px | Card padding, form gaps |
| space-5 | 20px | Section inner spacing |
| space-6 | 24px | Card gaps, group spacing |
| space-8 | 32px | Large gaps |
| space-10 | 40px | Content gaps (small) |
| space-12 | 48px | Footer padding |
| space-16 | 64px | Content gaps (medium) |
| space-20 | 80px | Section padding (medium) |
| space-24 | 96px | Section padding (large) — marketing standard |
| space-28 | 112px | Extra-large sections |
| space-32 | 128px | Hero spacing |
| space-40 | 160px | Maximum section spacing |

### Section Padding

| Size | Padding-top | Padding-bottom | Usage |
|------|-------------|----------------|-------|
| Small | 56px | 56px | Compact sections |
| Medium | 80px | 80px | Standard sections |
| Large | 120px | 120px | Hero, key sections |

### Container Widths

| Token | Value | Usage |
|-------|-------|-------|
| Marketing canonical | 1298px | **All boxed marketing content** — header, hero, every section. One width. |
| Prose | 680px | Long-form text |
| Pricing grid | 1024px | Pricing layout (intentional narrow) |

**Rule:** All marketing sections use the canonical width (`var(--ds-public-content-max)` / `max-w-public-content`). Full-bleed sections explicitly break out. No more mixed widths.

Legacy aliases (`--linear-content-max`, `--public-content-max-page`, `--public-content-max-landing`) all resolve to `--ds-public-content-max` (1298px). Prose uses `--ds-prose-max` (680px).

---

## Borders & Radius

### Border Radius

| Token | Value | Usage |
|-------|-------|-------|
| xs | 2px | Tags, tiny elements |
| DEFAULT | 4px | Legacy/default non-control consumers; not the marketing pill contract |
| sm | 8px | Badges, issue rows, small cards |
| md | 10px | Inner cards, drawer cards, properties panels |
| lg | 12px | App shell frame, content surface cards |
| xl | 16px | Large decorative elements |
| pill | 9999px | App buttons, inputs, controls, tab buttons |

Decorative icons and emoji receive no border, ring, circular plate, or badge
container. Meaningful status badges and interactive icon buttons may use their
canonical semantic or hit-target treatment; the icon itself is not decorated.

### App Shell Radius

| Token | Value |
|-------|-------|
| App shell gap | 8px |
| Inner cards | 10px |
| Nested cards | 8px |
| App item | 8px |
| App menu | 16px surface, 4px inset, 12px rows |
| App shell frame | 12px |
| App control | 9999px (pill) |

---

## Shadows

### Light Mode

| Token | Value | Usage |
|-------|-------|-------|
| sm | `0px 4px 4px -1px #0000000a, 0px 1px 1px 0px #00000014` | Subtle depth |
| md | `0 3px 8px #0000001a, 0 2px 5px #0000001a, 0 1px 1px #0000001a` | Cards |
| lg | `0 4px 40px #00000014, 0 3px 20px #0000001a, 0 2px 6px #00000014, 0 1px 1px #0000000f` | Elevated |
| xl | `0 5px 50px #00000033, 0 4px 30px #00000033, 0 3px 10px #0000001a` | Modals |
| card | Ring border + soft depth (Linear signature) | Cards |
| button | Layered shadow — `0px 8px 2px` through `0px 0px 1px` | Buttons |

### Dark Mode

| Token | Value | Usage |
|-------|-------|-------|
| sm | `0px 4px 4px -1px #0000000f, 0px 1px 1px 0px #0000001e` | Subtle |
| card | `rgba(0,0,0,0.2) 0px 0px 0px 1px, rgba(0,0,0,0.4) 0px 2px 4px` | Ring + depth |
| elevated | `rgba(0,0,0,0.2) 0px 0px 12px inset, rgba(0,0,0,0.2) 0px 4px 24px` | Modals |

---

## Motion

### Dominant delight policy

The executable authority for dominant-delight ceilings, progressive delivery,
and the intentionality gate is
[`packages/ui/theme/motion-policy.ts`](../../packages/ui/theme/motion-policy.ts).
Its numeric limits are maximums after taste approval, never prompts to add
motion. Zero dominant delight is always valid. Count content-bearing sections
only; the global header and footer are outside the count, while a distinct proof
strip or footer CTA counts as a section. Functional
transitions explain state, while dominant delight intentionally attracts
attention. Static value may ship independently; editorial and video tiers may
always be deferred.

### Two-tier intent (canonical)

Most surfaces should pick from one of these two intent tokens, not from the
raw scale below. The intent tokens encode "what the move means," which keeps
the app feeling consistent even as new components land.

| Token | Duration | Easing | Use for |
|-------|----------|--------|---------|
| **subtle** (`duration-subtle ease-subtle`) | 150ms | `cubic-bezier(0.4, 0, 0.2, 1)` | Hover, focus, color, icon swap, toast, button press, anything micro |
| **cinematic** (`duration-cinematic ease-cinematic`) | 420ms | `cubic-bezier(0.22, 1, 0.36, 1)` | Side drawers, audio player open/close, modal entry, chat composer surface morph, anything reveal-class |

These are surface-side aliases of `--ds-motion-*` tokens (DS_FOUNDATION_V1).

### Interaction feedback

- Frequent actions normally finish end-to-end within two deliberate
  activations, and in one when their input is already complete. A capture may
  use one activation to start and one to finish and submit. A third step is an
  exception, never an unexamined default: name review, safety, ambiguity,
  irreversible impact, or recovery, make that reason visible or documented,
  and encode it in the surface's executable interaction contract or focused
  behavior test. Editing after voice capture is a recovery path; successful
  capture submits on its finishing activation.
- Press feedback uses the shared `--scale-press` token. The canonical value is
  `0.98`: enough tactile response to register without visible shrink or jump.
  **SoT lock (Drift W1 / T0.5):** web `design-system.css` owns `--scale-press:
  0.98`; iOS/macOS must project the same value (native implementation track
  T4.1). `0.96` and hardcoded active scales are forbidden forks.
- Press compression is opt-in. Use it only when an action has no immediate
  visible response; dropdowns, accordions, tabs, toggles, and rail controls
  already communicate their state change and must stay geometrically static.
- Shared interactive primitives apply the token once when opted in. Feature
  code must not add its own `whileTap` scale or hardcoded active scale.
- Hover and focus feedback do not scale controls. Use semantic surface, text,
  border, opacity, or shadow changes that preserve geometry.
- `prefers-reduced-motion: reduce` disables press transforms. Components that
  intentionally opt out use the shared Button `static` contract.

**Rule of thumb:** if the user's eye has to track the move (panel sliding in,
surface growing), it's cinematic. If the user notices it only as feedback
(button color change, focus ring), it's subtle. Never invent a third tier
for one-off cases — pick the closest intent and live with it.

**Persistent ambient UI** (e.g. `PersistentAudioBar` mount-in) sits between
the two; 200ms is acceptable but new components should choose one of the
two intent tokens unless there's a reason.

### Raw scale (legacy / specialized)

Avoid in new code; prefer the intent tokens above.

| Token | Duration | Usage |
|-------|----------|-------|
| instant | 50ms | Immediate feedback |
| fast | 100ms | Hover states, toggles |
| normal | 160ms | Buttons, transitions |
| slow | 250ms | Panels, reveals |
| slower / slowest | 350ms | Complex animations |

**Header blur:** 20px backdrop-filter.

**Reduced motion:** Respects `prefers-reduced-motion: reduce` — every
duration token (subtle, cinematic, and raw scale) drops to 0ms automatically.

---

## pill-state-continuity

The Button pilot is functional feedback under the existing motion policy.
`pendingPresentation="morph"` opts text pills into a controlled
`actionState="idle|pending|success|error"`; existing `loading` also supplies
pending. Default buttons, Slot links and IconButton retain their presentation.
`stateLabels` supplies localized pending, success, error and retry messages.

| Transition | Purpose and geometry | Tokens | Suppressed motion |
| --- | --- | --- | --- |
| Idle → pending | Fade the label first; converge both round caps on the slot center. Center fill compresses independently; glyphs never scale. Final face is exactly 28×28 CSS px. | `--duration-fast` label/delay, `--duration-subtle` travel, `--ease-in-out` travel, `--ease-subtle` opacity | Keyboard: immediate substitution. Reduce Motion: centralized zero-duration tokens; static spinner ring. |
| Pending → success | Replace the spinner with an opacity-only check; keep the circle when the destination replaces the action. | `--duration-subtle`, `--ease-subtle` | Immediate check; no bounce or re-expansion. |
| Pending → error → retry | Reopen the same pill, expose Retry, announce the failure and keep native keyboard activation. | `--duration-subtle`, `--ease-in-out`; `--duration-fast` label | Immediate replacement in the same slot. |
| Any → idle/new pending | Interrupt and retarget CSS transitions from their current paint. No completion or minimum progress timer. | Same tokens | Immediate substitution. |

The native button reserves the larger idle/retry label footprint and an actual
44px minimum hit container. Its focus ring stays on that container. A full-width
CTA reserves its responsive width in every state; only the cap and fill transforms
change. Labels truncate visually within narrow slots while retaining their full
accessible name. Browser zoom scales the entire CSS geometry together.
Round caps reuse variant fills; the three paint pieces omit inset shadows and
border strokes to avoid internal seams. This opt-in presentation does not claim
an existing idle Pen master; promotion needs the existing Pen owner's readback.

Pending is semantic immediately and blocks repeat activation without disabling
the focused native button. Only spinner presentation waits one resolved
`--duration-subtle` token; dispatch never waits. One sibling live region owns
loading/complete/error messages; spinner and painted labels are hidden from
assistive technology. Do not add a toast announcing the same status.

The caller owns authoritative operation truth and stale-result rejection. The
production pilot is the text `CopyToClipboardButton`: `useClipboard` sets real
pending immediately, locks duplicate writes and uses a generation guard for
reset/new-request/unmount. Success stays a check until the next activation;
failure remains an explicit Retry. Icon-only clipboard controls retain their
current presentation. No success is inferred from elapsed time.

Preview: `shadcn/Button → Pill State Choreography` exposes manual resolve/reject/
reset inputs, plus `Action State Matrix` covers static states. The production
component is also available at `Dashboard/Molecules/CopyToClipboardButton`.
Vitest exercises semantics, timers and stale requests; the Storybook Playwright
spec samples painted intermediate caps, centering, focus and stable bounds in
both themes, RTL, narrow full-width slots and 200% scale. These local proofs are
not production or physical Mobile Safari certification; [JOV-8394](https://linear.app/jovie/issue/JOV-8394)
tracks those receipts through JOV-7713 and the coordinated Pen readback.
[JOV-8395](https://linear.app/jovie/issue/JOV-8395) tracks the remaining family
vocabulary after pilot acceptance. Expansion remains with the approved family
owners, including JOV-8179 for segmented selection and JOV-8182 for tooltips.

**Ship now:** opt-in Button and one truthful clipboard pilot. **Re-evaluate
when:** JOV-7713 records production quality acceptance. **Then:** adopt the
accepted family contracts in their existing owners; keep chat-motion and shell
RailMotion as their current sources of truth.

---

## App IA & Page Scaffold

The authenticated product has one shell and one reviewed default navigation.
`apps/web/components/features/dashboard/dashboard-nav/config.ts` is the code
source of truth; this table records the founder-approved root, utilities, and
contextual model rendered by the canonical customer shell. Settings and OV operator tools are contextual
or mutually exclusive surfaces, not additions to the four-item root IA.

| Group | Item | Canonical destination | Behavior |
|-------|------|-----------------------|----------|
| Primary | Home | `/app` | Opens the opportunity and attention queue without exposing its internal entity model |
| Primary | Identity | `/app/presence` | Owns bio, profile, social, contact, and search representation |
| Primary | Work | `/app/library` | Owns releases, videos, merch, products, events, writing, campaigns, and shareable links |
| Primary | Audience | `/app/contacts?tab=audience` | Opens the audience context inside the Contacts workspace (sole Audience door; C3) |
| Utility | Home (bell) | `/app` | Compact shell action for pending opportunities and runtime attention; same Home root as the rail row |
| Utility | New Chat | `/app/chat` | Compact shell action that starts a conversation |
| Contextual | Links | `/app/chat?panel=profile` and existing destination routes | Represents or distributes Identity and Work without becoming a third top-level concept |
| Contextual | Insights | Existing insights routes / chat cards | Same Audience job as contextual views — not an alternate root (C3) |
| Contextual | Events, Products, Releases, Videos, and other entities | Existing workspace routes and entity rails | Materialize as concrete Work filters or in-context views instead of permanent peer rows |

Any permanent IA change must update `primaryNavigation`, its exact structure
test, this table, and the route coverage test in the same change. Desktop and
mobile navigation derive from the same ordered item identities.

One data model supports many contextual views. Users navigate by the job they
are completing; they do not need to understand Jovie's internal entity graph.

### Five Page Types

| Type | Canonical scaffold | First action contract | Route rule |
|------|--------------------|-----------------------|------------|
| Home / work queue | Shell root + opportunity stack | The first actionable card exposes its decision; do not add a competing page-level CTA | `/app` is the signed-in Home |
| Conversation | Chat workspace + composer | Focus the composer or the next required prompt; the composer owns the primary action | `/app/chat` and `/app/chat/[id]` |
| Collection / workspace | `PageShell` + `PageToolbar` + framed content | Put at most one primary pill CTA at the toolbar end; filters, display, and navigation stay secondary/ghost | Use the canonical workspace route, never a new alias stub |
| Entity detail | `EntityRail` inside the current workspace | Reference a row action by ID for the next step | Entity detail is rail-only; selecting a row must not create a second page scaffold or page-level entity route |
| Settings | Settings shell/sidebar + `SettingsSection` | The first editable control begins the flow; one save/confirm action owns primary emphasis | Use the canonical `/app/settings/*` route |

Workspace composition has one canonical `px-3` left optical seam in shared
primitives. The breadcrumb/title, toolbar edge, table or list first-column
content, and status/footer rows all resolve to that seam. Do not tune those
edges independently per page.

The **first-action contract** means the first viewport communicates exactly one
next useful action. A page may have many available controls, but it must not
present multiple primary pills, duplicate the same CTA across header/body/footer,
or hide the first action behind redundant explanatory chrome. Empty, loading,
error, and populated states reserve the same action slot so the action does not
shift.

### Route Canon

- Canonical routes render their scaffold inside the shared authenticated shell.
- Compatibility redirects are a shrink-only, explicitly baselined exception;
  new `page.tsx` redirect stubs are blocked.
- Search is the unified shell-header input, not a duplicate search page route
  or command-palette popup.
- Release rows and other entity rows open the right detail rail; task workflows
  that are true multi-step workspaces retain their reviewed canonical route.
- Calendar, Tasks, Releases, and other entity/workflow routes remain reachable
  from Work, contextual links, search, Home, or chat. Root placement never
  changes their canonical route contract.
- Reuse the canonical `EmptyState` family. New bespoke `*EmptyState.tsx`
  components are blocked; compose an existing primitive or add a state variant.

### IA Decisions

| Date | Decision | Operating trigger |
|------|----------|-------------------|
| 2026-09-30 | **EVENT: Identity / Work ontology.** The canonical customer root is Home, Identity, Work, Audience. Links represent or distribute Identity and Work. Existing presence and library routes remain canonical compatibility contracts. | **Ship now:** use the paired nouns in navigation and product copy. **Re-evaluate when:** the new telemetry variant has 200 consented activations per measured platform or 14 complete days of evidence, whichever takes longer. **Then:** retain the vocabulary only if destination-ready and short-return rates are no worse and the five audience fixtures do not read Work as tasks or a workspace. |
| 2026-09-29 | **EVENT: Job-level root IA, superseded by JOV-7305 labels and ownership.** The four-slot capacity and contextual entity model remain valid. | Keep the four-item capacity and shared desktop/mobile source of truth. |
| 2026-07-22 | **EVENT: One authenticated app shell.** Header, sidebar, content frame, and right rail are one system; routes may not introduce a parallel shell. | Ship now: extend the shared shell. Re-evaluate only for a mutually exclusive security boundary that cannot share authenticated navigation. Then: document that boundary before introducing another shell. |
| 2026-07-22 | **Inbox is home.** `/app` renders the opportunity Inbox; JOV-7159 later names this root destination Home while retaining the route and outcome. | Ship now: keep `/app` as Home. Re-evaluate when 30 days of production navigation telemetry shows more than 25% of signed-in home visits immediately leave without an Inbox action. Then: test a different home entry while preserving one shell and one canonical `/app` route. |

## Component Patterns

### Buttons

| Variant | Visual | Use case |
|---------|--------|----------|
| Primary | Solid high-contrast pill, black-on-light and white-on-dark via button tokens | Primary CTAs, submit, confirm |
| Secondary | Subtle surface with 1px border and restrained hover elevation | Secondary actions, toolbar buttons, paired actions |
| Tertiary | Transparent text/button chrome with hover reveal | Low-emphasis actions, row actions, dismiss |
| Ghost | Transparent icon-first control with hover-circle reveal | Icon-only buttons, close, delete, add-row |
| Link | Inline text with underline-on-hover, no control chrome | Inline actions, learn more, view all |

| Size | Height | Usage |
|------|--------|-------|
| Standard app control / standalone CTA | 32px visible | Shared default, including toolbar, filter-row and drawer actions outside the header exception |
| Header control / input-inset logo | 28px visible | Centered in a 32px control slot |
| Icon | 36px square | Icon-only controls |

Destructive actions use `destructive` on any variant. Examples: primary destructive is a red filled button, secondary destructive is a red text/border action, and ghost destructive is a red icon/text control with subtle red hover surface.

The December 1 sizing decision ([JOV-6220](https://linear.app/jovie/issue/JOV-6220))
supersedes the earlier blanket 28px CTA rule. Measure the visible box, the
44px minimum mobile hit target, and the focus ring independently. CTA labels
use medium (`--font-weight-medium` / 510) and the pill radius remains 999.
All text size aliases share the 32px minimum, including the passkey action on
`/ovie/connect`. Allow enlarged labels to grow. Use the header preset only for
controls in a header slot, with 2px above and below. The slot does not set
the title bar height. A 32px action fits a 40px row with 4px on each side.

#### Focused task-action hierarchy

In focused auth, onboarding, connection, and recovery states, visual prominence follows the recommended next step. Alternate routes to the same outcome form one subordinate group and stay progressively disclosed when the normal path does not need them. Peer alternatives use one peer row primitive, regardless of implementation history. Routine cancellation is a separate, visually quiet exit, never a peer CTA.

This is an applicability rule, not a universal button-count cap. Passive and completed states may have no primary action. Safety-critical Stop actions and genuine decision or confirmation dialogs keep their explicit action semantics.

Each focused surface declares its default-state control budget and covers loading, failure, disabled, keyboard, focus, reduced-motion, long-copy, and compact-window states. The desktop auth specialization and deliberate-red / neighboring-green evaluator live in `docs/macos/desktop-auth.md` and `apps/web/tests/unit/design-system/desktop-auth-task-hierarchy-v1.test.tsx`.

### Sidebar (App Shell)

| Token | Light | Dark |
|-------|-------|------|
| Width | 244px | 244px |
| Background RGB | `247 248 248` | `7 8 10` |
| Foreground RGB | `18 18 20` | `227 228 229` |
| Border RGB | `0 0 0 / 0.06` | `255 255 255 / 0.06` |
| Accent RGB | `242 243 245` | `255 255 255 / 0.03` |
| Accent active RGB | `236 238 241` | `168 176 195 / 0.1` |
| Item foreground RGB | `88 90 96` | `214 218 226` |
| Item icon RGB | `122 125 132` | `116 120 128` |
| Muted RGB | `98 104 114` | `107 111 118` |
| Nav font | 12px / weight 510 | — |
| Item font | ~12.5px history / 12px app (`--text-app`) / weight 450 | — |

Linear-scale density (founder lock 2026-09-25): 28px nav/history rows, 16px
sidebar icons, 44px app header everywhere (single token, no separate
"compact" variant). Selected nav row uses the neutral Accent active tint
above with primary-token text — no ion/blue background, no border.
Today/Earlier day headers are sentence case, no letterspacing, 11px medium,
quiet color. The 2026-11-27 lock (`VgcZb/uMNmm`) gives App and Settings one
44px Header, Chat or Back to App, and Search rows, and one 60px account and
playback footer whose 44px row puts the account mark and 28px artwork at x32.

### App Shell Frame

| Token | Light | Dark |
|-------|-------|------|
| Gap | 8px | 8px |
| Radius | 12px | 12px |
| Border | `rgba(0,0,0,0.065)` | `rgba(255,255,255,0.05)` |
| Sidebar seam | `rgba(0,0,0,0.05)` | `rgba(255,255,255,0.05)` |
| Frame seam | `rgba(0,0,0,0.055)` | `rgba(255,255,255,0.04)` |
| Shadow | `0 0 0 1px rgba(0,0,0,0.045), 0 18px 42px rgba(0,0,0,0.055)` | deeper |

### Right Panel Cards

| Token | Light | Dark |
|-------|-------|------|
| Background | `var(--linear-app-content-surface)` (flat — no `color-mix()`) | same token |
| Border | `frame-seam token` (thin left-border divider) | same token |
| Radius | 10px | 10px |
| Layout | Right panel lives inside `<main>` content card — sidebar and panel share one unified card | same |
| Pattern | `EntityRail` with flat sections | same |

### Button Tabs

| Token | Light | Dark |
|-------|-------|------|
| Background | `lch(94.483% 0.5 282)` | `rgba(255,255,255,0.05)` |
| Text color | `lch(9.894% 0 282)` | `lch(100% 0 282)` |
| Border | `lch(0% 0 0 / 0.149)` | `rgba(255,255,255,0.08)` |
| Shadow | `0px 3px 6px -2px lch(0% 0 0 / 0.02), 0px 1px 1px lch(0% 0 0 / 0.04)` | none |
| Icon color | `lch(39.576% 1.25 282)` | `lch(62.6% 1.35 282)` |

### Badges / Tags

| Token | Light | Dark |
|-------|-------|------|
| Background | `rgba(0,0,0,0.06)` | `rgba(255,255,255,0.05)` |
| Border | `rgba(0,0,0,0.06)` | `rgba(255,255,255,0.05)` |
| Text | `oklch(10% 0 0)` | `#F7F8F8` |
| Radius | 8px | 8px |
| Font | 10px / weight 510 | — |

### Row / Table States

| State | Light | Dark |
|-------|-------|------|
| Hover | `oklch(96.2% 0.003 260)` | `rgba(255,255,255,0.022)` |
| Selected | `oklch(94.8% 0.006 260)` | `rgba(255,255,255,0.048)` |

**Geometry (Drift DRI-21 / taste #7, 2026-11-21):** one table row height and one header treatment. Rows use `VirtualizedTableRow` / `presets.tableRow` at **`rowMode='compact'` (40px row / 32px cell content)** across the app and admin. Loading rows and scroll estimates share the dimensions in `lib/constants/layout.ts`. Phone lists use 48px rows with two lines of text. Headers use `UnifiedTableHeader` / `TableHeaderRow` at **`presets.tableHeaderRow` (`h-8` / 32px)** with `presets.tableHeaderCell`. Do not add parallel densities, pixel `rowHeight={N}` callsites, or one-off header row height classes. Owner: `apps/web/components/organisms/table` (not `@jovie/ui`).

### Chat Agent Activity (Tool-Call Rows)

Quiet tool-call / streaming activity in the chat transcript is a first-class System B pattern (GH #13897). It must stay visually subordinate to assistant prose — not a second card chrome family.

| Property | Token / class | Notes |
|----------|---------------|-------|
| Indent | `--system-b-chat-activity-indent` (`space-4`) | One rhythm step in from prose left edge |
| Size | `--system-b-chat-activity-size` (`text-xs`) | One step below chat body (`text-app`) |
| Weight | `--system-b-chat-activity-weight` (`font-weight-book` / 450) | Lighter than prose |
| Color | `--system-b-chat-activity-color` (secondary text) | Meta uses tertiary |
| Surface | `.system-b-chat-activity-feed` + `.system-b-chat-activity-row` | No borders, no nested cards |
| Motion | spin token + `prefers-reduced-motion` | Running icon only; duration tokens |

**Do:** group consecutive tool steps into one indented activity run; reserve row min-height so body/next-step text does not shift layout.

**Don't:** give activity rows `font-semibold`, primary text color, or full-width card chrome. Interactive empty-state CTAs stay on `.system-b-chat-action-card` (elevated). Artifact / confirm result cards use `.system-b-chat-tool-surface*`.

### Confirmations & Destructive Actions

| Action shape | Replacement | When |
|---|---|---|
| Irreversible single-item delete (account, investor link, payment method) | `<ConfirmDialog>` modal, `variant='destructive'` | Default for hard delete and any action with no recovery path |
| Bulk destructive action ≥ 10 items | `<ConfirmDialog>` modal with count-prefixed title | Below the count threshold, prefer one-click + undo-toast |
| Async error / failure feedback | `toast.error("...")` from `@/components/feedback` | Non-blocking; auto-dismisses |
| Async success feedback | `toast.success("...")` from `@/components/feedback` | Show on every successful confirm — silence reads as "did it work?" |
| Reversible single-item action (soft-delete, hide/show, status change) | Optimistic update + undo-toast | Pattern not yet codified — for now use `<ConfirmDialog>` and file a follow-up |
| Native `alert()` / `confirm()` / `prompt()` | **NEVER** | Banned by `biome.json` `noRestrictedGlobals` and CI grep gate |

**Copy rules (earn every word):**
- **Title (sentence case):** name the action and its target. "Delete investor link?" not "Are you sure?"
- **Description (Sentence case):** name the *external* consequence, not the internal record state. "Anyone with this URL will see a 404." not "This will be permanently removed."
- **Confirm button (Title Case):** action verb. "Delete", "Dismiss all", "Cancel subscription" — never "OK" or "Yes"
- **Cancel button:** keep the default "Cancel"
- **Success toast:** terse confirmation, name the action and (where useful) the count. "Investor link deleted", "42 mismatches dismissed"

**Component placement:**
- Render exactly one `<ConfirmDialog>` per surface — at the manager / page-level component, not inside row components. Multiple per-row dialogs cause focus-trap conflicts and a multi-dialog race.
- Drive open-state with a `pendingX: T | null` pattern — single source of truth for "which item is pending."
- For mutations: prefer `mutateAsync` + `await` so the dialog's "Please wait..." state matches the actual network duration.
- Wrap `onConfirm` in try/catch to route success/failure to toasts; the dialog's own `try/finally` already handles state cleanup on throw.

**Mobile (375px iPhone SE):**
- Title and description must not clip; long object names should wrap, not overflow
- Destructive button height ≥ 44pt
- Modal padding may not introduce horizontal scroll

---

## Tooltip eligibility and input

A tooltip supplies a hidden label or a short actionable explanation. Do not
repeat an already readable row title, and do not show keyboard shortcuts inside
tooltips (shortcuts belong in the shortcuts sheet and sidebar metadata). Recheck
rendered title overflow when its container, fonts, title or typography changes,
and close a hint that becomes ineligible. List hints open below/start; sidebar
hints retain their seam. Mouse and hardware-keyboard hints remain available on
hybrid devices. Actual touch activates the control first and leaves no sticky
hint. Essential actions remain visible for coarse/no-hover input.

Tooltip content never outlives its trigger: the shared `@jovie/ui` root closes
it when the trigger unmounts, hides, collapses to zero size, or leaves the
viewport or its clipping container. Tooltip copy is a title of 6 words or fewer
plus at most one sentence of 15 words or fewer, with no claims or how-it-works
explanations; rich content is a list of at most 3 items, never interactive.
`pnpm design:tooltip-copy:check` fails new violations. See
`apps/web/components/atoms/Tooltip.README.md`.

An open interactive menu belongs to its rail through the trigger's ARIA control
relationship, including nested portals. Retain that rail's presentation until
dismissal or detachment, without changing persisted pin intent. Unrelated
portals and the opposite rail do not acquire ownership. Existing warm traversal,
delays, dismissal, focus restoration and rail geometry remain canonical.

## Full-Screen Status Screens

All full-screen takeover screens (offline, global error, root error, public error fallback) share identical layout geometry to prevent layout shift when transitioning between states.

| Property | Value | Notes |
|----------|-------|-------|
| Background | `#0a0a0a` | Shipped status-screen black (e.g. `apps/web/public/offline.html`); intentionally distinct from the app canvas `--color-bg-base` (`#030406`) |
| Text primary | `#ffffff` | |
| Text secondary | `#969799` | Descriptions |
| Text quaternary | `#62666d` | Error IDs |
| Logo | 32px white Jovie icon | `lg` in Logo.tsx scale |
| Body | `min-height: 100dvh; flex center center; padding: 24px + safe-area` | |
| Container | `max-width: 320px; width: 100%; flex column; align center; text center` | |
| Font | Inter + system stack | `font-feature-settings: "cv01", "ss03"` |
| Headline | 18px / weight 590 / -0.02em / line-height 1.3 | |
| Description | 14px / weight 400 / line-height 1.5 | |
| Error ID | 12px / weight 400 | |
| Logo-to-headline gap | 20px | |
| Headline-to-description | 8px | |
| Description-to-buttons | 24px | |
| Button gap | 12px | Flex row, never stacks |
| Buttons-to-error-ID | 20px | |
| Primary button | h-36px, px-16px, pill, bg `#e6e6e6`, text `#08090a` | Hover: `#ffffff` |
| Secondary button | h-36px, px-16px, pill, transparent, border `white/8%` | |
| Focus ring | 2px solid `#11AFFF`, offset 2px | |

**Rules:**
- Logo is a quiet identity anchor, not a hero. 32px maximum on status screens.
- No icons, illustrations, or decorative elements. Logo + text + buttons only.
- Always dark mode (these screens can't access the theme system).
- `offline.html` and `global-error.tsx` must be self-contained (no imports).
- `app/error.tsx` uses inline SVG, not BrandLogo import (resilience over DRY).

**Source files:**
- `apps/web/public/offline.html` (static HTML)
- `apps/web/app/global-error.tsx` (React, inline CSS)
- `apps/web/components/providers/PublicPageErrorFallback.tsx` (React, inline styles)
- `apps/web/app/error.tsx` (React, Tailwind)
- `apps/web/public/sw.js` (service worker, bump `CACHE_NAME` when updating offline.html)

---

## Text Casing

| Context | Convention | Example |
|---------|------------|---------|
| Headings (H1-H4, section and dialog titles) | Sentence case (Tim, 2026-12-14) | "Grow your audience" |
| Marketing display headlines | Sentence case | "Jovie runs your music career." |
| Button labels | Title Case | "Copy Profile Link" |
| Nav / tab labels | Title Case | "Dashboard", "Identified" |
| Column headers | Title Case | "Last Action" |
| Badge / tag labels | Title Case | "Returning", "High Intent" |
| Body text / descriptions | Sentence case | "Share your profile link on social media." |
| Tooltips | Sentence case | "High intent" |
| Toast messages | Sentence case | "Member removed" |
| Dynamic labels | Sentence case (first word capitalized) | "Mobile visitor from London" |

**Anti-patterns:**
- Never ALL CAPS except abbreviations (LTV, SMS, UTM)
- Never lowercase first word of a visible label or heading
- Dynamic strings forming readable phrases must start with a capital letter

**Marketing display exception (founder-directed 2026-07-21):** large Satoshi
display headlines on marketing/public surfaces (homepage hero and section
titles) use sentence case — it reads more editorial and premium at display
sizes. App/UI headings (H1-H4, section and dialog titles) use sentence case
too (Tim, 2026-12-14); buttons, nav, column headers and badges keep Title Case. In JSX,
mark intentional marketing sentence-case headlines with
`{/* ui-casing-allow: marketing display headline */}`.

**Recovery/disclosure exception (Tim, 2026-09-28):** error-recovery UI copy —
titles, retry/dismiss/return actions, and disclosure toggles (a "Show/Hide
details" `<summary>` or button) — uses sentence case, not the default Title
Case for buttons and labels. This follows the shape of
`RECOVERY_COPY` in `apps/web/components/features/feedback/recovery-contract.ts`
("Something went wrong", "Try again", "Error details"): every consumer that
composes or extends those labels (e.g. `` `Show ${RECOVERY_COPY.detailsLabel}` ``,
a "Return to Jovie" fallback action) must keep the full rendered label in
sentence case, not just the shared fragment. Mark instances the linter flags
with `// ui-casing-allow: recovery action sentence case (Tim, 2026-09-28)` (or
the JSX-comment form for a text child).

**Utility:** Use `capitalizeFirst()` from `apps/web/lib/utils/string-utils.ts` for dynamic data.

---

## Canonical Surface Split

| Surface | Routes / entrypoints | Layout / shell | Design system |
|---------|---------------------|----------------|---------------|
| Homepage / chat-intake | `(home)/*`, `components/homepage/*` | `(home)/layout.tsx` with `PublicPageShell` | System B |
| Secondary marketing | `(marketing)/blog/*`, `changelog/*`, `support/*`, `pricing/*`, `launch/*`, `ai/*`, `engagement-engine/*`, `investors/*`, `tips/*` | `(marketing)/layout.tsx` + page-specific nested layouts. `/ai` and `/investors` are live marketing pages excluded from the canonical review set. | Unified system, editorial language |
| Legal / informational | `(dynamic)/legal/*` | Legal layout | Unified system, editorial language |
| Product app shell | `app/(shell)/*` | Authenticated app shell | System B |
| Auth funnel | `(auth)/*` | `AuthLayout` | System B |
| Onboarding funnel | `onboarding/*` | `AuthLayout` with onboarding provider | System B |
| Waitlist funnel | `waitlist/*` | `AuthLayout` | System B |
| Public product surfaces | `[username]/*` (claim, contact, listen, tip, tour, shop, subscribe, notifications, releases) | Username public layouts | System B (public variant) |

### Rules

**Do:**
- Use the editorial marketing language on unified tokens for acquisition, storytelling, launch, and public informational pages
- Use System B for sign-in, account setup, waitlist, dashboard, settings, admin
- Treat public creator pages as public product surfaces
- Document any intentional cross-system borrowing in PR notes

**Don't:**
- Use homepage section primitives on auth, onboarding, dashboard, or settings
- Use dashboard/sidebar/table composition on marketing pages
- Treat all public pages as marketing pages
- Assume pages under the marketing shell should look like the homepage hero

---

## Decisions Log

| Date | Decision | Rationale |
|------|----------|-----------|
| 2026-03-23 | Lock Linear March 2026 refresh as baseline | Start from proven design, evolve into Jovie identity later |
| 2026-03-23 | Stay on OKLCH color space | Linear uses LCH for rendering but OKLCH-like generation; OKLCH is more modern and positions us for theme generation |
| 2026-03-23 | Theme base hue: 282 | Match Linear's March 2026 refresh (shifted from 272) |
| 2026-03-23 | Font weight book: 450 | Linear's default UI weight (was incorrectly set to 400) |
| 2026-03-23 | Two accent colors: #7170ff (app) + #5E6AD2 (marketing CTA) | Linear uses different accent colors for app vs marketing surfaces. **Superseded 2026-04-11** by the neutral-CTA rule ("No brand color (Apple approach)"): CTAs are white-on-black; accent colors are supporting cast for feature differentiation only. |
| 2026-03-23 | Marketing always dark | Linear's marketing pages are dark-only; System A follows this |
| 2026-03-25 | Remove `color-mix()` from content surfaces | Flat `var(--linear-app-content-surface)` renders more cleanly and avoids compositing artifacts |
| 2026-03-25 | Right panel inside `<main>` content card | Matches Linear's unified card layout — sidebar and panel share one card with a thin left-border divider |
| 2026-03-25 | Sidebar: no border, radius, shadow, or backdrop-blur | Flat sidebar sits flush against page background — matches Linear's design (v26.4.72) |
| 2026-03-25 | BrandLogo: `next/image` with dark/light variants | Reverted from inline SVG — `next/image` handles theme-aware loading with proper optimization |
| 2026-04-11 | Marketing typography: Satoshi (display) + DM Sans (body) | Inter is too generic for a music/DJ product. Satoshi 800 provides hierarchy without being flashy. DM Sans is clean body text. |
| 2026-04-11 | No brand color (Apple approach) | White-on-black CTAs. Accent colors are supporting cast for feature differentiation only. Restraint is the brand. |
| 2026-04-22 | Homepage migrated from System A to System B | Chat-intake is product, not marketing. Satoshi-editorial typography on a utility entrypoint was a category error. Lovable, v0, Bolt, and ChatGPT all use one system across homepage and product. System A scope shrinks to editorial surfaces (blog, pricing, changelog, support, legal). Full System A retirement deferred 3 months pending shipping data. |
| 2026-04-22 | Homepage hero typography: Inter 40→48→56px, weight 680 (Linear bold / `font-bold` token) | Replaces Satoshi 800 marketing display. Product-powerful without tipping into marketing-shout. Letter-spacing -2.5% at display sizes. `--font-weight-bold` resolves to 680 (verified at runtime); the plan's initial "try 590 first, 680 if too muted" landed on 680. |
| 2026-04-28 | Homepage hero H1 exception in System B: Satoshi 80px / 600 / -0.045em | Supersedes the 2026-04-22 Inter-only hero decision for `(home)` H1 only. Subhead, CTAs, body, and section headings on the homepage stay Inter. Driven by Frame.io-inspired hero composition where Inter at 80px reads narrow; Satoshi at 600/-0.045em matches Frame.io's FrameGothic computed style spec (verified by getComputedStyle). |
| 2026-04-11 | Canonical 1200px width for all marketing | Fixed inconsistent widths (header 1200px, hero 1120px). **Superseded 2026-06-28** by DS_FOUNDATION_V1 1298px. |
| 2026-06-28 | Canonical 1298px public/marketing width (DS_FOUNDATION_V1) | One width in code + docs. `--ds-public-content-max` is canonical; legacy 1200/1280 aliases resolve to 1298px. Linear.app container parity. |
| 2026-07-02 | Canonical button variants shipped (DS_FOUNDATION_V1 Wave 1) | 5 variants (`primary`, `secondary`, `tertiary`, `ghost`, `link`) + `destructive` prop. 3 sizes (`sm`/`md`/`lg`) + `icon`. 19 surface-specific `system-b-*-button` classes migrated behind a shrink-only ratchet. |
| 2026-07-28 | Icon/text alignment policy (JOV-4511) | Geometric centering is the web default; baseline alignment requires compatible baseline-bearing assets. Optical correction is component-scoped, measured, static, and geometry-preserving. |
| 2026-04-11 | Ban emoji-on-colored-square icons | Replaced with accent color on card title text. Icon-on-square reads as AI slop and cheapens the brand. |
| 2026-04-11 | Ban gold colors | Gold signals prestige-seeking. Not appropriate for Jovie's DJ audience. |
| 2026-06-18 | **Unify on one design system, two languages.** Retire System A; conform whole app to System B tokens. | Founder-directed (supersedes the 2026-04-22 "defer 3 months" note). Target = one token foundation, one palette, one core typeface (Inter), expressed as a compact product language + an editorial marketing language. Aligns with gbrain "design system review" canon ("not two design systems — one system, two languages"). Editorial layouts are preserved; surfaces are reskinned onto System B tokens, each with a `*-system-b-style-guard` test + a global shrink-only ratchet. |
| 2026-06-18 | Retire DM Sans; Inter is the sole body/UI face; Satoshi kept for display only | One core typeface for the unified system. Satoshi remains the single approved display exception (hero / large editorial headings), generalizing the 2026-04-28 homepage-hero exception. DM Sans `next/font` load removed from `app/layout.tsx`; `--font-body` and `--marketing-font-body` repoint to Inter. |
| 2026-09-03 | Public marketing H1s paint at most two visual lines | Layout contract only. Complete authored text remains accessible. Does not land superseded Quiet-hero copy or competing homepage CTAs. |
| 2026-09-10 | Ion / product focus is `#11AFFF` (lighter blue), not `#1F7BF5` | Tim KEEP ~1:26 PT. Ultra/pulse/mint/orange/red stay noir-ion lock hexes. Exactly 5 elevations; no panel. |
| 2026-09-10 | ActionButton / product CTAs: 28px visible, 510, radius 999; mobile 44px hit wrapping the 28px pill | Tim KEEP ~1:26 PT. Not 32-in-44 and not density-32 everywhere. Homepage not rewritten. `#17156` HOLD. `#17453` untouched. |
| 2026-09-10 | Pen node ZiaWI is the canonical color SoT (`ziawi-color-sot-v1`) | Tim add ~1:34 PT. React tokens in #17584 must match ZiaWI. Do not invent a parallel React-only color root. |
| 2026-09-29 | **EVENT: Focused task actions follow the recommended next step.** | Tim review on JOV-6709. Alternate completion paths form one progressively disclosed peer group; routine cancellation is a separate quiet exit. This specializes JOV-6942 hierarchy rules without creating a whole-app control cap. |

| 2026-09-14 | BlogCard editorial titles: full live-text titles, no truncation or global fixed height, per-row subgrid tracks (`data-wrap="editorial-title"`) | Founder decision, PR #17852. Only BlogCard is exempt from heading bounds via the explicit marker + both required subgrid tracks; all other heading bounds remain enforced. |

## Shell

EVENT: icon/emoji glyphs are transparent at rest. Icons sit bare with no frame (`IconGlyphFrame` is retired, `.claude/rules/ui.md`). Keep an interactive parent's focus ring, hit target, accessible name, tooltip, and selected/pressed semantics. Do not put a rounded-square plate behind the glyph. Semantic status badges, avatars, and complete text actions keep their existing contracts. This applies to Jovie, Ovie, and generated marketing previews. EVENT: tooltips share the canonical compact surface, viewport-safe full wrapping, and 300ms discovery/300ms warm-up timing. Default nested providers reuse the app timing scope; explicit isolated notices and fixtures retain their own timing. History titles use single-line ellipsis with reserved date/action tracks; tooltips preserve the full clean display title.

## Entity identity (founder-locked 2026-10-13)

EVENT: one primary shared treatment: circular people, complete square release
art, calendar events. This supersedes tentative square-person wording. Shared
owners handle fallbacks, accessible names and source-backed verification;
density and layout remain supported variants. Provider provenance is not Jovie
verification. See the [owner map and consumer contract](entity-identity.md).
The executable `semantic-entity-identity` invariant lives in `canon/invariants.jsonl`.

## DS_FOUNDATION_V1 canonical decisions

Wave 0 of the DS_FOUNDATION_V1 consolidation locks in the following canonical
semantic aliases. Downstream files and components should consume these instead
of redefining them.

- **Canonical public/marketing width = 1298px** (Linear.app parity).
  Exposed as `--ds-public-content-max` and Tailwind class `max-w-public-content`.
- **Prose exception = 680px** for long-form reading surfaces.
  Exposed as `--ds-prose-max` and Tailwind class `max-w-prose-canonical`.
- **Motion taxonomy:** two intents only.
  - `subtle` — 150ms with `--ds-motion-subtle-easing`. Use for hover, focus,
    color, icon swap, toast. Tailwind: `duration-subtle ease-subtle`.
  - `cinematic` — 420ms with `--ds-motion-cinematic-easing`. Use for drawers,
    modals, audio player open/close. Tailwind: `duration-cinematic ease-cinematic`.
  - Raw durations and easings in route code are forbidden (enforced in Wave 4).
- **Canonical button variants:** `primary`, `secondary`, `tertiary`, `ghost`,
  and `link`. Destructive styling is a `destructive` prop, not a variant.
- **Control sizing:** follow the contextual measurements in [Buttons](#buttons).
  Icon utilities retain their distinct 36px square and 44px hit target.
- **Touch targets (founder-locked 2026-08-20):** enlarge the hit **container**,
  never the visible item. Compact controls keep their visual height; the 44px
  floor is an invisible `::before`/`::after` (or wrapping hit area).
- **Marketing O-mark (founder-locked 2026-08-12):** render the visible mark at
  32px and align it to the same control geometry.

See [`docs/DESIGN_TOKENS.md`](../DESIGN_TOKENS.md#ds_foundation_v1-canonical-decisions)
for the canonical CSS + Tailwind references.

---

## Source-of-Truth File Map

| File | Responsibility |
|------|----------------|
| `apps/web/design/ziawi-color-sot.json` | **Color SoT (`ziawi-color-sot-v1`)** — Pen node ZiaWI hex lock. React projects this file. |
| `apps/web/design/oklch-palette.json` | **OKLCH projection of ZiaWI** — not a color root; hex must match `ziawi-color-sot-v1` |
| `apps/web/design/tokens.json` | **Machine-readable base-token source** — compiler-owned brand, gray, and radius values plus explicit migration divergences; accent hexes project ZiaWI |
| `design.tokens.json` (repo root) | **Phase 2 write-SoT target** — today a generated export (`pnpm design:tokens:export`); Tim owns flip timing; never hand-edit |
| `apps/web/styles/generated/design-tokens.css` | **Generated base-token emitter** — CSS projection of `design/tokens.json`; never hand-edit |
| `apps/web/styles/design-system.css` | **Live semantic emitter** — imports generated base tokens and projects unmigrated semantic/color properties; color hex must match ZiaWI; owns `--scale-press: 0.98` |
| `apps/web/styles/linear-tokens.css` | Deprecated `--linear-*` marketing extract — shrink-only; no new tokens |
| `apps/web/styles/theme.css` | Feature accents & animations only |
| `apps/web/app/globals.css` | Tailwind registration + shared utilities |
| `apps/web/tailwind.config.js` | Tailwind v4 token mapping |
| `apps/web/app/(marketing)/layout.tsx` | Marketing shell |
| `apps/web/components/site/MarketingHeader.tsx` | Marketing header |
| `apps/web/components/site/MarketingFooter.tsx` | Marketing footer |
| `apps/web/components/features/auth/AuthLayout.tsx` | Product-funnel shell |
| `apps/web/components/features/dashboard/dashboard-nav/config.ts` | Reviewed authenticated-shell navigation and rollout insertions |
| `apps/web/components/shell/SidebarNavItem.tsx` | Canonical sidebar row and icon chrome |
| `apps/web/components/organisms/table/molecules/PageToolbar.tsx` | Canonical workspace toolbar and action hierarchy |
| `apps/web/components/homepage/*` | Homepage chat-intake implementation (System B) |
| `apps/web/components/features/home/*` | Legacy marketing-home components (still used by `(marketing)/new/*`) |
| `apps/web/app/(home)/layout.tsx` | Homepage shell — `PublicPageShell` |

---
## No text on text (founder-locked 2026-10-25)

Our text never overlays artwork that carries text. Release heroes show clean
square art and render title and artist below it in normal flow, centred under
the art; the h1 stays in the DOM. Smart links have no card: the column sits on
the page, lit by one hue read from the cover (JOV-17957). Guard:
`apps/web/components/features/release/SmartLinkShell.test.tsx` ("no text on text").
