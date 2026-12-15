# Design loop

Product design and redesign run as one constant, event-driven loop. Code owns
tokens and behavior and Pen is optional design reps (`DESIGN.md` ship path,
Tim 2026-12-07); where a locked Pen frame exists, production is scored against it after every
deploy, the worst surfaces get redesigned or rebuilt, Tim swipes, and what he
approves ships and is checked again. No new cron, no controller on top of the
existing loops: each stage is triggered by the event before it.

## Stages

| # | Stage | Trigger | Who | Output |
|---|---|---|---|---|
| 1 | **Score** | Every post-deploy certification (`postdeploy-probes.yml`) | Script, no model | Ranked queue `jovie.design-loop-queue/v1` |
| 2 | **Redesign** | Queue changed and top item needs a new frame | Codex draws in Pen (Mac driver), Opus critiques | Candidate frames that passed critique |
| 3 | **Review** | A candidate passes critique | Tim, in Ovie (swipe) | Ovie taste card; `decision.json` with `locked`, notes |
| 4 | **Ship** | Approval | Codex builds from the frame | Merged PR; prod screenshot matches Pen |
| 5 | **Learn** | Same certification run | Script, no model | Funnel weights, notes become rules and eval cases |

### 1. Score (live)

`scripts/design/design-loop-rank.mjs` turns the pen-still-diff receipt that
production certification already writes into a ranked queue, worst first.
Frame severity is `0.7 × (1 − SSIM) + 0.3 × worst layout error` (section
height, mockup aspect and area, text-block offset), each capped at 1. A
passing frame scores 0; a failed frame with no measurement scores 1, so it is
looked at rather than hidden. A surface takes its worst frame. Score is
`round(100 × severity × weight)`.

The queue is written to `PROD_CERT_DESIGN_QUEUE_OUT` and uploaded with the
certification receipts, and the one Pen-match issue (`prod-looks`,
`PEN_MATCH_LOOP.md`) lists drifting surfaces in that order with their score.
Run it by hand with `pnpm design:loop-rank --receipt <receipt.json>`.

Two lanes come out of the queue:

- **Build lane (drift).** The locked frame is right and code drifted. This is
  the existing Pen match loop: fix code, never thresholds.
- **Redesign lane (taste or conversion).** The frame itself needs to change.
  Stage 2 takes it.

### 2. Redesign

One lane per surface, one writer per Pen canvas. Codex draws on Tim's Mac
through the Pen driver; the cloud never drives Pen. Opus critiques each
candidate against the taste rules (`TASTE_LIBRARY.md`, `anti-slop-rules.json`,
the art-direction invariants). A failing candidate is redrawn, not graded:
"reshoot, don't grade". Tim only sees candidates that passed.

#### Request and candidate folders

The cloud and the Mac driver meet only through files. The loop folder is
`DESIGN_LOOP_DIR`, default `~/Documents/Jovie/Design Loop` on the Mac.

```text
<loop dir>/requests/<surface>-<sha8>/
  request.json        jovie.design-loop-request/v1, cloud writes once
  render-*.png        current production render, cloud writes once
  lease.json          pen-writer-lease/v1, driver writes when it takes the request
  candidates/<n>/
    candidate.json    jovie.design-loop-candidate/v1, driver writes
    frame.png         the drawn frame, driver writes
```

- **Request.** `pnpm design:loop-request write --queue <queue.json>` turns
  the top redesign-lane surface (a drifting surface with no locked Pen frame)
  into a request, plus any surface named with `--surface x --why
  taste|conversion`. It carries the score, the failing sections with their
  routes and Pen node ids, the taste rules and earlier verdicts. A folder that
  already has `request.json` is never rewritten.
- **Candidate.** The driver writes `{ schema, requestId, penNodeIds, image }`,
  where `image` names the PNG in the same folder. One writer per canvas: the
  driver takes the request under `pen-writer-lease/v1`
  (`scripts/design-write-swarm/contract.mjs`) before it draws.
- **Collect.** `pnpm design:loop-request collect --out <json>` returns every
  valid candidate as critique input (`jovie.design-loop-critique-input/v1`)
  and lists malformed ones with their problems, never dropping them.
- **Transport.** Each production certification writes the request folders
  into the `prod-cert-receipts-<run>` artifact under `design-loop/`. How they
  reach the Mac folder is the driver session's choice; the folder layout is
  the contract.

### 3. Review

Only a candidate whose `critique.json` says `"verdict": "pass"` reaches Tim.
On the Mac, the driver runs

```sh
JOVIE_OVIE_TOKEN=<ovie bearer> node scripts/design/design-loop-request.mjs publish
```

which posts each one to `POST /api/ovie/design-candidates`
(`jovie.design-loop-candidate-submission/v1`): the frame PNG and the first
section's production render. The server keeps both in private Blob storage
(Pen frames never get a public URL) and files one Ovie taste card per
candidate, so it lands in the inbox and the swipe queue with the new frame
first and the page as it ships today beside it. Sending the same candidate
again replays; different images for the same candidate conflict (409).

`publish` is safe to rerun. `sync` reads each answer back
(`GET /api/ovie/design-candidates?requestId=&candidate=`,
`jovie.design-loop-candidate-status/v1`) and writes it beside the candidate
as `decision.json`. `locked: true` is the lock: Tim said yes, and that frame
is now the target. Silence never locks a frame; at the deadline the card
rejects and the surface stays in the redesign queue. Notes are turned into
rules or eval cases.

### 4. Ship

Codex builds from the approved frame through the Pen match loop. Done means
the next production certification shows that surface matching (`pnpm
done:check`), not that a PR merged.

### 5. Learn

Funnel weights come from the one canonical funnel source
(`apps/web/lib/ovie/company-state-funnel.ts`) and are passed as
`PROD_CERT_DESIGN_WEIGHTS`, so a surface that loses paying users ranks above
one that only looks off. Absent weights, every surface weighs 1. The queue's
`totalScore` is the live drift metric.

## Rules

- **Ratchet, then pay down.** A new check never blocks the workforce. It
  starts as a ratchet with one paydown job.
- **RSI.** A change to the scorer or critique is promoted only when it beats
  the current baseline on the seeded cases (`PEN_MATCH_LOOP.md` step 7). The
  loop never widens its own permissions, spend or outbound.
- **One metric source.** Drift and conversion numbers come from their one
  canonical producer and are shipped everywhere from there.
- **No flags.** Pre-launch, each stage ships live.

## Cost

| Stage | Model | Cadence | Daily cost |
|---|---|---|---|
| 1 Score | none | per deploy | $0 |
| 2 Critique | Opus 5.5 ($4 / $20 per MTok, cached rules $0.20) | batched once a day, top 3 surfaces, only if the queue changed, at most 2 redraws | about $0.08 per critique, at most ~$0.75 a day |
| 2 Draw, 4 Build | Codex | per approved item | inside the Codex plan |
| 3 Review, 5 Learn | none | event driven | $0 |

A critique is about 10K input tokens (rules plus two or three images) and 2K
output. Rules are cached. No stage wakes without an event.
