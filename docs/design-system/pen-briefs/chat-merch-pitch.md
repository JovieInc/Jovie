---
frame: chat-merch-pitch
route: /app/chat
context: chat, card, composer
model: claude-opus-5-5
---
Design how Jovie pitches an idea in chat, using merch as the example, desktop 1440 wide and mobile 390 wide, dark mode first (Tim, 2026-12-05: "pitch me the merch, like you're selling clothes to a customer... this like beautiful editorial card of like someone standing there wearing the shirt... a CTA button... and a price... add to profile button or create product button").

Jovie writes one short line in the editorial chat column: "I think you should make some merch. I've got a suggestion." Under it a pitch card appears. The card is the same editorial card the marketing pages use: full bleed inside the reading column, no border, rounded corners from the file's radius variables, one lens, cinematic. Most of the card is one tall image of a person wearing the shirt, framed like a fashion lookbook shot (casting from the approved casting board only, ASR-024). In this draft the photo is a placeholder shape: a plain gradient with a simple drawn shirt silhouette and a small label "Photo: casting-board model wearing the tee", since image fills do not export. Over the lower part of the image, on a soft dark fade, sit the product name (for example "Tour 2027 Tee"), one line of pitch copy on why fans will buy it, and the price in tabular figures ("$38"). Below or over the fade, two actions: a primary "Create product" and a quiet "Add to profile". A small dismiss control sits in a corner and appears on hover.

Draw three frames: the chat line with the card just landed; the same card with the pointer over it (the dismiss control and a subtle lift showing); and mobile, where the card spans the screen width minus the side gutters.

Beside the frames, add a short motion note as text: the card rises a few pixels and fades in on the house cinematic ease after Jovie's line, the image settles from a very slight scale, and nothing loops.

Compose every piece from the components already in this file, placed as instances of the design system's own button, input, chip, card and sidebar components with their text and variants set; never redraw a control by hand or detach an instance (Tim, 2026-11-15: "make sure we compose from real atoms"). Fill backgrounds with solid colours or plain linear or radial gradients only, never image, noise, mesh or shader fills, which come out as a blank checkerboard in the exported picture (Tim, 2026-11-15: "gradient bgs dont render").

Colour is open in this draft (Tim, 2026-12-05: "don't block creative, but obviously you can't ship"). When you use colour, take it from the file's variables, so a note at ship time is fixed in the token or component and the screen is rebuilt, not repainted (ASR-058).
