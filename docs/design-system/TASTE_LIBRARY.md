# Taste library

Tim's keep, kill and fix calls on design and imagery, and the critic that
learns from them. Rules say what a frame must never do. This library holds the
judgment the rules can't write down: what Tim actually kept and killed, in his
words, next to the frame.

## The ledger

Tim's verdicts and the frames they judge are private. This public repo holds
only the code, the schema and a few product-UI seed rows
(`docs/design-system/taste-labels/labels.jsonl`). The real ledger is a jsonl
outside the repo, named by `JOVIE_TASTE_LEDGER`, with its images and
`embeddings.json` beside it. On the Mac, keep it outside the checkout (for
example `~/.jovie/taste/labels.jsonl`); the design channel's copy lives in its
private project files. Never commit a row, a frame or an eval report from it.

`scripts/invariants/art-direction/taste-labels.mjs` validates both: CI checks
the public rows, and `validate` checks the private ledger too. One row per
call:

- `verdict`: `approve` (keep), `reject` (kill) or `fix` (right direction, named change).
- `words`: Tim's exact words, typos included. `wordsNote` says when they were
  joined from two messages or split from one.
- `date`, `sourceRef`, `frame` (the Pen frame or page), `asset` (versions of the
  same thing share one key), `rules` (ASR ids), `by` (`tim`, or `agent` for an
  agent's own opinion, which is never ground truth).
- `image` (relative to the ledger's folder), or `imageStatus: "unrecoverable"`
  with a note. Export a frame from Pen and run
  `taste-labels.mjs attach --id <id> --image <file>`.
- `split`: `library` rows feed retrieval; `heldout` rows are the frozen test
  set. New rows are assigned by a hash of their id until 50 are held out.
  Never move a row between splits by hand. The public seed file is frozen,
  so its rows carry no `split`: it is derived from the same hash on read.

Record a new call with `taste-labels.mjs add` (see its header); it refuses to
run without the private ledger. Rule changes still go through the
[Design Learning Ledger](DESIGN_LEARNING_LEDGER.md).

## Retrieval critic

`scripts/vision/taste-library.mjs` embeds every labelled image with a local,
keyless feature backend (layout thumbnail plus palette histogram, computed
with sharp) and hashes the words around each call. `embed` refreshes the
public index (`taste-labels/embeddings.json`, checked by the art-direction
lane) and the private one beside the ledger.

`scripts/vision/taste-critic.mjs review --image <file> --text "<context>"`
sends Opus 5.5, over the subscription CLI, the
[art direction bible](../marketing/ART_DIRECTION_BIBLE.md), the anti-slop
rules and Tim's 6–12 nearest calls (at least two keeps and two kills or
fixes, never held-out rows). It answers keep, kill or fix with the rule or
call it leaned on, and fails closed on anything else.

When the default Claude transport fails, the critic retries once on the art
evaluator's OpenAI route through Codex. The model registry's `alsoRoutes`
entry supplies the fallback, and the result records the first failure in
`fallbackFrom`. Pass `--model` to pin a single route.

In a Codex cloud task without a nested CLI, run the review with
`--print-prompt`, inspect the listed images, and save the JSON verdict. Run
the same review with `--answer <file>` in place of `--print-prompt` to check
the verdict and citations against the same retrieval. Run the critic before
shipping marketing imagery or a hero frame.

## Agreement test (Dec 19, 2026)

`scripts/vision/taste-eval.mjs run --write` (on the Mac, with the private
ledger set; the report is written beside it) judges every held-out row that has
an image twice, rules only and rules plus retrieval, one model call at a time.
It passes when retrieval agrees with Tim on at least 85% of a full held-out
set, and Tim's corrections per reviewed asset (fix and kill calls over
distinct assets, per day) are at most half the Dec 4 baseline.
`taste-eval.mjs status` shows the set size, image coverage and the baseline
without calling a model.
