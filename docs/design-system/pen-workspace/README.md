# Pen workspace (canonical)

Pen is the design source of truth for Jovie. Golden Path certification
exports its frames from the `.pen` file in this folder and compares them
with production (`scripts/invariants/pen-golden-path.mjs`).

Put the whole workspace here, not only the `.pen` file: the canonical
`Jovie Design Studio — canonical.lib.pen` plus the folders it loads from
(fonts, images, `hero-studies/` shaders), with the same relative paths it
has on disk. Certification copies this folder, so the committed file is
never written by an export.

Until this folder holds a `.pen` file, certification falls back to the
`PEN_GOLDEN_PATH_FILE_URL` copy and logs that it did. That copy has not
changed since at least 2026-11-26 and lacks the `hero-studies/` shaders,
so it is behind the design.

Approved cloud drafts still splice in from `../pen-accepted/` on top of
this workspace.
