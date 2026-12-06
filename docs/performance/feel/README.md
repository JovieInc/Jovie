# Interaction feel gate

The gate measures what a person feels while using the app: how long a keystroke
takes to paint, whether things jump or flicker, and whether frames drop. It
fails a pull request only on new jank. Jank that is already in
`baseline.json` is listed as known debt and does not block.

## What runs

`.github/workflows/pr-visual-review.yml`, step "Measure interaction feel", on
every pull request that changes UI inputs. It runs against the exact head build
on `:3100`, with the synthetic `creator-ready` persona. It reads no production
data and writes none.

| Scenario | Flow | Platforms |
|---|---|---|
| `chat-composer-typing` | Type a prompt with real keystrokes, backspace, retype | desktop, mobile |
| `onboarding-composer-typing` | Same on `/start`, signed out | desktop, mobile |
| `command-palette` | Open with Cmd+K, type a query, close | desktop |
| `shell-sidebar-nav` | Click through the sidebar's app routes | desktop |
| `contacts-table-scroll` | Wheel the contacts table, open a row | desktop |
| `homepage-scroll` | Wheel the homepage top to bottom | desktop, mobile |

Mobile is 390x844 with the CPU throttled 4x. Each cell runs on three fresh page
loads, because first-keystroke jank happens once per load, and the gate scores
the median. One more unscored pass saves a PNG filmstrip of the flow to the
evidence artifact (`pr-visual-review-<pr>-<sha>`, folder `feel/frames`) for the
frame review.

## What it measures

From `apps/web/tests/feel/feel-probe.ts`, inside the page:

- **Input-to-paint latency** from the Event Timing API at a 16 ms threshold
  (the 104 ms default hides keystroke jank): p95 and first interaction.
- **Layout shift**, including shifts within 500 ms of input. CLS drops those,
  which is how the composer's first-keystroke jump went unseen.
- **Jumps and flicker** of the watched elements, frame by frame. A jump is a
  single-frame move over 4 px. Flicker is a box that returns to an earlier
  box within four frames.
- **Dropped frames** from requestAnimationFrame gaps, and the longest blocking
  frame from Long Animation Frames.

Budgets come from `INTERACTION_CLASS_BUDGETS` in
`apps/web/scripts/performance-interaction-manifest.ts`, per scenario in
`apps/web/tests/feel/feel-scenarios.ts`.

## Verdicts

`apps/web/scripts/feel-ratchet.ts` judges every metric:

- **pass**: within budget.
- **debt**: over budget, but no worse than the baseline plus runner noise
  (latency 25% + 17 ms, shift 0.005, jump 2 px, 2 dropped frames, no new
  flicker). Listed in the step summary; does not block.
- **regression**: over budget and worse than the baseline, or a new scenario
  over budget, or a flow that timed no interactions. Blocks.

## Turning a jank report into a permanent test

1. Add a scenario to `feel-scenarios.ts` that reproduces the flow with real
   input (`keyboard.type` with a delay, `mouse.wheel`, clicks; never `fill()`),
   and watch the element that moved.
2. Run it against a local build and confirm it fails on the jank:
   `BASE_URL=http://127.0.0.1:3100 pnpm --filter @jovie/web feel:measure`,
   then `pnpm --filter @jovie/web feel:check`.
3. Commit the scenario. Its first baseline is written from the PR lane's
   receipts, so the jank lands as known debt and the paydown job owns it.

## Ratchet and paydown

The baseline only goes down. After a fix, download the PR lane's receipts and
run `pnpm --filter @jovie/web feel:baseline --receipts <dir>`; existing entries
take the lower value and nothing rises. `--reset` reseeds from scratch and is
only for the first seed or a new runner class, recorded in `measuredOn`.

Budgets are promoted the same way as any eval threshold: tighten a budget only
when the last baseline beats it on the runner, and roll the change back if the
next runs turn it into noise.

One paydown issue lists every debt cell. It closes when the baseline has no
cell over budget.
