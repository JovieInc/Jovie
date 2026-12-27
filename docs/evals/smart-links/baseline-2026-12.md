# Smart link resolution eval: baseline, December 2026

JOV-16519. Changes to smart link resolution must meet [`scripts/smart-link-eval/fixtures/score-floor.json`](../../../scripts/smart-link-eval/fixtures/score-floor.json).

**This baseline is measured on real catalog data.** On 2026-12-12 the
[Smart Link Eval Record](../../../.github/workflows/smart-link-eval-record.yml)
workflow rebuilt the corpus and recorded the engine's provider answers on a
GitHub runner, which can reach the free provider APIs that agent sessions
cannot. The earlier floor (34.7% identity) was scored on recalled and
placeholder data and no longer applies; this reset is a change of corpus, not
of the engine.

On 2026-12-23 the same workflow re-recorded those answers without a
MusicBrainz throttle
([run 51464343270](https://github.com/JovieInc/Jovie/actions/runs/51464343270)).
That refresh is a change of recording, not of the engine. The engine still
meets the 2026-12-12 floor on the previous recordings. The new recording has
no stored MusicBrainz 503 or 429, and `run.mjs --offline` now fails if one is
committed.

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
| Correct identity (ISRC, artist, title) | 47.5% | 48.9% | 42.9% |
| Wrong-artist results (target 0) | 0 | 0 | 0 |
| Negatives rejected | 100% | 100% | 100% |

| Provider | Precision | Recall | TP / FP / FN |
|---|---|---|---|
| YouTube | 100.0% | 40.0% | 10 / 0 / 15 |
| Tidal | 100.0% | 35.9% | 14 / 0 / 25 |
| Deezer | 100.0% | 49.2% | 30 / 0 / 31 |

Correct identity by input: Deezer 16/16, Apple 4/16, Spotify 3/11, Tidal 4/10, YouTube 2/8.

The living floor is `score-floor.json`, not the December snapshot above.
After the Spotify URL recording (run 51507030297) was replayed with the
YouTube and Tidal URL recording (run 51539163446), identity is 0.7377,
holdout identity is 0.5, precision is 1, and wrong artist is 0. A Deezer
outage keeps 12 of 19 covered cases. A MusicBrainz outage keeps 30 of 34
(0.8824): `td-02`, `td-03` and `td-07` now resolve normally and still fail
when MusicBrainz is down, and `td-20` still fails in that outage. Spotify,
Apple Music, YouTube and Tidal outages keep every covered case. Those rates
stay in the scorecard. They are not a failing floor: a new case that resolves
normally and fails in an outage lowers the rate and is still an improvement.
The failing check is the committed survivor list in `score-floor.json`: every
case that resolved under a provider outage on this recording must still
resolve.

## Failed cases and likely causes

33 cases fail; each, with the responses that reproduce it, is in
[`regressions.json`](../../../scripts/smart-link-eval/fixtures/regressions.json).

| Cases | What happens | Likely cause |
|---|---|---|
| 12 Apple links (`am-01`…`am-08`, `am-10`, `am-12`…`am-14`) | Resolve to the Apple link only, with no ISRC or other providers | The ISRC is read from the iTunes lookup row, which has none, so nothing fans out. |
| `sp-01`, `sp-15` | `upstream_failure` | Multi-ISRC recordings. A Spotify URL otherwise keeps the indexed recording when the Web API is down, and leaves the ISRC off the row. |
| `yt-17`, `yt-19`, `yt-20` | Resolve, but miss Tidal or the title | Thin non-YouTube sources, or a title the catalog spells differently. |
| `td-20` | Resolves, but misses Deezer | Deezer's ISRC hit for AUZS21100040 is unreadable, and the MusicBrainz url-rel is a different track, so it is not emitted. |

## How to use it

```bash
node scripts/smart-link-eval/run.mjs --offline           # score, gate, rewrite the fixture and the scorecard
node scripts/smart-link-eval/run.mjs --scorecard         # rewrite docs/evals/smart-links/scorecard.md
node scripts/smart-link-eval/run.mjs --offline --check   # CI: also fail on a stale fixture or scorecard
node scripts/smart-link-eval/run.mjs --live --record     # free APIs, cached in .cache/, refresh recordings.json
node scripts/smart-link-eval/run.mjs --offline --update-baseline  # raise the floor
```

`--offline` exits 1 when a score falls below `scripts/smart-link-eval/fixtures/score-floor.json`,
`wrongArtist` rises, or a previously surviving outage case is lost. Outage
ratios and latency are reported, not gated. `--live` keeps to each
provider's free rate limit (MusicBrainz 1/s, Deezer 150 ms, iTunes 3.1 s),
caches every response and never gates. CI runs `run.test.mjs` in the
script-contract lane (`SCRIPT_CONTRACT_NODE_TESTS`), about 2 seconds.

## Next

Next-fix candidates, in the order that moves a gated metric:

1. `td-20` (Gotye, ISRC AUZS21100040, dev split). A MusicBrainz outage loses
   it. `td-02`, `td-03` and `td-07` also resolve normally and fail in that
   outage, so the reported rate is 0.8824 instead of 1. That rate is not a
   failing floor. MusicBrainz returned
   200 for that ISRC and for recording `5b6ad1ba-9e08-4570-bcef-e3343519070a`;
   this is not a 404. Every scored link is a MusicBrainz url-rel, and Deezer's
   own ISRC lookup returned an unreadable track, so nothing remains when
   MusicBrainz is down. A non-MusicBrainz cover for this ISRC puts the outage
   metric back to 1. The previous recording never covered `td-20`, which is
   why the rate was 1 before this refresh.
2. Apple URL identity: 0/12 Apple URL inputs get an ISRC. The 4/16 in the
   Apple bucket (`am-17`…`am-20`) are bare ISRC inputs, not Apple URLs. An
   Apple URL resolves through the iTunes lookup row, which carries no ISRC
   (the minimizer keeps `isrc` when the live row has one; none of the 44
   recorded song lookups do), so the engine never fans out. The next fix is
   a free MusicBrainz URL lookup of that Apple link, not an Apple developer
   token.
3. Spotify identity for `sp-01` and `sp-15`. A Spotify URL now keeps the
   indexed recording when the Web API is down. These two still fail because
   the recording has more than one ISRC. Do not scrape Spotify.

A kept change must also hold the holdout and raise the floor. Re-run the
Smart Link Eval Record workflow when provider catalogs drift, and commit the
new fixtures with the floor they produce.
