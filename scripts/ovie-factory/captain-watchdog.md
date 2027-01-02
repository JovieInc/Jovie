# Captain watchdog runbook (JOV-17329 slice 2)

The hourly Capy automation "Captain watchdog" runs this runbook in one standing
thread. The decisions come from `captain-watchdog.mts`, which is deterministic
and tested. The agent only gathers inputs, carries out the listed actions and
reports.

## Watcher card

- **trigger:** Capy has no webhook for a failed thread, so a schedule trigger
  runs hourly (America/Los_Angeles). It's the slow backstop that slice 1's
  event path needs.
- **calls/day:** 24 runs × (10 thread reads + about 40 Linear reads + up to 10
  sends and 2 Linear writes), about 1,500 worst case.
- **cost:** $0 new spend. Model tokens run on the Codex subscription
  (`openai/gpt-6.2-sol`), and the Capy and Linear calls are free.
- **stop:** this is a permanent captain health signal. Exit review is on
  Dec 28 with the captains.
- **blue notes:** `captain-watchdog.mts` classifies Capy **Needs
  you** asks. Routine blockers (Gem loopback, Playwright WebKit 2287, Python
  venv, `QUEUE_FREEZE`, locked installs) get up to **two** auto-steer replies
  per ask key. True Tim Stops (paid Capy credits, secrets, outbound, prod data,
  live host/network changes) emit `jovie.factory-failure/v1` through
  `emitFactoryFailure` for the Ovie dashboard — not Slack, not silent blue
  dots. Optional `factoryThreads` in `captain-watchdog.json` watches extra
  non-captain threads the same way.
- **breaker:** 3 fresh stalls in 30 minutes hold every retry and file one
  alert. It closes on the next run below that rate. Each captain gets at most
  3 retries per failure episode, and Tim is alerted once after 2 runs that
  didn't recover it.

## GitHub runner

`captain-watchdog-run.mts` does all of this in code, and the hourly
`.github/workflows/captain-watchdog.yml` job runs it with no model calls. It
reads threads through the Capy public API, decides with `captain-watchdog.mts`,
sends retries and steers, files alerts, and posts the roll-up. State lives in
the Actions cache. The job stays off until the `CAPY_API_KEY` repo secret holds
a `read_write` service-user key. Once its first runs are green, disable the
Capy automation; this runbook remains the fallback.

The public API returns no failure text, so the runner never retries: a failed
captain gets an alert after two runs instead. It also can't see CI waits.
`captain-watchdog-run.test.mts` replays every run of the LLM automation from
Dec 18 and checks that the code takes the same actions.

## Each run (Capy automation fallback)

1. Read `scripts/ovie-factory/captain-watchdog.gather.execute` and pass its full
   contents, unchanged, as one `execute` program. It writes
   `~/.capy/work/captain-watchdog/snapshot.json`.
2. Run `node scripts/ovie-factory/captain-watchdog.mts ~/.capy/work/captain-watchdog/snapshot.json`
   from the checkout. It updates `state.json` and appends to `log.jsonl` in the
   state directory it prints as `dir`. Its JSON output holds the decisions.
3. Carry out each decision's `action`, and nothing else:
   - `retry` or `steer`: call `tools.thread.get` on `thread` again. Send
     `message` with `tools.message.agent({ to: thread, text: message })` only
     if the status is still `failed` (retry) or `idle` (steer). Otherwise
     skip it and log `skipped: status changed`.
   - `alert`: find an open JOV issue titled
     `Captain watchdog: <captain> (<thread>) not recovering`. Comment the
     reason on it if it exists. Otherwise create it with priority High,
     assignee Tim White, a body giving the reason, thread, charter, model and
     error text, and a related link to JOV-17329.
   - `wait` or `none`: no action.
4. If `breakerTripped` is true, file or update one JOV issue titled
   `Captain watchdog: retry breaker tripped` the same way.
5. If `rollup` is true, post one comment on JOV-17329 that starts with
   `Captain watchdog daily roll-up`. Give the previous Los Angeles day's counts
   from `log.jsonl` per captain: ok, stalled, fixed, steered and alerted, plus
   stalls, retries per stall and time to recover.
6. Cost guard: read `tools.thread.get({ thread_id: "this" })`. If any `llm`
   route is not `subscription`, or any `charged_dollars` is above `$0.00`,
   disable this automation with `tools.automation.update` and post one line
   on JOV-17329 saying why.
7. End the run with one message: one log line per captain (`line` from each
   decision), plus what each action did.

## Hard limits

- Never switch a captain's model, and never use a paid model, Capy credits or
  the Vercel AI Gateway. A retry resumes the captain on its own model.
- Blue-note **routine** steers may be sent while a thread is `waiting` (or
  `idle` / `working`). Other steers stay `idle`-only; retries stay `failed`-only.
- A reserved stop wins over routine text. Only a recognized, authorized ask
  can auto-steer; ambiguous asks escalate. The watchdog files the stop's
  category without copying the ask text into Linear.
- A blue-note stop stays pending until Linear confirms delivery. A rate limit
  or dry run leaves the same fingerprint retryable on the next watchdog run.
- Never archive or delete threads from the watchdog.
- Never put secrets in Linear, the log or the thread.
- To change behavior, change `captain-watchdog.mts` and its tests through a
  PR. Never improvise decisions in a run.
- Add every misclassified failure text to `captain-watchdog.json` with
  its correct kind, in a PR.
