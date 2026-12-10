# Offline DSP replay (Phase 2A)

Deterministic, zero-network replay of the resolve path over a reviewed cassette
corpus, plus the four-pillar scorecard that the autoresearch loops optimise
against. Nothing here touches production code paths: the harness installs a
`fetch` shim, a virtual clock and a virtual MusicBrainz limiter for the
duration of a run and restores everything afterwards.

## Run it

```sh
pnpm --filter @jovie/web run eval:corpus:check   # schema, keys, provenance, ~1s
pnpm --filter @jovie/web run eval:replay:fast    # scorecard, ~10s, zero network
```

Outputs land in `apps/web/.eval/replay/` (gitignored):

- `manifest.json` — harness version, corpus hash, seed, latency model and the
  `deterministic_hash` of the run.
- `scorecard.json` — every metric with its target, direction and normalized
  score, the pillar scores, the composite and the guardrail results.
- `scorecard.md` — the same, readable.

Useful flags: `--stratum S5`, `--limit 3`, `--seed <s>`, `--baseline <path>`
(per-stratum A1 guardrail and the paired comparison), `--gate` (exit non-zero
on a tripped guardrail), `--json`, `--no-latency`, `--volume <n>`.

## Add a case

```
__fixtures__/corpus/<stratum>/<case-id>/case.json
__fixtures__/corpus/<stratum>/<case-id>/cassettes/<provider>__<hash>.json
__fixtures__/corpus/_shared/cassettes/<provider>__<hash>.json
```

- A cassette's file name is `cassetteFileName(key)`; `eval:corpus:check`
  rejects a name that does not match its key, a key that does not match its own
  request, a body over 256 KB, and any recorded 429/5xx (outages are simulated).
- `_shared` holds responses several cases legitimately share, such as the
  Spotify token. A case directory wins on a key collision.
- `case.json` labels the expected outcome: `status`, `entity`,
  `must_not_match` (what a wrong answer would look like), `links_acceptable`
  (the ground-truth link set), `ambiguous`, and for outages a declared
  `acceptable` outcome list.

A replay miss **fails the run**; it never falls back to the network. That is the
completeness check for a case: if its cassettes are missing, the run says so.

## What the scorecard refuses to fake

- `D3` (cache hit ratio), `D4` (coalescing) and `C1` (CLI cold start) read 0 or
  `n/a` until a workload or a built CLI provides them; they are reported as
  `measured: false` and excluded from the pillar mean.
- `C4` (sequential depth) needs a call graph, not a timeline, so it is `n/a`
  with a per-case diagnostic instead of a guessed number.
- `B3` is a real contract check: every output is validated against the
  published read schema before it is scored.

## Current baseline (seed corpus, 12 cases)

`composite 0.797`, guardrail `B5` tripped: two of four outage cases end in a
200 that quietly drops a provider (Apple 429, Deezer 503). An all-provider
outage now answers `upstream_error` instead of `no_match`. The remaining
silent cases need the per-provider status on the wire, which is the Phase 2B
backlog, recorded rather than hidden.
