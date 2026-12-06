---
frame: comp-card
route: /[username]/comp-card
context: profile, model, comp card, print, share
model: claude-opus-5-5
---
Design the comp card Jovie generates for a model from their approved photos and stats, as the printable card and as the page that shares it (Tim, 2026-12-05: "we want their comp cards to be something that they can display and store in the Jovie profile. And share").

The card follows the format casting directors already expect from an agency comp card: a 5.5 by 8.5 inch portrait card, two sides. Draw both sides at true proportion.

The front is one strong portrait, full bleed to the card's edge with no border, the model's name set in the house display face along the bottom over a soft fade, and a small Jovie wordmark in one corner, quiet enough that the card reads as the model's, not Jovie's.

The back holds four images on a calm grid (a full-length shot, a profile, an editorial and a close-up, each a placeholder shape labelled "Photo: approved press photo", since image fills do not export), the stats line along the bottom in small tracked caps with tabular figures ("Height 5'10" / 178 · Bust 32" / 81 · Waist 24" / 61 · Hips 35" / 89 · Shoes 8.5 US · Hair Brown · Eyes Hazel"), and under it the model's contact line and their jov.ie address. A stat the model keeps on request is simply left off the printed card; never draw a placeholder for it.

Then draw the share page at /[username]/comp-card, the page the emailed link opens after someone requests the one sheet (the profile never shows the card; Tim, 2026-12-06: "for the models dont put their comp cards on their profile. it should be a request one sheet action, we capture their email then share it. same gating technque can be used for assets. in the about apge like epk or press photos."), desktop 1440 wide and mobile 390 wide, dark mode first: the two sides of the card shown large on a dark stage, front first, with the back a swipe or arrow away; under them a primary "Download PDF" and quiet "Copy link" and "Request full measurements" (the last only when some stats are on request). Nothing else on the page.

Draw four frames: the front; the back; the share page on desktop; the share page on mobile.

Compose every piece from the components already in this file, placed as instances of the design system's own button, card and chip components with their text and variants set; never redraw a control by hand or detach an instance (Tim, 2026-11-15: "make sure we compose from real atoms"). Fill backgrounds with solid colours or plain linear or radial gradients only, never image, noise, mesh or shader fills (Tim, 2026-11-15: "gradient bgs dont render").

Greys, black and white dominate the card and the page; the printed card is black on white or white on black only, so it prints cleanly anywhere. Take any colour from the file's variables (ASR-058).
