---
frame: search-breadcrumb
route: /app/releases
context: search, sidebar, breadcrumb, toolbar, command menu
model: claude-opus-5-5
---
Design two ways to search inside a Jovie workspace page side by side, so Tim can pick one, desktop 1440 wide, dark mode first, on the Releases page.

Pattern A, the one shipping today: the search field lives in the page toolbar above the table, and typing filters the table below it.

Pattern B, the Linear pattern: the sidebar has a quiet search icon at its top. Clicking it, or pressing slash, turns the page breadcrumb ("Releases") into a search input in place, scoped to the current view, with the breadcrumb text becoming the placeholder "Search releases". The table filters as you type, and Escape turns the input back into the breadcrumb. Command-K stays the global command menu in both patterns and is not drawn here.

Draw four frames:
1. Pattern A at rest.
2. Pattern A with "deep" typed and the table filtered to "The Deep End".
3. Pattern B at rest, with the breadcrumb and sidebar search icon.
4. Pattern B with the breadcrumb turned into the input, "deep" typed and the table filtered to "The Deep End".

Every input wraps its icon inside the field so the focus ring surrounds the whole container, never a square box (Tim, 2026-12-05). All controls are flat, with no shadows, bevels or glows. Greyscale only, with no accent fills. Compose from instances of the file's own sidebar, breadcrumb, input, toolbar and table components; never redraw or detach. Fill backgrounds with solid colours or plain linear or radial gradients only. Every section the shell draws, including the sidebar's What's New card, gets an opaque fill set on the instance.
