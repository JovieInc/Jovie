---
frame: data-grid-releases
route: /app/releases
context: releases, table, data grid, sparkline, analytics
model: claude-opus-5-5
---
Design the Releases table as the first use of Jovie's one DataGrid, desktop 1440 wide and mobile 390 wide, dark mode first. Every table in Jovie renders through this grid, so this frame sets its rules (Tim, 2026-12-05: "build a data grid so that every table we ever build looks amazing... don't just build a one-off table").

An artist opens Releases and sees their catalogue: artwork and title, type (Single, EP, Album, Video), release date, status, the core metric for the last 7 days as a number with an inline sparkline beside it, and a row action menu. Use real-looking rows: "Take Me Over", "The Deep End", "Never Say a Word", "Summer Lights", "Night Drive", plus three more. Rows are 40px, all one height, on the optical grid. Text sits left, numbers sit right in tabular figures, and each header aligns with its column. Long titles truncate with an ellipsis and never wrap. The header row is sticky. No grid lines anywhere: rows are separated by a 1px divider that fades to transparent at both ends (Tim, 2025-11-28: "no grid lines ever"; "smooth suble always").

The sparkline column is the point of this frame. Each sparkline is a 60 by 16 line with no fill, coloured by what it measures, one fixed colour per metric everywhere in Jovie: streams in the green metric colour, followers in blue, sales and revenue in purple. A release shows its core metric: streams for music, views for video in the blue family, sales for merch. Beside each line sits the 7-day change as a small grey figure such as "+12%" or "−3%". The figure is never green or red, and no metric number is coloured (Tim, 2026-12-05: colour only on data marks, never on metric text). Everything apart from the sparklines stays greyscale, so 90 per cent or more of the frame is grey.

Draw four frames, every one with the same columns:
1. The table at rest inside the app shell at 1440, filling the content area edge to edge.
2. The same table with one row hovered and the action menu open, showing "Copy latest link" first and then "Share…" (right-click opens the same menu).
3. A one-row table and an eight-row table side by side, both looking finished: the one-row table never looks empty or broken.
4. Mobile 390: artwork and title stay pinned, the rest of the grid scrolls sideways inside its own area, and the page never scrolls sideways.

Keep every surface and control flat: no drop or inset shadows, no glows, no bevels and no gradients on rows, chips, badges, the toolbar or buttons (Tim, 2026-12-05: buttons never fake 3D). The keyboard focus ring follows the row's corner radius, never a square box. Status is a small quiet badge wide enough for "Scheduled".

Compose every piece from the components already in this file, placed as instances of the design system's own table, button, chip, badge, toolbar and sidebar components with their text and variants set. Never redraw a control by hand or detach an instance (Tim, 2026-11-15: "make sure we compose from real atoms"). Fill backgrounds with solid colours or plain linear or radial gradients only, never image, noise, mesh or shader fills (Tim, 2026-11-15: "gradient bgs dont render"). Album artwork uses the file's existing release artwork images. Every section the shell draws, including the sidebar's What's New card, gets an opaque fill set on the instance.

Where the app shell shows, keep it as the app ships today, including its page toolbar.

Keep the 32px table header. Phone lists use 48px rows with two lines of text. Loading rows match the loaded rows.
