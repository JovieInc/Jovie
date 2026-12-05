---
frame: chat-entities
route: /app/chat
context: chat, chip, card, composer
model: claude-opus-5-5
---
Design the entity system that every rich card in Jovie's chat sits on, desktop 1440 wide and mobile 390 wide, dark mode first (Tim, 2026-12-05: "expand on entities and how entities can show as like compact chips... embed them into a chat too... preview your smart link as just like an editorial card, with like no Chrome on it... if you were to like need to look at 10 of them, they would just show as like a carousel... scrolling off screen. Similar to... the carousel we have for like drive streams and get paid... on the marketing page").

One entity model, five kinds for this round: smart link, release, artist, playlist and merch. Each renders at exactly three sizes, and the size is chosen by how many entities the reply holds, never by the kind:
- Chip: inline in a sentence, the height of the text line. A small square thumbnail (cover art, avatar or product), the name, nothing else. The kind is told by the thumbnail's shape (round for an artist, square for everything else), not by an icon or a coloured label. Hover lifts a quiet preview of the card.
- Editorial card: one entity embedded in the reply with no chrome. Full bleed to the 720px reading column, no border, no header bar, no kind label; rounded corners from the file's radius variables; one image carries it (cover art, artist portrait, product shot or the smart link's own landing preview), the name set large on the image's quiet side, one line of fact under it, one action. For a smart link, the card is the link's landing page as a fan sees it, cropped to an editorial 2.40:1 frame, with the short URL as the fact and "Copy link" as the action.
- Carousel: two or more of the same kind as editorial cards in a row scrolling off the column's right edge, the next card peeking in, a "1 of 10" count and quiet arrows that appear on hover. Match the rhythm, card proportion and peek of the homepage's "Creator profiles" carousel (Get Paid, Drive Streams, Capture Audience), so the product and the marketing page speak one card language.

The rich pitch cards (chat-pitch-cards, chat-merch-pitch) are this editorial card plus a primary action and later detail frames; draw nothing here that they would need to redraw.

Draw four frames. Frame 1: a Jovie reply that mentions "Late Night Drive", "Tim White" and "Midnight (single)" as chips inside running text. Frame 2: the reply "Here's the smart link for Midnight." with one smart-link editorial card. Frame 3: the reply "Your ten most clicked links this month." with a carousel of ten smart-link cards, three visible and the fourth peeking. Frame 4: mobile, the carousel at 390 wide with one card and the next peeking. Beside the frames, a small spec sheet: the three sizes side by side for each of the five kinds.

Compose every piece from the components already in this file, placed as instances of the design system's own chip, card, button and carousel components with their text and variants set; never redraw a control by hand or detach an instance (Tim, 2026-11-15: "make sure we compose from real atoms"). Where an image is needed, use a plain linear or radial gradient square with a small label ("Cover art", "Portrait", "Link preview"); fill backgrounds with solid colours or plain gradients only, never image, noise, mesh or shader fills, which come out as a blank checkerboard in the exported picture (Tim, 2026-11-15: "gradient bgs dont render").

Colour is open in this draft (Tim, 2026-12-05: "don't block creative, but obviously you can't ship"). Explore it freely. When you use colour, take it from the file's variables, so a note at ship time is fixed in the token or component and the screen is rebuilt, not repainted (ASR-058, "reshoot, don't grade").
