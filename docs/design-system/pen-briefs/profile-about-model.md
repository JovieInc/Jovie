---
frame: profile-about-model
route: /[username]/about
context: profile, about, model, stats, comp card
model: claude-opus-5-5
---
Design the public About page of a model's Jovie profile, desktop 1440 wide and mobile 390 wide, dark mode first (Tim, 2026-12-05: "models have data, that's unique, they have stats... we want their comp cards to be something that they can display and store in the Jovie profile. And share... maybe on the about page, models get special section").

The page keeps the About layout it has today: the name, the bio, contacts and press photos. Add one new section for the model's work, placed right after the bio, so a casting director who lands here sees the essentials first.

The section has two parts.

First, the stats, set the way an agency comp card sets them: one quiet row of label and value pairs in small tracked caps and tabular figures, for example "Height 5'10" / 178", "Bust 32" / 81", "Waist 24" / 61", "Hips 35" / 89", "Shoes 8.5 US", "Hair Brown", "Eyes Hazel". Each measurement shows the model's own unit first and the other unit after it in a softer tone. On mobile the row wraps into a tidy two-column grid, never a table with lines. No grid lines and no boxes around each stat ("no grid lines ever"); spacing alone groups them.

Some stats are set to "on request" by the model. Draw one frame where Height, Hair and Eyes are public and Bust, Waist, Hips and Shoes are on request: those four collapse into a single quiet line after the public stats, "Full measurements on request", with a small secondary button "Request". Never show a blurred or masked value; a hidden value is simply absent.

Second, the comp card itself, shown as a 2.40:1 editorial card inside the reading column: the front of the card (one strong portrait with the name set beside it, never over the face or a fade on it (DESIGN.md art rules)) and, beside or behind it, the back (four smaller images on the card's own grid and the stats line along the bottom). Use placeholder shapes for the photos, labelled "Photo: approved press photo", since image fills do not export. Two actions sit under the card: a primary "Download comp card" and a quiet "Share". When the model has uploaded their agency's own comp card instead of a generated one, the same frame shows that file's first page in the card's place with the same two actions.

Draw four frames: desktop with all stats public; desktop with four stats on request; the request sheet that opens from "Request" (visitor name, email, one optional line "What's it for?", a primary "Send request", and a line saying the model decides what to share); and mobile with stats on request.

Compose every piece from the components already in this file, placed as instances of the design system's own button, input, chip, card and sheet components with their text and variants set; never redraw a control by hand or detach an instance (Tim, 2026-11-15: "make sure we compose from real atoms"). Fill backgrounds with solid colours or plain linear or radial gradients only, never image, noise, mesh or shader fills (Tim, 2026-11-15: "gradient bgs dont render").

Greys, black and white dominate; one accent at most, as a thin line, edge or dot (Tim, 2026-11-21: "very apple"). Take any colour from the file's variables, so a note at ship time is fixed in the token or component and the screen is rebuilt, not repainted (ASR-058).
