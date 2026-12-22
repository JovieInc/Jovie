# Release loop

Always be shipping, always be releasing, always be distributing.

> "we need to always be shipping, always be releasing, and always be distributing and
> marketing ... Because right now, all we're doing is always building." (Tim, founder
> call, 2026-12-17)

Building is not the goal. Every slice of work ends in something real people can run,
measured against a gate, then put in front of more people. The loop never stops: as
soon as a slice is released, its gate gets stricter and the next slice starts.

Machine-readable contract: [`release-loop.json`](./release-loop.json) (roadmap, stages,
gates, thresholds, history). Eval runner: `packages/jovie-cli/scripts/release-gate.mjs`.
If this page and the JSON disagree, the JSON wins and this page is fixed.

## Three independent tracks

> "separate shipping from releases, separate releases from dog fooding, make these
> independent kind of structures" ... "as soon as like something gets bottlenecked, it
> just shuts down the whole fucking company rather than shutting down just that product."
> (Tim, founder call, 2026-12-17, speech transcript)

Shipping, dogfooding and releasing are separate tracks. None waits on another, and a
bottleneck stops only the product it belongs to.

| Track | What moves | Gated on | When it misses |
| --- | --- | --- | --- |
| Ship | Every change to main, all the time; bug fixes fast | Its own quality gates (CI, merge queue, Golden Path) | That change waits; other changes keep shipping |
| Dogfood | New features in front of Tim's account and agents first (a first launch may use an expiring flag, see Flags) | The feature works on Tim's account | That feature waits; shipping continues |
| Release | A surface's version goes to its audience: marketplace, app, CLI, MCP | That surface's release and certify metrics | A persistent goal job drives the missed metric until it passes; other surfaces and shipping continue |

Each surface (CLI, MCP server, Claude plugin, apps, growth loops) has its own gates and
its own circuit breaker (JOV-16646): the first failure pauses runs on that flow only,
one repair job is opened, and runs resume after the fix merges, deploys where it tripped
and one probe passes. The breaker is code, not a runbook:
`scripts/ovie-factory/circuit-breaker.mts` (`gate <surface>` before a run, `record` for
trips and repairs, `act` files the one repair issue). Allocation is deterministic
and learns: agent time goes to the surface whose next missed metric unlocks the most,
measured by what each fix actually moved.

### Flags: a surface's first launch only (Tim, 2026-12-17)

> "dog food should go behind a flag, but only the first time we shipped that surface...
> whether or not someone can see something is purely based on confidence of whether or
> not it's gonna work... not whether or not I've seen it."

1. **When a flag is allowed.** Only the first launch of a surface (a new product, flow or
   tool nobody has used) may ship behind a release flag for dogfood. Later changes to that
   surface ship live. Visibility follows confidence that it works, never whether Tim has
   seen it.
2. **How long it holds.** Confidence and blast radius set the hold, mechanically:

   | | Low blast radius | High blast radius |
   | --- | --- | --- |
   | **High confidence** | No hold: flag turns off as soon as dogfood checks pass | Hours: dogfood checks, then a sticky 10% and 50% step |
   | **Low confidence** | Hours to a day | Days to weeks, with 10% and 50% steps |

   Blast radius counts who and what a failure reaches (signup, money, data, everyone vs
   one tool). Confidence comes from the gate receipts, not from opinion.
3. **Every release flag expires.** It carries an owner and an expiry set from the matrix.
   At expiry the flag either turns off (feature live for everyone) because checks passed,
   or a repair job opens; it never sits silently.
4. **Perpetual hold** only for a change that could break everything and cannot be tested
   safely on a small group of users.
5. **Removal is automatic.** Flags are added, turned off and deleted by agents; manual
   removal is acceptable while the automation is built (Tim's standing rule: he never
   manages flags).

**Adopted from fast-shipping teams (benchmark, 2026-12-17).** We compared our loop with
how Ramp, Anthropic's Claude Code team, Replit, Stripe, GitHub, Meta, Netflix, Linear
and Vercel ship (sources in the PR). The rules we take:

6. **Two kinds of flag.** Release flags (above) always expire. Each surface may keep one
   kill switch that defaults on, only rolls back, never hides unshipped work, and is what
   its circuit breaker flips (consistent with OS §1.16). Kill switches are drill-tested so
   a rollback is known to work before it is needed.
7. **Stale flags clean themselves up.** When a release flag has served one value to
   everyone for 7 days, or passes its expiry, a job opens the PR that deletes it and its
   dead code; it merges on green. CI rejects a new flag with no owner or expiry.
8. **Canaries judge themselves.** A production promotion first serves a small sticky slice
   and is compared with the current release on the surface's gate metrics. A fail rolls
   back automatically and opens one repair job; a pass promotes. "Roll back first, ask
   questions later."
9. **Both sides tested.** While a release flag is live, CI runs the surface's tests with
   the flag on and off.

What we already match: ship continuously to internal users first and release externally
on a short cadence, keep changes small, and be willing to unship.

### Heads-up display in Ovie

One view in Ovie shows the release pipeline:

- **Top:** the next release candidate as a small pipeline, for example "CLI: 4 of 5
  release metrics", each metric with its value, its floor and what holds it (the issue
  and the agent on it).
- **When every metric passes:** the candidate reads "certified for release" and moves to
  a "recently certified" list with its next step ("CLI: prepping for marketplace"); the
  top moves to the next candidate.
- Data comes from the gate receipts and `release-loop.json` history only, never a
  hand-kept number.

## Ship when acceptable, then ratchet (Tim, 2026-12-17)

> "every single part of the company, every single capability ... has to be measured on
> some kind of binary metric of is this acceptable? Is it not acceptable? And acceptable
> just means the bare minimum for yeah, we can put this out in the world and start
> learning ... It doesn't mean perfect ... Stop trying to achieve PMF before you fucking
> ship something ... Ship the smallest thing that we can get out in the world and learn
> from." (Tim, founder call, 2026-12-17, 12:30 PM PT, speech transcript)

1. **One binary gate per capability.** Every capability, in the product and in how the
   company runs, has one acceptable-to-ship gate. The answer is acceptable or not
   acceptable, with no partial credit: a fail or an inconclusive run is not acceptable.
   In code this is `acceptable()` in `release-gate.mjs`, which is true only for a pass.
2. **Acceptable means the bare minimum to learn from.** Not perfect, and not
   product-market fit. The release stage holds this bar; certify and benchmark are the
   higher bars that come later and never hold the first launch.
3. **Ship on pass.** The capability launches the moment its gate passes. Nobody waits
   for a better version first.
4. **Quality rises after launch, from real use.** RSI turns real user picks, feedback
   and failures into corpus cases, and the floors ratchet. No quality work beyond the
   acceptable gate on a capability no user has asked for yet.
5. **No gate, no ship.** A capability is registered in `release-loop.json`
   (`acceptable_gate.capabilities`) with its release gate before work on it starts. The
   contract tests fail if a release gate is unregistered or a registered gate has no
   thresholds or ratchet.

## The loop

1. **Roadmap.** One roadmap with two parts. *Locked* is the ordered list of slices we
   are committed to; it changes only on Tim's word. *Unlocked* is everything else, and
   an unlocked item moves into the locked list only when its unlock condition is met.
2. **Smallest shippable slice.** Take the next locked slice and cut it to the smallest
   outcome a real user can use end to end ("a working smart link from a Spotify URL",
   not "smart link infrastructure"). Ship code to main on green as usual.
3. **Verify the outcome.** Prove the outcome in production with a real call, not a
   test double: input in, the promised result out, on the public surface.
4. **Release gate.** Run the slice's eval corpus through the real public surface and
   score it. Pass means the slice is released to its first public surface.
5. **Certify.** A stricter gate before we send the result to people: first on Tim's own
   account, then on the first target customers.
6. **Distribute.** Put the certified slice where people find it: marketplaces, outreach,
   launch posts. Dogfood each marketplace with one agent before listing it.
7. **Ratchet.** After every launch, each gate floor moves up to what we measured, less a
   margin. Floors never loosen.
8. **Next slice.** Start step 2 on the next locked slice. Growth loops never wait for
   a later stage of the current slice.

Every production failure becomes a corpus case (RSI): the run that found it adds the
input and the expected outcome, the fix must make that case pass, and the case stays
in the corpus forever. A promotion happens only when the new version beats the
baseline on the same corpus, and a regression rolls back.

## Stages and gates

| Stage | Bar | Corpus | Needs Tim |
| --- | --- | --- | --- |
| Release | Low (YC bare minimum): does what it says, every outcome documented, no wrong recordings, the other provider found at least 40% of the time | Curated slice corpus | No |
| Certify on Tim's catalog | High: the bar before we send links to people. Every song resolves to its claimed page with the big services listed | Every released Tim White song (`packages/jovie-cli/scripts/certify-corpora/tim-white.json`) | He looks at every link before the next artist |
| Benchmark | Per ISRC: our verified service count reaches the verified union of ours and each benchmark provider's | Same songs | Only if access needs new spend or a key |
| Certify on target customers | High, links pre-built so their first run is a cache hit; coverage relaxes by confidence ratchet | Target artists' discographies | No (building links only; no contact) |
| Distribute | Dogfood per marketplace; outreach drafts in Ovie's inbox | Same corpus through each marketplace's install path | Yes: every listing, message and post |

Tim's words on the release bar (founder call, 2026-12-17, paraphrased from speech):
the release bar is the YC bare minimum, not his quality bar; "does the thing say what
it's gonna do"; Spotify in gets Apple back and vice versa "at least 30, 40% of the time"
is shippable; a higher bar applies before we send it to people. He asked agents to set
the numbers, since his instinct is to set them higher than is reasonable to ship.

### Benchmark

Tim's words (founder call, 2026-12-17): "it's almost like a two-tiered thing ... some
percentage on one gate, but then there's also like a benchmark ... the benchmark could be
non-blocking, but it should certainly be a follow-up ... or potentially it's blocking on
reaching out to that customer."

The benchmark is internal. For each ISRC in a certify corpus:

1. Our resolver returns N services (DSPs) for the recording.
2. The same ISRC goes through each benchmark provider's API (Musicfetch today), using only access we
   already have (parity code in `apps/web/lib/music-resolver/parity`). Record how many
   services each returns.
3. Check that each service they report really carries the recording. The verified union
   of services is that song's bar.
   Example: we find 40, one provider 50, another 100; once verified, the bar is 100.
4. For every verified service we missed, find out why and fix our resolver so it finds
   the link from our own sources. Iterate until
   our verified count meets the bar, and add each miss to the corpus (RSI).
5. Store the per-ISRC counts (ours, each benchmark, verified union) with each run.

Benchmarking, not reverse engineering (Tim, 2026-12-17: "I don't want to be reverse
engineering it. I want to be benchmarking it."). Their results are counts and targets
only. Never copy their returned links or data into our smart links or catalog, and do not
try to replicate how they work. Our resolver earns each link from our own sources (Apple
Music and MusicBrainz first, Spotify as fallback, never scraping Spotify). Benchmark
resolvers are a short list, each added only where we have proper API access and its terms
allow benchmarking use; more can be added on those terms.

The benchmark never blocks release. It blocks outreach to that artist until our count
meets the bar. If either API needs a new paid plan or key, the run stops and reports it
to Tim. Later, a sample of about ten ISRCs with human-verified counts for the three
resolvers can become a stat on the site; no public comparison is published without
Tim's yes.

### Confidence ratchet for target artists

Every target artist's first run should be a cache hit on a link we already checked.
Coverage relaxes only as confidence is earned:

- **First 10 artists:** every released song, benchmarked.
- **Next 100:** top releases plus a random sample; full discography for any artist with a miss.
- **Next 1,000:** a smaller sample; widen again whenever the miss rate rises.

A cohort relaxes only if the previous cohort's bad-call rate stayed under the certify floor.

### Outreach

Once an artist clears certify and benchmark, they get one drafted personal message in
Ovie's inbox that leads with their pre-built, working link for a recent release. A shared
label is mentioned only where it is verified for that artist. Cold messages carry no digs
at competitors, and any factual claim about a competitor is verified before it is used.
The copy goes past the YC agent. Nothing is sent without Tim's explicit yes on each one.

### Metrics

Each gate threshold is `<metric>_min` or `<metric>_max`. The runner checks every one.

- **reliability**: share of calls ending in a documented outcome that is not a service
  failure (feature disabled, budget exhausted, upstream failure).
- **accuracy**: share of calls with the expected outcome: the right link, a list of
  candidates for an ambiguous name, a rejection for bad input.
- **cross_provider**: share of Spotify inputs whose link includes Apple Music, and of
  Apple Music inputs whose link includes Spotify.
- **wrong_recording_rate**: share of calls that link the wrong recording or write a
  link for an input that must be rejected. Blocks release.
- **bad_call_rate**: wrong recordings plus duplicates (a second link for a recording
  that already has one). Blocks certify.
- **p95_existing_ms**: 95th percentile time of calls that return an existing link,
  which is the path a pre-built target customer hits.

Rate-limited calls are inconclusive, not failures. A run with too many inconclusive
calls exits 2 and decides nothing.

### Ratchet

`release-gate.mjs --ratchet` runs only on a pass. For each threshold it moves the floor
to the measured value less the gate's margin when that is stricter, and records the run
in the gate's `history`. It never loosens a floor. Loosening is a founder decision
recorded in `truth.jsonl`, not something a run can do.

## Who does what

- **Capy captains and Codex tasks** implement: fixes, corpus growth, CI wiring, link
  pre-builds. Implementation always goes through them.
- **Claude** scopes slices, writes gates and corpora, reviews, and reports.
- **Summer or Ray** sends Tim the certified set from his catalog, on his yes.
- **Tim** decides only taste, spend and outbound: what goes in the locked roadmap,
  anything that costs beyond existing plans, and every public listing, outreach message
  and post. Agents prepare everything up to the click and ask with screenshots.

Nothing in this loop texts, emails, posts, publishes a new listing or claims a package
name without Tim's yes. Releasing to a surface we already publish to automatically
(npm `@jovie/cli` on main, the MCP Registry entry) is not new outbound.

## Run it

```bash
pnpm --filter @jovie/cli build
NODE_USE_ENV_PROXY=1 pnpm --filter @jovie/cli release:gate -- --out /tmp/gate.json
pnpm --filter @jovie/cli release:gate -- --gate cli-smart-link-certify@1 --corpus <catalog.json>
```

The runner calls production through the published contract and respects the public
limits (per-IP hourly limit, three new links per month without an account). Corpus
positives use recordings that already have links, so a run writes no new links.

## Current slice: no-account CLI smart link

`jovie link <Spotify, Apple Music, Deezer URL or ISRC>` returns one claimable Jovie smart
link. Public on npm (`@jovie/cli`) and the MCP Registry since 2026-09-27, and published
automatically on every main push.

First live run, 2026-12-17, release gate `cli-smart-link-release@1`: **fail**.
Reliability 100%, cross-provider 100%, no wrong recordings, p95 on existing links 2.7s.
Accuracy 80% against a 90% floor, from two cases:

- a Deezer track already listed on a link created a second link for the same song;
- a plain name such as "never gonna give you up rick astley" returns "not found",
  because name search only works in the "Artist - Title" form.

Both are filed for Capy.

First founder-catalog check, 2026-12-17: Tim's profile lists 21 releases (about 50 tracks
with EPs and remix packages). 20 of 21 release pages list Spotify, Apple Music and Deezer;
"Don't Let Go" has Apple Music only; none list Tidal, Amazon Music, YouTube Music or
Beatport. Running `jovie link` on the latest release's Spotify URL made a new unclaimed
link with Spotify only, instead of returning the claimed page `jov.ie/tim/never-say-a-word`.
The catalog does not pass certify yet; the fixes are filed for Capy.

Next slices in the locked roadmap: pre-release countdown,
non-music media (podcasts, TV, YouTube), artist profile, then an account with many
links.
