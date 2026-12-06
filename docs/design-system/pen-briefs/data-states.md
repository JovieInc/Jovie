---
frame: data-states
route: /app/releases
context: data display, charts, tables, metrics, loading, empty, error, stale, partial, one chart system
model: claude-opus-5-5
---
Design how data looks in every state in the Jovie app and on the site, desktop 1440 by 900 and mobile 390, dark mode first. One canonical system for displaying data everywhere (Tim, 2026-12-05): a chart on the homepage, a widget in the app and a card in chat share the same curves, stroke weights, timing, marks and colour. Numbers sit still, columns never jump, and every state is designed. The bar is a precision product like Linear or Raycast, calm and exact.

Draw eleven frames, each 1440 by 900 unless noted:
1. Releases table, loaded: tabular numerals right-aligned, compact sparkline per row at row height, a quiet status dot, one muted dash for a missing value, exact numbers.
2. Same table loading: placeholders in the exact final shape of frame 1, row for row, so nothing would move when data arrives.
3. Same table empty (never had data): the table's own frame with one quiet line and one action, no card, no illustration.
4. Same table with an error: last good rows still shown, one quiet line above the rows saying what failed with a retry text button, no red block.
5. Stale: the loaded table with "Updated 3h ago" in tertiary text in the toolbar, values unchanged, no dimming.
6. Metric strip on Home: three to four metrics with compact numbers (1.2M, 48K), grayscale deltas with sign and arrow, one accent on the one metric that matters as a thin line, not text colour.
7. Card chart: a 2:1 line chart with one faint baseline, no grid lines, the line end and the one point that matters labelled directly, a crosshair and single tooltip with the exact value.
8. Partial: the card chart with a gap where data is missing and one muted line naming what is missing.
9. One system: the same chart data shown three ways side by side, as a homepage proof chart at 2.4:1, an app widget at 2:1 and a chat card, with identical stroke, curve and colour.
10. Zero vs empty: a row of metrics that are real zeros beside one that has never had data.
11. Mobile 390: the metric strip and table with lower-priority columns dropped, type unchanged.

Flat surfaces, never fake 3D; no bevels, no grid lines, no boxed axes, no coloured numbers or delta text (colour only on data marks). Keep at least 90% of each frame grayscale; one accent at most, blue, purple or pink. Lines are 1.5px with round caps, gently smoothed without overshooting a real value. Compose every piece from instances of the file's own table, cell, chip, button and chart components; never redraw or detach. Fill backgrounds with solid colours or plain linear or radial gradients only. Learn from Linear's tables, Stripe's dashboard charts, Vercel's analytics and Raycast, but copy none of their chrome, icons or layouts.
