# Reference-adherence eval

## Earned motion

Before critique run `pnpm design:ref-pack --surface <surface> --route <route> --states .cache/states.json --prompt` from the root. Use `--json` for the frozen pack. Keep the state matrix local, one route at a time. Use stable element IDs, not customer content:

```json
[
  {"element":"track-row","kind":"item","before":false,"after":true,"trigger":"pointer","frequency":"occasional","treated":false,"easyToMiss":true}
]
```

Record presence for `item`, openness for `panel`, numbers for `value`, and `other` for unrelated changes. Mark `easyToMiss` only if the change would be hard to locate without feedback. Mark existing treatments even on other rows for the same element. Use `pointer`, `data`, `keyboard`, `hover` or `other`; frequency is `rare`, `occasional` or `frequent` (tens/day or more). With no evidence use `[]`. Keep the plain pack without local states for PR identity.

Compare the changed node's opacity at quarter intervals with the named reference. Check that final content is visible immediately under reduced motion. Reject extra treatments, replay on hover or keyboard, and animation that delays reading. The registry stores measurements, not new timing constants. To recapture in dark Chromium (original: 159), load `design-system.css` and `components/homepage/v3/stage.css` before mounting the two reference elements. Start with `data-placed` or `data-visible` false, read computed opacity to flush styles, toggle true, pause the CSS transition via `getAnimations()`, seek `currentTime` to each quarter of its duration and read computed opacity.

Run `design-motion.test.ts` in web Vitest before promoting changes. The prior review-only loop proposes nothing. Require a strict gain over that baseline on both splits and no decorative suggestions. Add each miss to calibration; revert a failing change.

## Still-image evaluation

Run `pnpm design:ref-judge --case <id>` or `pnpm design:ref-judge --all`.
Supply your local manifest with `--corpus <path>`. The default capture cache
is `.cache/design-ref-adherence`, which you can override with
`--captures <directory>`.

Each JSONL row specifies `id`, `surface`, `split` (`calibration` or
`held-out`), and `gold` (`label` of `adheres` or `violates`, with a
specific `violation` for the latter). Freeze the chosen Pen reference pack as
`pack.references` (capture descriptors), `pack.tokens` (allowed authored
color/size values), `pack.componentOwners` (required shared owners), and
`pack.sizes` (named measurements in pixels). Every capture descriptor has a
cache-relative `path` and a hex `sha256`. The `output` points to the PNG under
review and `facts` points to an evidence JSON object with `values`,
`componentOwners`, and `sizes` observed on that exact output revision. Keep
captures and evidence payloads in the cache.

The initial sources are the production certification reports JOV-16120 through
JOV-16126. The workflow runs are [47493686513] and [47493837081]. Use rejected
UI PRs and certified screens for the remaining cases. The artifact download
returned HTTP 403 in Codex Cloud, so the verified corpus and baseline still
need a capture source. Missing evidence produces a null score and makes that
split's accuracy unavailable.

[47493686513]: https://github.com/JovieInc/Jovie/actions/runs/47493686513
[47493837081]: https://github.com/JovieInc/Jovie/actions/runs/47493837081

## Promotion

1. Freeze the 20 gold labels and the 14 calibration / 6 held-out split.
2. Record the complete untuned baseline with its model IDs and date.
3. Promote a change only if held-out accuracy exceeds the baseline with no increase in false accepts.
4. Roll back changes that fail the comparison or have missing evidence.
5. Keep findings advisory until held-out accuracy reaches 85% with zero false accepts.
