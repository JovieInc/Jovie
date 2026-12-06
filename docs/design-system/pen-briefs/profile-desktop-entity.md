---
frame: profile-desktop-entity
route: /[username]
context: profile, desktop, seo, entity page, facts
model: claude-opus-5-5
---
Design the desktop version of a public Jovie profile as an entity page that owns the person's name search, desktop 1440 wide, dark mode first, with the mobile 390 frame staying the link-in-bio it is today (Tim, 2026-12-05: "should the mobile page be a link in bio basically, but the desktop page is more of like a famous birthdays profile page or something so you can help own your SEO results").

Same URL, one page that responds to width. On mobile nothing changes. On desktop the page reads like the best search result for this person: a large portrait on the left, and on the right their name in the display face, one line of what they do ("Model and DJ, Los Angeles"), and a facts block set like a knowledge panel: short label and value pairs such as "Born March 4", "Height 6'1" / 185", "Hometown Brooklyn", "Agency" with the agency's name, "Known for" with two or three linked works. Only facts the person has made public appear; a fact they keep private is simply absent, never greyed out.

Under the hero, the sections a visitor came for, in the order this person's roles call for: for a model the stats and a "Request one sheet" action (never the comp card itself; Tim, 2026-12-06: "for the models dont put their comp cards on their profile. it should be a request one sheet action, we capture their email then share it. same gating technque can be used for assets. in the about apge like epk or press photos."), for an actor the reel and credits, for an athlete the team and season numbers, for an author the books, for a founder the company. The existing links, releases and contact actions stay available as one quiet row near the top, so a fan who lands on desktop can still do what the mobile page does.

The comp card, the EPK and the full set of press photos are never shown on the page. Each is one quiet action ("Request one sheet", "Request EPK", "Request press photos"). Pressing one opens the design system's sheet asking only for the requester's name and email, with one primary "Send it to me" button; after sending, the sheet says the file is on its way to that email. Draw that sheet open over the model frame.

Draw four frames: a model who also makes music (stats and the request actions first, then releases); an athlete (team, position and a small row of season numbers); the model frame with the request sheet open; and the mobile frame unchanged beside them for comparison.

Compose every piece from the components already in this file, placed as instances of the design system's own components with their text and variants set; never redraw a control by hand or detach an instance (Tim, 2026-11-15: "make sure we compose from real atoms"). Use placeholder shapes labelled "Photo: approved press photo" for images, since image fills do not export. No grid lines ("no grid lines ever"). Fill backgrounds with solid colours or plain gradients only (Tim, 2026-11-15: "gradient bgs dont render"). Greys, black and white dominate; take any colour from the file's variables (ASR-058).
