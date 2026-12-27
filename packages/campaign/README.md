# @jovie/campaign

A brand-agnostic campaign engine (JOV-17673). Pure TypeScript: no React, no
network, no model calls.

- `CampaignBrief` is the one record for a campaign: strategy fields, the
  headline, record/message/end slides, page sections, the button and a
  rotation of subject variants with their own photos.
- `BrandPack` owns everything a brief cannot change: fonts, the one accent,
  the photo pool, the button, the facts the brand can claim, a
  `claimsCheck(text)` hook, the end slide and layout tokens.
- `validateBrief(brief, pack)` returns typed errors. `renderAdSlides` and
  `renderPage` refuse invalid briefs.
- `brief.headline` is read by the final message slide and by the page
  headline, so changing it changes both.
- `renderAdSlides(brief, pack, { size, variantIndex })` returns one standalone
  HTML document per slide for `square`, `portrait` (4:5, primary), `story` or
  `landscape`. `renderPage(brief, pack)` returns a serialisable page model.

`fixtures/` holds a Jovie brand pack and brief. They are test data only.

Other repos vendor the engine files (everything except `fixtures/` and tests)
byte for byte with a pinned revision and per-file sha256.
