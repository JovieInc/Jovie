---
frame: chat-pitch-cards
route: /app/chat
context: chat, card, table, composer
model: claude-opus-5-5
---
Design one rich-card system for everything Jovie suggests in chat, and draw the playlist as its second example after merch (chat-merch-pitch), desktop 1440 wide and mobile 390 wide, dark mode first (Tim, 2026-12-05: "build the playlist for me and then show me like a rich card... with a table in line in the chat showing the list of songs... and then have like a create playlist button... maybe you build a carousel and like the first editorial card is... the album art... and the playlist name and then... create playlist button").

Jovie builds the thing first and pitches it finished; nothing is created on Spotify, Apple Music or the profile until the creator presses the primary action.

The system, drawn once as a small spec sheet beside the frames:
- A pitch is a horizontal carousel inside the editorial chat column, full bleed to the column, no borders, rounded corners from the file's radius variables.
- Frame 1 is always the editorial cover card: one image (cover art, product shot or a casting-board model, ASR-024), the name, one line of pitch copy, the one fact that decides it (price, track count and length), a primary action ("Create playlist", "Create product") and a quiet secondary action ("Add to profile", "Edit").
- Later frames hold the detail as document content, not boxes: for a playlist, a clean inline table of songs (number, title, artist, length in tabular figures, hairline rows, no zebra); for merch, sizes and colourways.
- A small pager of dots or a "1 of 2" count and quiet arrows that appear on hover; on mobile the next frame peeks in at the right edge.
- The primary action is the same on every frame so it is never more than one tap away.

Draw three frames: the playlist pitch on frame 1 (cover art as a plain gradient square with a drawn mark and a label "Cover art", since image fills do not export, playlist name "Late Night Drive", "24 songs, 1 hr 32 min", "Create playlist"); the same pitch scrolled to frame 2 showing the track table with eight rows; and mobile frame 1 with frame 2 peeking in.

Compose every piece from the components already in this file, placed as instances of the design system's own button, input, chip, card and sidebar components with their text and variants set; never redraw a control by hand or detach an instance (Tim, 2026-11-15: "make sure we compose from real atoms"). Fill backgrounds with solid colours or plain linear or radial gradients only, never image, noise, mesh or shader fills, which come out as a blank checkerboard in the exported picture (Tim, 2026-11-15: "gradient bgs dont render").

Colour is open in this draft (Tim, 2026-12-05: "don't block creative, but obviously you can't ship"). When you use colour, take it from the file's variables, so a note at ship time is fixed in the token or component and the screen is rebuilt, not repainted (ASR-058).
