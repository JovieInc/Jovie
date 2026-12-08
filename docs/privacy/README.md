# Privacy: what stays out of this public repo

Tim White, 2026-12-06: "keep pen files out of public git and other private
designs", "also private thoughts or cchat convos", and a lint "for pivate hsit"
and hate words, but "i dont wanna adopt a bunch of dumb rules like killing
whitelist as a term".

This repo is public. Private material lives in JovieInc/Ops under
`jovie-private/` (CI and scripts read it through `JOVIE_PRIVATE_DIR`).

| Never commit here | Put it in |
|---|---|
| Design sources: `.pen`, `.fig`, `.sketch`, `.psd`, `.xd`, `.blend`, `.afdesign`, `.penpot`, `.pencil/` | `jovie-private/design/` |
| Renders and briefs of unreleased designs, taste verdicts, rejected mock-ups | `jovie-private/design/` |
| Chat transcripts, thread or session ids, memory notes, relay markup, verbatim prompts | `jovie-private/` (or nowhere) |
| Investor, fundraising and strategy material | `jovie-private/` (private data guard) |
| Personal email, private names, slurs | nowhere; the lists live in `jovie-private/privacy/` |

## How it is enforced

- **Privacy lint, every PR.** `scripts/privacy/privacy-lint.mjs` runs
  [Betterleaks](https://github.com/betterleaks/betterleaks) 1.10.1 on the lines a
  PR adds, inside the required Security Evidence job. Public rules:
  `scripts/privacy/betterleaks.toml`. Offensive-word and private-term rules:
  `$JOVIE_PRIVATE_DIR/privacy/betterleaks.private.toml`, appended in CI. It is a
  ratchet: lines already on main never fail a PR.
- **Private data guard, every PR.** `.github/workflows/private-data-guard.yml`
  (shared JovieInc/ci guard) blocks investor and strategy paths and internal
  hostnames.
- **Privacy audit, every model upgrade.** `.github/workflows/privacy-audit.yml`
  runs on main when a model pin, a privacy rule or an eval case changes. It
  sweeps the whole tree with the lint and with the pinned audit model
  (`scripts/privacy/config.json`, task `privacy-audit` in
  `ops/models/task-registry.json`). A finding or an eval below the floor opens
  one repair issue.
- **`.gitignore`** ignores the design source extensions.

Run locally: `node scripts/privacy/privacy-lint.mjs --base origin/main`
(fetches the pinned binary). Set `JOVIE_PRIVATE_DIR` to your Ops checkout's
`jovie-private` to include the private lists.

## When it flags something

Move the file or the lines to `jovie-private/`, then add an eval case: a
synthetic one to `scripts/privacy/evals/cases.jsonl`, or, when the case needs
real private text, one to `$JOVIE_PRIVATE_DIR/privacy/evals/cases.jsonl`. The lint
eval must stay at recall 1 and precision 1. Never paste the flagged text into a
PR, issue or log; the tools print rule, file and line only.

Rules are ours only: no default inclusive-language or profanity packs. Ordinary
technical terms (whitelist, master, kill) are never flagged.

## History

Files removed from the tree stay in git history, branches, tags and PR refs.
Whether to rewrite history is Tim's call; nothing here rewrites or force-pushes.
