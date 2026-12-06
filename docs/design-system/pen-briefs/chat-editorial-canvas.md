---
frame: chat-editorial-canvas
route: /app/chat
context: chat, app shell, composer
model: claude-opus-5-5
---
Design the signed-in Jovie chat as a living editorial document, desktop 1440 wide and mobile 390 wide, dark mode first (Tim, 2026-12-05: "a living, kind of breathing editorial experience when you're in chat... keep the background like a flat, minimal canvas with minimal separators and stuff, think like Notion").

The conversation reads like a page, not a stack of bubbles. One centred reading column about 720 wide on desktop on a flat canvas. The creator's messages are short lines set apart by space and a quiet tone, not boxes. Jovie's replies are set as document text with real hierarchy: a short heading when a reply has one, body at a comfortable reading size, lists and small tables in the document's own type. Separators are rare and hairline, only where a reply changes subject. No avatars, no timestamps on every message, no card around ordinary replies.

Controls stay out of the way until they are wanted (Tim: "a lot of like the editing capabilities and stuff reveal themselves on hover"). Draw three frames:

1. The resting page: a short conversation of four turns, ending in a Jovie reply that drafts a release announcement as a document block. Nothing but text, the composer and the app shell.
2. The same page with the pointer over the drafted block: a small row of quiet actions appears at the block's top right (copy, edit, regenerate, more) and a faint hover tone sits behind the block. Show the pointer.
3. Text selected inside the drafted block: a small floating format toolbar appears just above the selection (bold, italic, link, heading, ask Jovie to rewrite), hidden by default (Tim: "your text editor toolbar is like just a floating toolbar that's hidden by default").

The composer is one calm capsule at the bottom of the column, the same composer the app ships today, with its controls showing only on focus or hover.

Compose every piece from the components already in this file, placed as instances of the design system's own button, input, chip, card and sidebar components with their text and variants set; never redraw a control by hand or detach an instance (Tim, 2026-11-15: "make sure we compose from real atoms"). Fill backgrounds with solid colours or plain linear or radial gradients only, never image, noise, mesh or shader fills, which come out as a blank checkerboard in the exported picture (Tim, 2026-11-15: "gradient bgs dont render").

Colour is open in this draft (Tim, 2026-12-05: "don't block creative, but obviously you can't ship"). When you use colour, take it from the file's variables, so a note at ship time is fixed in the token or component and the screen is rebuilt, not repainted (ASR-058).

Where the app shell shows, the sidebar is the one the app ships today: the Jovie mark with two quiet icon buttons beside it, inbox and search, 28 wide in the sidebar item colour, with no filled bell and no badge count.

## Shared editor reference

The selection toolbar from frame 3 is implemented in the shared document editor. The Storybook captures show the toolbar over selected text at [1440px](../../screenshots/jov-16781/selection-1440.png) and [390px](../../screenshots/jov-16781/selection-390.png).
