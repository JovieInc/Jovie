<!--
spec-version: 2.0.0
doc-freshness: docs/marketing/ART_DIRECTION_BIBLE.md
-->
# Photo and Video Art Direction Bible

The full art direction for editorial photos and video (cast, wardrobe,
styling, sets, light, lens, grade, retouching and motion) is kept privately,
outside this public repository. Agents that generate or judge editorial
imagery load it from the private design folder, the same way the taste
library reads its private ledger from `JOVIE_TASTE_LEDGER`.

This file keeps only the rules that touch the product and the page.

## Public rules

1. **Placement:** editorial imagery goes on editorial pages. The homepage
   stays product-led and people-free (ASR-024, ASR-052).
2. **Type and people:** type never sits over a person (ASR-026).
3. **Color in the page:** the section accent lives in the UI around a photo,
   never inside it (ASR-010).
4. **Ratios:** 2:1 or 2.40:1, falling back to 16:9; vertical 4:5 or 9:16
   (ASR-053).
5. **Product video:** keeps its captions and controls, never autoplays, and
   shows no generated text or UI (ASR-013, ASR-039).
6. **Real world:** real brands, places and people are mood references only,
   never a recognisable likeness (ASR-024).
7. **Two languages:** every marketing page moves between two visual
   languages and declares which one it leans into (`precision`, `cinematic`
   or `mixed`). Precision product is for gearheads and early adopters: exact,
   dark, futuristic UI in the spirit of Linear, Raycast, Rekordbox and Lexicon
   DJ's dark mode, where a 4 ms smart link is the point. Cinematic lifestyle
   is a believable life the viewer steps into: set-designed, composed and
   colour-graded frames, shot over the shoulder with no faces, so the moment
   reads as the viewer's own (Tim, 2026-12-05). The homepage leans precision
   (rule 1).
8. **Who the pictures are for:** imagery and section pages lean into the
   focus ICP, DJs who vlog and make tour and YouTube content. General page
   headlines stay ICP-agnostic.
9. **Editorial cards:** an editorial card on a marketing page is 2.40:1 with
   a media radius that scales with the asset's size, taken from the radius
   scale: the smaller the asset, the smaller the radius (DESIGN.md lock 4;
   Tim, 2026-12-14). The photo or
   video runs full bleed inside it, Apple style. The image is the card: no
   border, stroke, padding, mat or inner frame (Tim, 2026-12-05: "full bleed
   cards ... no borders, really, just frame"). Never round an image fully or
   into a pill; it reads as a button. People avatars are the one exception and
   stay circles (Tim, 2026-12-14) (Tim, 2026-12-05: "I wouldn't go rounded
   full on the image like that because it's confusing"). Every frame, card
   and screenshot uses the same radius; phones keep their device corners.
   Stills first; video later. ASR-059.
10. **Shot like a DP:** judge every rendered viewport as one shot, the way
    a Fincher DP would. Type sits on a plane you could planar-track into the
    background, in focus with that plane; secondary elements sit in the soft
    planes; background, overlays, CSS blur, grain and grade share one lens.
    Rack focus pulls between those planes. This covers everything that
    renders, Three.js scenes, shaders, images, Lottie and video included:
    each layer joins the shot through luminance masks, matched vignetting,
    depth of field and grade, so no layer looks pasted on. The lens is
    spherical by default; anamorphic traits (oval bokeh, subtle flares) are
    an explored look on a frame or two and a taste call for Tim, never a
    default (ASR-060).

11. **Product shots are live code, composed like mock-ups:** product UI on
    marketing pages is built in code from the real app components with
    fixture data, never screenshots, so drift stays minimal. Pen designs the
    frame, crop and lighting around those live components; code renders them.
    The precision language still shows the product the way Linear and Raycast
    do: cropped to the part that tells the story, set on one plane in a
    composed frame and lit on purpose (one light source, a key, a rim, a
    falloff), at a media radius scaled to its size. Phones keep device corners,
    chrome stays muted, no fake 3D, and the data is truthful. Photos and art
    live in file storage so they can be swapped without a deploy, with the
    taste lint run at upload. Any shot that truly can't be code is flagged and
    labelled CONCEPT. Never a full-screen screenshot, and never an empty or
    unpolished view (Tim, 2026-12-05: "should look more like a linear like
    product mock-up or like a raycast mock-up with like well art directed
    light effects"). ASR-061, ASR-052.
12. **Accents are moments:** colour draws the eye to the one meaningful thing
    in the frame: the plan we recommend, the line in a benchmark that matters.
    Everything else stays grey. One treatment per element: a border, a line
    or a light, never a dot plus a glow. Text never changes colour; only
    entity chips keep their set colour (Tim, 2026-12-05: "the colors drawing
    your eye to something ... meaningful"; "don't stop changing text color").
    ASR-062.
13. **Cable management:** in every photo, render and generated image (studios,
    DJ booths, desks, sets), no cables strung around and no visible plugs,
    power strips or adapters. Gear reads as powered; the wiring is hidden or
    routed out of frame (Tim, 2026-12-05: "I don't want to see like cables
    strung around the place, but I also don't want to see shit like on
    fucking plugs"). Same review bar as freshly steamed clothes. ASR-063.

Product shots, plates and stages follow [IMAGERY.md](IMAGERY.md).
