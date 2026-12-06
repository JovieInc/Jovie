# Pen workspace (canonical)

Pen is the design source of truth for Jovie. Golden Path certification
exports its frames from the `.pen` file in this folder and compares them
with production (`scripts/invariants/pen-golden-path.mjs`).

Do not commit the workspace here. This repo is public and the privacy lint
blocks `.pen` files (docs/privacy/README.md). The canonical workspace lives on
Tim's Mac and its CI copy belongs in JovieInc/Ops
`jovie-private/design/pen-workspace/`, read through `JOVIE_PRIVATE_DIR`
(follow-up in Linear).

Until certification reads the Ops copy, it falls back to the
`PEN_GOLDEN_PATH_FILE_URL` copy and logs that it did. That copy has not
changed since at least 2026-11-26 and lacks the `hero-studies/` shaders,
so it is behind the design.

Approved cloud drafts still splice in from `../pen-accepted/` on top of
this workspace.
