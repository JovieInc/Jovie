# Smart link resolution eval: baseline, December 2026

JOV-16519. Changes to smart link resolution must meet [`scripts/smart-link-eval/fixtures/baseline.json`](../../../scripts/smart-link-eval/fixtures/baseline.json).

**This baseline comes from an offline contract replay, not a live run.** When
the eval was built (2026-12-05), the build network's proxy returned 403 for
every provider host (`musicbrainz.org`, `api.deezer.com`, `itunes.apple.com`,
YouTube, Tidal, Spotify), so no provider data could be fetched or checked.

## What ran

`run.mjs --offline` (100 cases; normal, then each provider down; 1.4 s) drives
the real engine, `parseLinkQuery` then `resolveSmartLinkCreation`, with its
default sources. Only the Redis limiter, circuit breaker, logging and Sentry
are stubbed, and provider data enters at `fetch`. Answers come from
`scripts/smart-link-eval/fixtures/recordings.json` (minimized live responses; empty until a live run),
then the contract replay (`contract.mjs`), which derives provider answers from
the corpus. It tests parsing, fan-out, identity and outage logic, not real
catalog coverage. `createSmartLink` is not driven: no production
`SmartLinkResolver` adapter exists yet.

### Skipped providers

Spotify is unscored: the engine reaches it only through its Web API, the eval
has no credentials, and its client reports unavailable as in an outage. Apple
Music is unscored: verifying it needs a developer token, so every Apple
expectation is `unverified`. The replay answers Apple id lookups from the
corpus and returns no rows for ISRC lookups, an undocumented iTunes endpoint.

### The corpus is not verified yet

`scripts/smart-link-eval/fixtures/tracks.json` has 100 cases, 20 per input provider (Spotify, Apple Music,
YouTube and YouTube Music, Tidal, Deezer). 21 inputs are bare ISRCs. The mix
is 30 major-label hits, 21 indie or self-released tracks, 18 non-Latin titles
or artists, 14 remixes and editions that share an ISRC, 12 region-limited
releases and 5 negatives (fake ISRC, Spotify podcast episode, Apple playlist,
removed Deezer track, non-music YouTube video).

Every expectation names its source. Artists, titles and some ids are from
recall; the rest are placeholders (`zzEval…`, `999…`, `ZZEVL26…`) for the
replay only. A live run must replace them before these numbers describe real
catalogs.

## Scores

| Metric | Baseline |
|---|---|
| Input recognized | 100.0% (95/95) |
| Correct identity (ISRC, artist, title) | 15.8% (15/95) |
| Negatives rejected | 100.0% (5/5) |
| Wrong-artist results (target 0) | 0 |
| Latency p50 / p95 | 0.27 ms / 0.96 ms (replay only; not gated) |

| Provider | Precision | Recall | TP / FP / FN |
|---|---|---|---|
| YouTube | 100.0% | 16.2% | 6 / 0 / 31 |
| Tidal | 100.0% | 21.1% | 4 / 0 / 15 |
| Deezer | 94.3% | 38.8% | 33 / 2 / 52 |
| Spotify | skipped | skipped | |
| Apple Music | skipped | skipped | |

Correct identity by input: Deezer 15/19, every other input 0/19.

### Outages

Counts cases with a correct link from another provider, and how many keep it.

| Provider down | Still resolved |
|---|---|
| Spotify | 34/34 (the engine never reaches Spotify here) |
| Apple Music | 34/34 |
| Deezer | 10/10 |
| MusicBrainz | 33/34 (lost `yt-20`) |
| YouTube | 33/33 (the engine has no YouTube source) |
| Tidal | 34/34 (the engine has no Tidal source) |

MusicBrainz and Deezer failures are swallowed per source, so an ISRC still
resolves from the rest. `yt-20` lost its only correct link, a MusicBrainz
url-rel.

## Failed cases and likely causes

80 cases fail. Each one, with the provider responses that reproduce it, is in
[`scripts/smart-link-eval/fixtures/regressions.json`](../../../scripts/smart-link-eval/fixtures/regressions.json).

| Cases | What happens | Likely cause |
|---|---|---|
| `yt-01`…`yt-15`, `td-01`…`td-15` (30) | YouTube, YouTube Music and Tidal links parse, then fail with `upstream_failure` | `verifyCatalogUrl` (`verified-catalog.ts`) only knows Spotify, Apple and Deezer and throws `Catalog URL source unavailable` for any other provider. A provider-neutral fallback would cover them: a MusicBrainz URL lookup (`/ws/2/url?resource=…&inc=recording-rels`), then the recording's ISRCs, then the existing ISRC fan-out. |
| `sp-01`…`sp-15` (15) | Spotify links fail with `upstream_failure` | With Spotify unavailable, `verifyCatalogUrl` throws. The same MusicBrainz URL fallback would keep Spotify links working through a Spotify outage. |
| `sp-17`…`20`, `am-17`…`20`, `yt-17`…`20`, `td-17`…`20`, `dz-17`…`20` (20) | Bare ISRCs resolve to the right links, but the title is the ISRC itself and the artist is empty | In `in-house-sources.ts` `trackByIsrc`, Deezer and Spotify rows take their title and artist from the Apple row (`apple?.trackName ?? isrc`, `apple?.artistName ?? ''`), and `lookupDeezerByIsrc` drops Deezer's own title and artist. Without an Apple row the identity is lost. Carry each provider's own names, or take them from the MusicBrainz recording the ISRC lookup already fetches. |
| `am-01`…`am-15` (15) | Apple links resolve to the Apple link only, with no ISRC and no other providers | `verifyCatalogUrl` reads the ISRC from the iTunes lookup row, which (as replayed here, unverified) has no ISRC field. It returns `isrc: null`, and `resolveTrack` never fans out. Needs an ISRC source for Apple input: a MusicBrainz URL lookup, or a guarded name search that requires a second provider to confirm the ISRC. |
| `sp-20`, `yt-20` (2) | A region-limited ISRC returns a Deezer link that is not playable in the US | `lookupDeezerByIsrc` ignores Deezer's `readable: false`, while the URL path rejects it. Check `readable` on the ISRC path too. Deezer reports `readable` for the caller's country, so the server's region decides it. |

No wrong-artist result appeared, but only live recordings can produce one (an
ISRC reused by another artist, a provider returning another recording).

## How to use it

```bash
node scripts/smart-link-eval/run.mjs --offline           # score, gate, rewrite the fixture
node scripts/smart-link-eval/run.mjs --offline --check   # CI: also fail on a stale fixture
node scripts/smart-link-eval/run.mjs --live --record     # free APIs, cached in .cache/, refresh recordings.json
node scripts/smart-link-eval/run.mjs --offline --update-baseline  # raise the floor
```

`--offline` exits 1 when a score falls below `scripts/smart-link-eval/fixtures/baseline.json` or
`wrongArtist` rises; latency is reported, not gated. `--live` keeps to each
provider's free rate limit (MusicBrainz 1/s, Deezer 150 ms, iTunes 3.1 s),
caches every response and never gates. CI runs `run.test.mjs` in the
script-contract lane (`SCRIPT_CONTRACT_NODE_TESTS`), about 2 seconds.

## Next

1. On a network that allows `musicbrainz.org` and `api.deezer.com`, run
   `--live --record`, replace recall and placeholder expectations, commit
   `scripts/smart-link-eval/fixtures/recordings.json`, then `--offline --update-baseline`.
2. Fix the causes above in the engine, then raise the baseline. Apple stays
   unverified without a developer token, Spotify unscored without credentials.
