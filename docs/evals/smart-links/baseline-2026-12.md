# Smart link resolution eval: baseline, December 2026

JOV-16519. Changes to smart link resolution must meet [`scripts/smart-link-eval/fixtures/score-floor.json`](../../../scripts/smart-link-eval/fixtures/score-floor.json).

**This baseline is measured on real catalog data.** On 2026-12-12 the
[Smart Link Eval Record](../../../.github/workflows/smart-link-eval-record.yml)
workflow rebuilt the corpus and recorded the engine's provider answers on a
GitHub runner, which can reach the free provider APIs that agent sessions
cannot. The earlier floor (34.7% identity) was scored on recalled and
placeholder data and no longer applies; this reset is a change of corpus, not
of the engine.

## What ran

`run.mjs --offline` (66 cases; normal, then each provider down; about 2 s)
drives the real engine, `parseLinkQuery` then `resolveSmartLinkCreation`, with
its default sources. Provider data enters at `fetch` and comes from
[`recordings.json`](../../../scripts/smart-link-eval/fixtures/recordings.json):
live responses minimized to ids, URLs and identity fields. Spotify stays
unscored (Web API only, no credentials) and Apple Music unverified (needs a
developer token).

## The corpus

[`tracks.json`](../../../scripts/smart-link-eval/fixtures/tracks.json) keeps
the 100 recalled cases, 20 per input provider. `build-corpus.mjs` rebuilt each
positive from Deezer search (MusicBrainz recording search when Deezer misses)
and MusicBrainz url-rels. 61 positives are real and scored; 34 are listed under
`excluded` with the reason, and are not scored:

| Reason | Cases |
|---|---|
| No Deezer or MusicBrainz record for the recalled artist and title (mostly non-Latin catalogs) | 14 |
| No real YouTube link for the recording | 9 |
| No real Tidal link | 6 |
| No real Spotify link | 4 |
| No real Apple Music link | 1 |

The 5 negatives stay synthetic by design. Two builder rules keep scoring fair:
the recalled spelling of an artist stays an alias when the live record spells
it another way (Kino and Кино), and a Deezer track on another release with the
same ISRC counts as the same recording (`alternates`).

`split.mjs` holds out a fixed fifth of cases by hashed id (`--split=holdout`,
15 cases). The improvement loop tunes on `--split=dev` (51 cases) and is judged
on the holdout.

## Scores

| Metric | All (66) | Dev (51) | Holdout (15) |
|---|---|---|---|
| Correct identity (ISRC, artist, title) | 45.9% | 46.8% | 42.9% |
| Wrong-artist results (target 0) | 0 | 0 | 0 |
| Negatives rejected | 100% | 100% | 100% |

| Provider | Precision | Recall | TP / FP / FN |
|---|---|---|---|
| YouTube | 100.0% | 12.0% | 3 / 0 / 22 |
| Tidal | 100.0% | 15.4% | 6 / 0 / 33 |
| Deezer | 100.0% | 49.2% | 30 / 0 / 31 |

Correct identity by input: Deezer 16/16, Apple 4/16, Spotify 3/11, Tidal 3/10, YouTube 2/8.

With Deezer down, only 2 of the 6 cases another provider covers still resolve
(`dz-01`, `dz-03`, `dz-12` and `dz-14` are lost). Every other outage keeps all
its covered cases.

## Failed cases and likely causes

32 cases fail; each, with the responses that reproduce it, is in
[`regressions.json`](../../../scripts/smart-link-eval/fixtures/regressions.json).

| Cases | What happens | Likely cause |
|---|---|---|
| 12 Apple links (`am-01`…`am-14`) | Resolve to the Apple link only, with no ISRC or other providers | The ISRC is read from the iTunes lookup row, which has none, so nothing fans out. |
| 8 Spotify links | `upstream_failure` | With Spotify unavailable, `verifyCatalogUrl` throws; a MusicBrainz URL lookup would keep them working. |
| 9 bare ISRCs | Resolve, but miss YouTube or Tidal links | No YouTube or Tidal source in the engine beyond MusicBrainz url-rels. |
| 3 Deezer links (`dz-02`, `dz-04`, `dz-05`) | Resolve, but miss links | Same: thin non-Deezer sources. |
| Deezer outage (4 cases) | Lost when Deezer is down | No second identity source for Deezer input. |

## How to use it

```bash
node scripts/smart-link-eval/run.mjs --offline           # score, gate, rewrite the fixture
node scripts/smart-link-eval/run.mjs --offline --check   # CI: also fail on a stale fixture
node scripts/smart-link-eval/run.mjs --live --record     # free APIs, cached in .cache/, refresh recordings.json
node scripts/smart-link-eval/run.mjs --offline --update-baseline  # raise the floor
```

`--offline` exits 1 when a score falls below `scripts/smart-link-eval/fixtures/score-floor.json` or
`wrongArtist` rises; latency is reported, not gated. `--live` keeps to each
provider's free rate limit (MusicBrainz 1/s, Deezer 150 ms, iTunes 3.1 s),
caches every response and never gates. CI runs `run.test.mjs` in the
script-contract lane (`SCRIPT_CONTRACT_NODE_TESTS`), about 2 seconds.

## Next

1. The smart link improvement loop works these causes on the dev split; a kept
   change must also hold the holdout and raise the floor.
2. Re-run the Smart Link Eval Record workflow when provider catalogs drift, and
   commit the new fixtures with the floor they produce.
