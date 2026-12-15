---
paths: ["apps/**", "packages/**", "workers/**", "scripts/**", ".github/**", "services/**", "canon/automation-registry.jsonl", "canon/schedulers.json"]
---

# Watchers: Events First, Polling Only When It Pays

EVENT: Founder direction, 2026-12-13 (voice): models "ping a server every
fucking five minutes all day long" and that "just burns usage". When agents
write monitoring, watchers, checks or tests, "lean on event driven and batching
and debouncing and rate limiting and circuit breakers". Poll aggressively only
"when and where it matters" and "if the economics of it are handled", never
"because you were too lazy to... architect it".

This extends [event-driven](event-driven.md) (pipelines act on the event and
keep a clock only as a backstop) to every watcher anywhere: app code, workers,
scripts, CI, Mac launchd, Codex heartbeats, Claude routines, Summer schedules,
Capy captains and anything a brief asks an agent to "keep an eye on".

## What counts as a watcher

Anything that wakes on a clock to find out whether something changed: a cron
or schedule more often than hourly, `FREQ=MINUTELY`, a systemd or launchd
interval, `setInterval` or a sleep loop that does I/O, a TanStack
`refetchInterval`, a Swift timer, an agent heartbeat, or a routine that
re-reads a page, inbox, queue or API. A model wake is the most expensive kind:
one agent heartbeat every 5 minutes is 288 model turns a day.

## Decision ladder

Take the first rung that works and say in the card why the rungs above it did
not.

1. **Event.** A webhook or push from the source (Linear, GitHub
   `workflow_run`/`check_suite`, Stripe, Sentry, Vercel `deployment_status`,
   App Store Connect, Capy/Linear agent-session updates), a queue message, a
   database trigger, a file-change event, or a server push to the client.
2. **Piggyback.** Read the state on a call that already happens: a response
   header, the next user request, an existing tick on the platform's one
   shared scheduler (`canon/schedulers.json`). Never a second clock.
3. **Batch and debounce.** Coalesce many checks into one read (one query for N
   entities, keyed by identity such as head SHA or issue id), debounce bursts,
   and run on the shared scheduler.
4. **Polling with backoff.** Only when no event exists and the answer matters
   soon. Start fast only while a change is expected (a job just started),
   back off exponentially to the slowest useful interval, pause when nobody is
   looking (tab hidden, Mac asleep, task done), and stop at the end condition.

## The watcher card

Every new watcher on rung 3 or 4 carries a card where the clock is declared.
In code it is a comment on the line or within 15 lines above:

```ts
// watcher: trigger=no vendor webhook; job status only by GET
//   calls/day=48 worst case (30m backoff ceiling) cost=0: own API, cached
//   stop=job finished or 2h elapsed breaker=3 failures -> pause 1h + alert
```

In `canon/automation-registry.jsonl` it is a `watcher` object with `trigger`,
`callsPerDay`, `costPerDay`, `stop` and `breaker`. In a brief, routine prompt,
Capy charter or Linear issue that sets up a watcher outside the repo, the same
five fields go in the text.

- **trigger:** the event that drives it, or why no event exists.
- **calls/day:** worst case, counting every external call per wake, not just
  wakes. For a model wake, count turns.
- **cost:** $/day at that worst case, including paid external APIs (Tim
  2026-12-13: count predicted external API hits, not just inference), or
  `0: <why>` for free calls.
- **stop:** the condition that ends it. A watcher with no end is allowed only
  for a permanent health signal, and then its registry entry is its owner.
- **breaker:** what it does after repeated failures: back off, pause, alert
  once (deduplicated), never retry hot. A breaker that trips files or updates
  a fingerprinted issue, so nothing fails silently.

## Enforcement

`scripts/watcher-cost-guard.mjs` runs in PR Fleet Rules. It is a ratchet: it
fails only on watchers the diff adds without a card, and on new sub-hourly
registry entries without a `watcher` object. Existing watchers are paid down
by one job (the inventory and follow-ups for this rule), never by whoever
touches the file. A UI timer with no I/O nearby (a clock face, an animation)
is not a watcher. A clock of one hour or slower needs no card.

Reviewers and briefs hold outside-repo watchers (Claude routines, Codex
heartbeats, Summer schedules, Capy watchers) to the same card. An agent asked
to "keep an eye on" something answers with the rung it chose and the card,
not with an open-ended poll.
