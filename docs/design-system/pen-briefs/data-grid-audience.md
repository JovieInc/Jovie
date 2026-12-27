---
frame: data-grid-audience
route: /app/contacts?tab=audience
context: audience, contacts, table, data grid, sparkline
model: claude-opus-5-5
---
Design the Audience table on Jovie's one DataGrid, desktop 1440 wide and mobile 390 wide, dark mode first. It uses exactly the grid the data-grid-releases frame defines: the same 40px rows, sticky header, column alignment, fading dividers, flat surfaces and focus ring. Only the columns change, which is the proof that one grid serves every table.

Columns: person (avatar and name as the person entity chip), source, city, first seen date, engagement for the last 30 days as a small number with a 60 by 16 sparkline in the blue followers colour, status, and a row action menu. The change sits beside the sparkline as a grey figure, never green or red. Use eight real-looking fans with varied names and cities. Everything apart from the sparklines stays greyscale.

Draw three frames:
1. The table at rest inside the app shell at 1440.
2. The grid's loading state, skeleton rows in exactly the loaded layout so nothing shifts when data arrives.
3. Mobile 390, with the person column pinned and the rest scrolling sideways inside the grid.

No grid lines, no shadows, no bevels and no gradients on any control. Compose every piece from instances of the file's own table, chip, badge, button and sidebar components; never redraw or detach. Fill backgrounds with solid colours or plain linear or radial gradients only, never image, noise, mesh or shader fills. Every section the shell draws, including the sidebar's What's New card, gets an opaque fill set on the instance. Keep the app shell as the app ships today.

Keep the 32px table header. Phone lists use 48px rows with two lines of text. Loading rows match the loaded rows.
