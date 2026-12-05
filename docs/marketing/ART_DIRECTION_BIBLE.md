<!--
spec-version: 1.0.0
doc-freshness: docs/marketing/ART_DIRECTION_BIBLE.md
-->
# Photo and Video Art Direction Bible

Every Jovie photo and video is one subtractive, cinematic, candid shot: an adult
woman caught mid-moment in a quiet greyscale world, where only skin, hair and sky
carry color, and nothing in frame competes with her.

This file locks the variables (cast, wardrobe, set, light, lens, grade, motion)
for every generated or shot image and video. It sits on top of
[IMAGERY.md](IMAGERY.md) (product shots and plates) and the Scene Palette in
`apps/web/data/marketing/imageColorPolicy.ts`. Where this file is stricter, it
wins. Sources: Tim's Ops canon (persona visual identity, the David Fincher
principle), GBrain design notes, and Tim's direct design feedback of Dec 4 to 5,
2026.

## 1. Hard rules (reject the frame if any fails)

1. **Color:** only skin, natural hair and eyes, sky, and greyscale. No other hue in frame.
2. **Subtraction:** remove anything that draws the eye from her ("the red hat"). Never add.
3. **Candid over posed:** every frame reads as caught mid-moment, never staged for the lens.
4. **Cast:** women only, adults only, tall model proportions, from the approved board.
5. **Skin:** natural, healthy red, real texture. Never desaturated, plastic or reshaped.
6. **Outfits:** casual glam in greyscale. Never office-formal, cheesy, pantyhose, sheer tights, or any rise above low.
7. **Sets:** production-designed to the palette. Black ground. No cobblestones, no burnt grass.
8. **Camera:** 85mm-class prime near wide open, one focal point, one motivated key light.
9. **Tone:** bubbly and fun, sexy, or cool. Never dark or off-putting. Sexy stays subtle.
10. **Real world:** real brands, places and people are mood references only.
11. **Placement:** editorial imagery on editorial pages; the homepage stays product-led.
12. **Video:** perfectly stabilized; locked off or one smooth tracked move.
13. **Safety:** adults only, nothing explicit.
14. **Lamps:** any lamp or practical in frame is daylight-matched neutral white, never warm tungsten or amber.
15. **Grade:** hue-masked, never global desaturation. Keep skin hues (h at most 50 or at least 345) and sky (h 185 to 240, v above 0.25); desaturate everything else to luminance with a soft mask. Neutralize lamp cores and glow first.
16. **Skin balance:** coverage on one zone is balanced by skin on another (jeans with a crop top, long sleeve with skirt or shorts, baggy sweatpants with a bikini top, dress shirt with no pants, turtleneck only with briefs, low-rise pants with a cut babydoll tee). Fully covered outfits fail: covered top plus covered legs, a turtleneck with trousers.
17. **Contrast:** never average; use one extreme to balance another. The less sexual the action, the more suggestive the styling may be, and the reverse. Pool, tub and bed scenes stay restrained; a rooftop coffee can imply topless from behind with crossed arms or hair covering. Implied only (backs, a slipping oversized shirt, crops, hair, shadow). Reject a frame that is middle-of-the-road on both action intensity and styling boldness.
18. **Shot scale:** every image set mixes wide establishing, mid and macro detail shots (goosebumps, collarbone, shoulder blade, fabric against skin, hands). Macros keep real pores and texture, are never airbrushed, are daylight-matched and implied only.
19. **Rise:** bottoms are low-rise or ultra-low-rise only, never mid-rise and never high-waisted (jeans, trousers, skirts).
20. **Brands:** mood only. No third-party marks in marketing captions or illustrations; a real product screenshot may show a payment provider exactly as the UI truthfully renders it.
21. **Band:** editorial photos get their own 2.40:1 band and never share a frame with product UI. Plates that carry page type keep at least 40% calm negative space with subjects off-centre in a third; type never sits over a person.
22. **Focus zones:** sharp focus lands only on eyes, chest, collarbone (a little always works), abs, the low-rise waistline, the small of the back, legs, or a genuinely flattering shoulder; never knees, elbows or an unflattering shoulder. Everything stays implied, never explicit.
23. **Faces:** no side profiles and no three-quarter views; a face counts as hidden only when one eighth or less of it is visible.
24. **Fit:** clothes either fit perfectly or are deliberately baggy; never ill-fitting, sagging, bunched or in-between.
25. **Group balance:** spread heat from restrained to bold across a group; never all at the same high level.
26. **Thongs:** fully on and worn properly, never pulled down; only the outer garment slips low. Implied, never explicit.
27. **Weather:** outfits suit the weather and activity unless the mismatch is a deliberate playful wink.
28. **Hero:** homepage hero art is abstract only (no people or body imagery) and one composition with the product shot as the shared light source, aligned to the header grid. Product screenshots keep a real screen ratio (16:10, 16:9 or a real device) and show real, finished artwork in every slot.
29. **Rejects checklist (also fail):** gold jewelry, visible tattoos, collars or office-formal styling, dyed hair, posed or held stances, pantyhose, red hats, dead grass, cobblestones, men, and any distraction left in frame. Required prompt negatives: no men, no pantyhose, no tights, no stockings, no cobblestones, no burnt or dead grass, no red hats, no high-waisted or mid-rise pants, no side-profile or three-quarter faces, no gold, no tattoos, no logos or text, no warm tungsten lamps, no recognisable faces, no AI artifacts.

## 2. Color

- The top rule: no accent color in a photo other than skin, sky or greyscale.
- Allowed: skin tones; natural hair and eye colors (no dyed fashion colors);
  sky in daylight, blue hour, dusk or golden-hour backlight; greyscale
  (OKLCH chroma at or below 0.04).
- The section accent (Ion, Ultra or Pulse) lives in the UI around the photo,
  never inside it. It is chosen by color theory and rotates between sections.
- Separation comes from lightness, wardrobe contrast, edge light and focus,
  never from a colored prop.
- Banned: saturated green or yellow-green, orange, red; orange-teal grades;
  in-photo triads; post-hoc recoloring.
- Outfits and sets obey the same rule.

## 3. Characters

- Cast only from the approved board in `canon/virtual-models.json`; write the
  persona brief before generating.
- Athletic and lean (about 18% body fat), tall model proportions.
- Symmetrical faces; movie star, not influencer.
- Candid over posed: she is caught walking, turning, laughing, leaving. No held
  stances, hand-on-hip, deliberate eye contact with camera, or lined-up group
  shots. If it looks posed, reject and reshoot.
- Faces may be hidden by hair or motion. A face counts as hidden only when
  1/8 of it or less shows; anything more reads as a shown face.
- No side profiles (Tim, Dec 5: "ban on side prfile").
- No tattoos. Jewelry is silver or gunmetal, never gold. At most one side-nostril
  stud, no septum.

## 4. Outfits

- Day: crop tops, tees, tanks, low-rise jeans in black, grey or charcoal.
- Fit: every piece fits perfectly or is intentionally baggy, never in
  between (Tim, Dec 5: "close must fit always perfectly or intentionally baggy").
- Rise: every pant and jean is low-rise or ultra-low-rise
  (Tim, Dec 5: "low rise and ultra low rise, all day").
- Night: leather jacket, minimal black dress, boots.
- Gym: matched athletic sets.
- Details: choker, open collarbone, matte silver hardware, expensive basics.
- Groups harmonize, never clash; the focal point comes from silhouette, not color.
- Balance cute or pretty with sleek; suggestive and subtle.
- Banned: any non-greyscale item, pantyhose or sheer tights, office-formal,
  cheesy styling, visible logos, gold, red hats, high-waisted or mid-rise
  pants (Tim, Dec 5: "no high waisted pants ever"). A collar or turtleneck is
  banned unless the skin balance rule below pays for it.

### Skin balance (Tim, Dec 5)

Less clothing is always allowed. More coverage in one place must be paid for
with skin somewhere else.

- Jeans take a crop top.
- A long-sleeve shirt takes a skirt or shorts.
- Baggy sweatpants take a bikini top.
- A dress shirt takes no pants.
- Low-rise pants with a cut babydoll tee is already balanced.
- A turtleneck on its own is never allowed; a turtleneck with just underwear is.
- Test: if a look adds extra covering anywhere, check that the other half shows
  skin. If both halves cover up, reject it.
- Still inside the hard rules: adults only, nothing explicit, sexy stays
  subtle, greyscale wardrobe.

### Action and styling contrast (Tim, Dec 5)

Never average. Use one extreme to balance the other: the less sexual the
action, the more suggestive the styling can be, and the reverse.

- Everyday action (sipping coffee on a roof, reading, walking to the car):
  styling can go furthest, up to implied nude or implied topless.
- Already-charged setting (hot tub, pool, bed): keep the styling and pose
  restrained.
- Reject the middle: a mildly sexy look doing a mildly sexy thing.
- Nudity is only ever implied: framing, crop, hair, arms, occluders or
  shadow cover it. Nothing explicit, adults only.

### Thongs (Tim, Dec 5)

A thong is always fully on and worn properly, never pulled down. To show
one, pull the outer clothes down to reveal it (Tim: "thongs dont look good
other than when theyre fully on").

### Weather and activity (Tim, Dec 5)

Outfits match the weather and the activity unless the mismatch is a clear,
deliberate joke. A bikini on skis in the snow with an ice pop, shot as an
editorial, reads as ironic intent. A girl earnestly learning to snowboard in a
mini skirt and tank top reads as a mistake (Tim: "thats ironic intent. its not
a mistake"). Test: if the mismatch needs explaining, fix the outfit.

### Group balance (Tim, Dec 5)

In a group shot the women are never all at the same heat. If one is very
suggestive, another is not at all, and the rest sit in between.

- Spread them across the range: one bold, one restrained, one between.
- Tools: rise (ultra-low versus low), how much skin the balance rule shows,
  and the contrast between action and styling.
- Tim's fix for Melrose M2 v2, where all three read bold: "the middle girl
  should have her waist higher and the left should maybe have a thong on.
  then the right with this shirt can be bare. thats balance."

### Focal point on the body (Tim, Dec 5)

A close-up or crop lands only on a flattering part.

- Yes: eyes, collarbone, chest, abs, the low-rise line, a hint of butt crack
  above it, the butt, legs.
- A little collarbone always works.
- A shoulder only when it is a genuinely sexy shoulder; otherwise reframe.
- Never knees or elbows as the focus.
- Test: name the part the focus lands on. If it isn't on the yes list, reshoot.

### Styling refs: "under-dressed, but hot" (Tim's 2017 music video treatment)

Source: Tim's own "Songs About You" treatment, page "Girl Looks". Internal
reference only, never published; the models and the man in it are mood, not
likenesses.

Keep:

- Under-dressed, but hot: she is at home and comfortable, not dressed up.
- Borrowed men's pieces worn on her: an oversized dress shirt open over
  underwear, a boyfriend tee or hoodie with bare legs and no pants, jeans
  with just a bra. These are the skin balance rule in practice.
- Natural makeup, undone hair, bare feet.
- Playful and flirty, caught in small moments: hands in her hair, walking
  through the room in the background, curled on a sofa.
- Soft window daylight in a white and grey luxury apartment.
- Implied nudity through an occluder: fogged shower glass, a door frame,
  a sheet. This is the contrast rule's tool, never a reveal.

Drop:

- Looking into the lens and "modeling" for camera: candid wins.
- The desaturated cool grade: the set may be cool greyscale, skin stays
  natural and warm.
- Any man in frame: women only.
- Colored or patterned pieces (the mauve tee, zebra prints, yellow flowers):
  greyscale only. Underwear is plain, opaque, matte black, white or grey;
  no sheer lace.
- Gold jewelry: silver or gunmetal.
- Posing on a bed: a charged setting, so styling stays restrained there.

## 5. Locations and production design

- Every set is production-designed to the palette: greyscale paint, props and
  vehicles; black ground; minimal decor; one coherent world.
- Grass and plants are framed out; burnt or dead grass is banned.
- Allowed: glass house, penthouse, loft, members-club hallway; pool or hot tub;
  Melrose-style cafe or street; Sunset Strip-style night street; boutique gym
  (women only); curtain or vignette framing.
- Banned: cobblestones, rustic or floral rooms, clutter, crowds, music gear,
  real signage.

## 6. Lighting and grade

- One motivated key light, plus backlight or edge light for separation.
- Skin warm and natural, never clipped. Reflections resolve to a real source.
- Dim but readable.
- Grade restrained with subtle grain; neutral by production design, not by
  desaturation. No recolor, no orange-teal, no desaturated skin. The Fincher
  sodium yellow-green grade is not adopted.

## 7. Camera and shooting style (pixel-perfect cinema)

- RED-class capture, 85mm, f/1.4 to f/2.4; choose the focal point first.
- Anamorphic oval bokeh allowed; no large bokeh disks.
- Recipe: soft foreground occluder, sharp subject, leading line framing her.
- Ratios: 2:1 or 2.40:1, fallback 16:9; vertical 4:5 or 9:16.
- Type never sits over a person.
- Level horizons, straight verticals, focus on the eye, 100% artifact check,
  one shared camera and light across composited layers.

## 8. Retouching (Fincher subtractive)

- Remove: off-palette items, stray people, logos and signage, wires, litter,
  dead grass, temporary blemishes.
- Keep: identity, skin texture, freckles, wardrobe, light.
- Never: beautify, reshape, plasticize, add anything, or recolor a natural color
  (reject the shot instead).
- Order: subtract, then exposure and white balance, then skin cleanup, then a
  100% check.

## 9. Video: motion, tracking and stabilization

- Locked off, or one smooth dolly or gimbal move with a purpose. Perfect
  stabilization.
- No zooms, whip pans or jump cuts.
- Subject motion moves forward; physics and motion vectors agree.
- Focus pulls are slow and motivated.
- Shoot at the final ratio from one perspective; loops are seamless.
- Product videos keep captions and controls and never autoplay. No generated
  text or UI.

## 10. Golden example

Melrose M2: two friends mid-stride in crop tops and low-rise jeans, golden
backlight, faces hidden by hair or motion. Candid, fun, subtle.

## 11. Open conflicts (interim rule applies until Tim decides)

| # | Conflict | Interim rule |
|---|---|---|
| 1 | Board approves two men (C09, C10); feedback says women only | Women only |
| 2 | Approved women are 168 to 175cm; feedback says tall | Height floor open; prefer tallest |
| 3 | C01 and C05 have dyed hair accents | Use natural-hair versions |
| 4 | Approved-people-only rule versus cast women | Resolved 2026-12-05: ASR-024 allows approved casting-board characters, real or generated; cast women on editorial pages only; homepage people-free |
| 5 | Single Ops persona versus a cast | Both allowed; lead open |
| 6 | Brand accents inside photos versus skin/sky/greyscale | Accent lives in the UI only |
| 7 | Denim exception in Ops canon | Black, grey or charcoal; blue denim open |
| 8 | Collars banned versus dress-shirt set idea | Resolved Dec 5: dress shirt allowed with no pants (skin balance) |
| 9 | Imagery spec bans looping backgrounds; footer video loops | No new loops |
