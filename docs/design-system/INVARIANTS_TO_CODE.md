# Invariants → code (agent design ship path)

Tim 2026-12-07: **Pen is optional design reps**, not a required step before
shipping UI. Agents implement from **invariants + constraints → code** in
parallel; Pen supports taste and parity when a locked frame exists.

## Before you edit UI

1. Read `DESIGN.md`, `.claude/rules/ui.md`, and the
   [interface rule table](./interface-rules.md) for the surface.
2. Load scoped constraints: `canon/invariants.jsonl` design rows,
   `docs/design-system/anti-slop-rules.json`, marketing invariants when
   relevant, and the executable gates your diff will hit
   (`pnpm design:conformance:gate`, `pnpm design:frontend-skill-check`,
   `pnpm component-ship-gate` for touched components).
3. Implement in code with tokens, shared components, and layout contracts —
   no route-local invention.
4. Prove with the real runner, Storybook or PR visual review artifacts, and
   fix layout shift (empty/populated states) before you call UI done.

## Pen (optional reference)

Use Pen when Tim or an issue asks for art-direction reps, when syncing a
**locked** binding, or when running the prod parity loop
([`PEN_MATCH_LOOP.md`](./PEN_MATCH_LOOP.md)).

- `pnpm design:pen-refs` lists committed stills for bound routes; missing
  locks are **not** a blocker for invariants-first work (exit 0 by default).
  Pass `--require-lock` when parity work must stop without an approved frame.
- `pnpm design:pen-diff` and prod `pen.matches-production` remain merge and
  certification checks where bindings exist; they do not replace invariant
  guards.
- Mutating `.pen` files: `.claude/rules/pen.md` and
  [`DATA_BACKED_SHIP_PATH.md`](./DATA_BACKED_SHIP_PATH.md) — never ship canvas
  blobs through the merge queue.

## Shell search focus (composite fields)

Toolbar and filter-dropdown search must not stack a border **and** a
`focus-visible:ring` on the same control. One `CompositeField` frame owns focus;
the inner text control is `HostDrawnInput` (no standalone `Input`, no raw
`<input>` with ring utilities).

| Surface | Owner | Guard |
|---|---|---|
| Toolbar inline search | `AppSearchField` | `app-search-field-composite-contract.test.ts` (shipped #28239) |
| Filter submenu search | `FilterSearchInput` | `filter-search-input-composite-contract.test.ts` |
| Header / command palette | `HeaderSearchSurface`, `CmdKSearchField`, `PillSearch` | Source uses `HostDrawnInput` inside `CompositeField` |

Work list/footer jank ratchets live in sibling PR #28242 — do not duplicate
that table here.

## Summer lane (do not duplicate here)

The fifteen **design-system audit invariants** under parent
[JOV-16948](https://linear.app/jovie/issue/JOV-16948) (focus, loading, links,
empty states, typography, tooltips, and related product fixes) are owned by
Summer’s throughput lane. This file and Pen-demotion PRs are **docs and agent
gates only** — they route agents; they do not land those product changes.

## Done means

Green CI on the head you ship, user-visible behavior matches the done-check,
and design debt is recorded (drift ledger, bindings, or a follow-up issue) —
not “waited for Pen first.”

## Work surface (`/app/library`) ratchets

Broader shell crawl invariants live in the DSC-22 lane; these Vitest source
contracts lock the 2026-12-07 Work popover/list/footer fixes without waiting
on Pen:

| Invariant | Ratchet |
| --- | --- |
| Footer account menu opens above the dock trigger with start alignment and collision-aware max height | `USER_ACCOUNT_MENU_FOOTER_PLACEMENT` + `work-surface-ui-ratchet.test.ts` |
| Dense list rows: artwork and status glyph share the 32px row column | `work-surface-ui-ratchet.test.ts` |
| Footer status copy pluralizes the total noun (`21 of 28 Items`) | `library-status-bar.test.ts`, `formatLibraryStatusLabel` |