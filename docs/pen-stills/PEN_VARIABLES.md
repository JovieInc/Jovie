# Pen variables (legacy parity check)

Code owns tokens and behavior; Pen is optional design reps (`DESIGN.md`). Token export and drift checks live in
[`docs/design/FIGMA_VARIABLES.md`](../design/FIGMA_VARIABLES.md). This file
only covers the older `pen-token-parity` check, which stays until nothing
depends on it.

Dark is the primary mode. Light values may be stored on a variable and are
not compared. The homepage headline stays locked: **Be found. Be understood.**

The live Pen file is not in this repo. Pen's CLI exports PNG, JPEG, WEBP, and
PDF, not variables. A `.pen` file is JSON, and its top-level `variables`
object is the source. CI compares the committed export
`pen-variables.json` with `design.tokens.json`.

## Generate and check the desired variables

Run `node scripts/invariants/pen-token-parity.mjs --write-desired` after
changing code tokens or Pen aliases. Run
`node scripts/invariants/pen-token-parity.mjs --check` to verify that the
desired export is current, every exported value matches, and coverage has
not dropped. Coverage counts distinct mapped variables over desired
variables. Explicit names in `pen-variable-aliases.json` override generated names.

After refreshing the live export, run
`node scripts/invariants/pen-token-parity.mjs --write-baseline docs/pen-stills/pen-variable-baseline.json`
to advance the committed coverage floor. Commit both JSON files together.
