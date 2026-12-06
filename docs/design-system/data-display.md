# Data display

Tim White, 2026-12-05 (voice): there is one canonical system for displaying
data everywhere, period. A chart on a marketing page, a widget in the app and a
card in chat share the same curves, easing, stroke weights, marks and colour
tokens. The space data occupies, its motion and every state (loading, lazy
loading, empty, error, stale, partial) are designed, never one-offs.

Owners: number formatting `apps/web/lib/format/` (JOV-16686), chart primitives
`packages/ui` charts (see the chart primitives issue), tables
`organisms/table` (`.claude/rules/ui.md` "Tables and lists"), states
`docs/design-system/state-matrix.md`. Frames: Pen brief
[`data-states`](./pen-briefs/data-states.md). Choices still open with Tim sit in
the picks deck and are marked *(pick)*; the recommended default applies until
he picks.

## Study: what we have today (2026-12-05 census)

- 10 chart implementations, each with its own styling: two Recharts admin
  charts (`MetricsChart`, `WeeklyTrendChart`), hand-built SVG for the shell
  `Sparkline`, `ReleaseClicksSparkline`, `ContentChartState`,
  `ProofRankedBarChart` (marketing), `PricingComparisonChart`,
  `ShippingVelocityChart`, `MoneyTrendChart` and `ChatOpsDataCard` (chat).
  Strokes vary (1, 1.5, 2), curves vary (monotone, straight, a custom eased
  sparkline), and colours are set per file.
- Number formatting is hand-rolled: about 133 `toLocaleString`, 59 `toFixed`
  and 45 `Intl.NumberFormat` call sites in app code, and `formatProfileViews`
  abbreviates only at 10k with a lowercase k.
- Already enforced: tabular numerals (ui-feel ratchet), row density and quiet
  status (table density contract), hidden empty columns
  (`meta.hideWhenEmpty`), skeletons that match final geometry and the CLS rule
  (DESIGN.md "Layout stability"), no cards around empty, loading or error
  states, no grid lines, no coloured text on metrics.

## Space

- Numbers right-align in tables and align on the decimal; text left-aligns;
  the column header aligns with its data.
- Every value has a reserved slot sized for its longest realistic form
  (e.g. `1,204,318` and `—` take the same width), so loading, refresh and
  edits never reflow the row. Use `min-width` in `ch` on numeric columns.
- Density follows the table density tokens; a widget uses the same row and type
  scale as the table it summarises.
- Charts fill their container width with a fixed aspect ratio per form
  (sparkline 4:1 inline at row height, card chart 2:1, hero chart 2.4:1).
  Height never depends on data.
- On small screens drop columns by priority (`column-priority`), never shrink
  type; charts keep their ratio and lose labels before marks.

## Numbers

- One formatter module; no raw `toLocaleString`, `toFixed` or hand-built K/M
  strings in components.
- Compact on cards, charts and chips (`1.2K`, `48K`, `1.2M`, one decimal under
  10, none from 10), exact in tables, tooltips and exports (`1,204,318`).
- Units sit with the number in the same weight but tertiary colour (`48 ms`,
  `12%`, `$39`). Currency is whole on prices, two decimals on money moved.
- Percentages: one decimal under 10%, whole from 10%; never `100.0%`.
- Deltas are grayscale with a sign and arrow (`↑ 12%`, `↓ 3%`); colour only on
  the data mark, never the text. Zero is `0%` with no arrow.
- Missing value: a muted `—` *(pick: dash vs blank)*. Zero is `0`, not `—`.
  A column with no values is hidden.
- Very long values truncate with an ellipsis and full value on hover or focus;
  IDs and URLs wrap with `overflow-wrap: anywhere` only inside detail views.
- Times: relative under 7 days (`3h ago`, `RelativeTimeCell`), absolute after;
  the exact timestamp is always one hover away.

## Charts (one system)

- Every chart, sparkline, bar, meter and funnel on every surface (marketing,
  app, chat, email images, OG images) renders through the shared chart
  primitives. Surfaces pass data and a form; they never set curve, stroke,
  easing or colour.
- Tokens: stroke 1.5px for lines (1px for sparklines under 32px tall), round
  caps and joins; curve monotone, so a line never overshoots a real value
  *(pick: smoothed vs straight)*; bar corner radius from the radius tokens;
  one faint baseline, no grid lines, no axis boxes.
- Colour: grayscale series by default; one accent (blue, purple or pink per
  surface) marks the one series or point that matters. Green and red appear
  only as data marks inside a set that already has the accent.
- Labels: label the line ends and the one point that matters directly; legends
  only when there are more than two series. Axis labels in tertiary text,
  tabular numerals, at most 5 ticks.
- Interaction: hover or touch shows a crosshair and one tooltip with the exact
  value and date; keyboard arrows step through points.

## Motion

- First view: lines draw in once, bars grow from the baseline, numbers count
  up only on hero metrics; about 500ms on the emphasised easing token
  *(pick: draw in vs fade)*. Charts below the fold animate when they enter the
  viewport, once.
- Refresh: values glide to the new state (200ms, standard easing); nothing
  redraws from zero, no layout moves.
- Reduced motion: final state at once.

## States

| State | What shows | Rule |
| --- | --- | --- |
| Loading | nothing for 300ms, then placeholders in the exact final shape *(pick)* | no spinners where the shape is known; no shimmer on charts |
| Lazy / below the fold | reserved box at final size | content mounts on approach, no jump |
| Empty (never had data) | one quiet line of text and at most one action, in the data's own frame | no card, no illustration in the app |
| Zero (has data, value 0) | real zeros and a flat line | never treated as empty |
| Partial | the data we have plus one muted line naming what is missing | `data-content-state="partial"` |
| Stale | last good values stay, with "Updated 3h ago" in tertiary text | no dimming, no warning colour |
| Error | last good values if any, else the frame with one line saying what failed and a retry | never a red block; errors sit next to the data |
| Offline | the stale state plus the inline offline token | `inline-offline` |

## Enforcement

- Lint ratchet: chart libraries (`recharts` and friends) and raw chart SVG
  (`<path>` or `<polyline>` in a component that is not a chart primitive) are
  banned outside the primitives; raw number formatting is banned outside the
  formatter module. Baselines committed; one paydown job per ratchet.
- Eval: a fixture set of values (0, null, negative, tiny, huge, long labels,
  1 point, 10,000 points) rendered through every primitive and the
  formatter, scored against this page.
- Playwright: zero CLS from loading to loaded to refresh on Releases, Audience
  and the money and admin charts; a visual check that the same data renders
  identically in the marketing, app and chat chart cards.
