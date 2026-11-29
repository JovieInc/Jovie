---
frame: page-toolbar
route: /app/library
context: toolbar, library, releases, contacts, tasks, tables
model: claude-opus-5-5
---
Design the one page toolbar every app table and list uses, desktop 1440 wide and mobile 390 wide, dark mode first. It sits directly above the table, 40 tall, with no border box or card around it, the way Linear, Height and Notion databases set their view bar.

Left to right it has exactly these groups, split by a 1 wide, 16 tall divider in the subtle border colour and nothing else. First the view tabs, "All", "Ideas", "In Progress", "Out", as quiet pills with only the active one filled in the surface colour. Then the filter group: an icon-only filter button, then each applied filter as an outlined pill reading "Status · Released" with the field in tertiary text, the value in primary text and a small x at the end; applied filters are outlined and never filled, so they never read as tabs. After the filters, the count in small tertiary tabular numbers, "42 Releases". Then empty space. On the right, the view group: sort, columns and the view switch, each a quiet 28 tall icon control with a tooltip. Then secondary actions, each an icon with a label, never bare text. Last, at the far right, the one primary action, "+ Add", the design system's primary button at the same 28 height as every other control.

Every control in the bar is 28 tall, the same 2xs caption type and the same corner radius family, so no chip, tab or button sits taller or heavier than its neighbours. Draw four frames: the Library toolbar with two applied filters; the same toolbar with no filters, showing the quiet filter suggestions in place of chips; a Contacts toolbar with no tabs, just filters, count, view group and primary action; and the mobile 390 frame, where tabs scroll sideways, the view group collapses to one icon menu and the primary action stays visible at the right.

Compose every piece from the components already in this file, placed as instances of the design system's own button, icon button, chip, tab and table components with their text and variants set; never redraw a control by hand or detach an instance (Tim, 2026-11-15: "make sure we compose from real atoms"). Fill backgrounds with solid colours or plain linear or radial gradients only, never image, noise, mesh or shader fills, which come out as a blank checkerboard in the exported picture (Tim, 2026-11-15: "gradient bgs dont render"). Colour is greyscale only; no accent fills anywhere in the bar.

Where the app shell shows, the sidebar is the one the app ships today: the Jovie mark with two quiet greyscale icon buttons beside it, inbox and search, 28 wide in the sidebar item colour, with no blue or filled bell and no badge count. The Inbox item carries no count badge, blue or otherwise (Tim, 2026-11-15: "the sidebar shouldbt have teh blue bell our production code is cleaer there.").
