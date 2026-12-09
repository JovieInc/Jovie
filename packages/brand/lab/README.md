# Offline brand geometry lab

The lab reads the generated geometry from the one-source Jovie construction.
Use Python 3.10+, Pillow and Inkscape already available on the machine. Prepare a
private directory outside the checkout with mode 0700 and keep the inputs,
receipts, review key and artwork there.

Pass a JSON array of 1–36 proposals and the private directory to
`python3 packages/brand/lab/evaluate.py INPUT OUTPUT_DIR`.
Each proposal contains exactly an `axis` and a nonzero integer `delta`.
`icon_degrees` rotates the existing icon by up to eight degrees in either
direction. `ov_spacing` moves the v and following glyphs by up to 24 font units
in either direction. Each proposal varies one parameter.

The evaluator renders at 16, 20, 24 and 32 px. It checks center counter ink,
removed ink relative to a same-weight closed ring, adjacent glyph overlap and
the minimum o–v gap. The 20 px icon uses the incumbent text master. The light
and dark comparison uses the same transparency mask and swaps the incumbent
ink and cream. Raster measurements are relative to the frozen incumbent and
depend on the pinned renderer recorded in the receipt.

A batch drops identical inputs and raster duplicates. It advances at most one
candidate per axis, with a measured gain and no regression at any size. The
receipt records each disposition and the frozen source and evaluator hashes.
An explicit second invocation can use new hypotheses if the first batch
advanced a candidate and the frozen inputs match. Stop at two invocations, no
advancement, or cancellation. An interrupted invocation consumes its batch
slot. The evaluator runs offline and makes zero API calls.

Open `blind-review.html` privately and keep `review-key.json` with the
experiment operator until responses are recorded. Collect independent
side-by-side taste and wordmark reading judgments, then test delayed icon
pairing against the incumbent and separately selected distractors. Keep the
sidebar, favicon, Smart Link footer and Mac tile/tint out of proposal tuning.
Check those placements after independent review. The SVG drafts import into
Pen as editable paths. Raster results alone do not establish recognition,
clearance or approval to change product art.
