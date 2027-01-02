---
name: editorial-images
description: Jovie's one image skill for photographs. Use when generating an editorial photo or social post picture, retouching or cleaning up a real photo, or judging whether a picture looks like a real photograph. Loops maker and judge until every checklist line passes.
---

# Editorial images

One loop for making and for retouching. It ends when every line of
[checklist.json](checklist.json) is YES, or when the picture needs something
only a person can give (a real photo, a choice, a permission).

Abstract plates and product shots stay with
[IMAGERY.md](../../../docs/marketing/IMAGERY.md). YouTube thumbnails stay with
`youtube-thumbnail-growth`. Pipelines are listed in
[MEDIA_GENERATION.md](../../../docs/design-system/MEDIA_GENERATION.md).

## Inputs, every round

- What the picture is for, and the caption or headline beside it.
- Three or more real photographs the founder kept, matched to the shot's light,
  lens and place. They guide light and framing. Hard rules win where they differ.
- The checklist, and the founder's past keeps and rejects with the reasons.

References, verdicts and private art direction live in private storage
(`JOVIE_TASTE_LEDGER`, `JOVIE_ART_DIRECTION_BIBLE`). Never commit them here, and
never send a private photo to a tool its owner didn't name.

## Make

1. **Idea.** One subject in one real place. An object alone reads as stock,
   however real it looks. Give it a place, a person or a story.
2. **Brief it like a photographer.** Where the camera stands, body, lens, stop,
   ISO, shutter, the plane of focus, the one light and where it is, how it falls
   off. Then name the real irregularities: a crooked blind, pores in the stone,
   one window tilted.
3. **Make it** on an image tool the plan already includes, at its largest size.
4. **Fix by editing.** When a try looks real, edit that try and list what stays.
   Asking for a new picture with the same changes tends to come back rendered.

## Retouch

Same inputs, checklist and judge, plus lines R1 and R2. Keep the real photo.
Change only light, colour, crop, background and small spots. Never change a face,
body, age, skin tone or mark. If a fault needs more than that, ask for another
photo. Work on a copy and keep the original. Product retouching in chat follows
`apps/web/prompts/skills/retouch-white-space.md`.

## Judge

1. A fresh session that hasn't seen the brief or the maker's reasons. Use a
   different model from the maker.
2. Give it the references, the checklist, and the candidates shuffled with at
   least two past rejects. Don't say which is which.
3. It answers every line yes or no with what it sees and where, then one worst
   fault and one fix, as JSON.
4. Check it: `node scripts/vision/photo-checklist.mjs <verdict.json>`. A skipped
   line, a missing note or one "no" is a fail.
5. If a past reject passes, the judge is wrong. Fix the checklist before you
   trust any pass.
6. Look at each pass yourself, full size and phone size, beside the version it
   replaces.

Send a fail back with its exact fault. When the same fault comes back twice,
change the shot, the references or the approach, and keep the idea.

## Limits

- No generated face or body for a real person. They appear only in a real photo
  they chose. Anyone else comes from the approved casting board.
- A made-up scene is never described as something that happened.
- No new spend or metered key. Nothing is posted without the owner's yes.

## Learn

Every human keep or reject becomes a case, with the exact words, in the private
ledger. Re-run the judge on all of them when the image model, the judge model or
the checklist changes. Keep a change only if it agrees with more of the cases.
