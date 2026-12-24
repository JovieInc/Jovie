/**
 * Smart link eval contract (JOV-16519): the scoring rules, the baseline gate,
 * the public-repo storage rule for recordings, and one full offline run that
 * must meet scripts/smart-link-eval/fixtures/score-floor.json with a current regression
 * fixture.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { needsRebuild } from './build-corpus.mjs';
import { buildContractResponses, idFromUrl } from './contract.mjs';
import {
  incompleteAliasRecordings,
  musicBrainzRefusals,
  omittedAliasLookups,
} from './provider-retry.mjs';
import { minimizeResponse, providerForHost, replayKey } from './replay.mjs';
import { ENGINE_SOURCES, recordingRegressions, runHarness } from './run.mjs';
import {
  compareToBaseline,
  judgeCase,
  outageKeptRegressions,
  projectScoredUrl,
  sameArtist,
  sameTitle,
} from './score.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const corpus = JSON.parse(
  fs.readFileSync(path.join(HERE, 'fixtures/tracks.json'), 'utf8')
);
const recordings = JSON.parse(
  fs.readFileSync(path.join(HERE, 'fixtures/recordings.json'), 'utf8')
).responses;

describe('corpus', () => {
  it('accounts for 100 recalled cases, 20 per input provider, five deliberate negatives', () => {
    const excluded = corpus.excluded ?? [];
    assert.equal(corpus.cases.length + excluded.length, 100);
    const buckets = {};
    for (const testCase of [...corpus.cases, ...excluded]) {
      buckets[testCase.bucket] = (buckets[testCase.bucket] ?? 0) + 1;
    }
    assert.deepEqual(buckets, {
      spotify: 20,
      apple_music: 20,
      youtube: 20,
      tidal: 20,
      deezer: 20,
    });
    for (const entry of excluded) {
      assert.ok(entry.reason, `${entry.id} names why it is not scored`);
    }
    assert.deepEqual(
      corpus.cases
        .filter(testCase => testCase.negative)
        .map(testCase => testCase.negative)
        .sort(),
      [
        'fake_isrc',
        'non_music_video',
        'playlist_url',
        'podcast_url',
        'removed_track',
      ]
    );
    // Enough real cases to tune on and to hold out a hidden fifth.
    assert.ok(corpus.cases.length >= 60, `${corpus.cases.length} cases`);
  });

  it('scores only real catalog records, never placeholders', () => {
    for (const testCase of corpus.cases) {
      if (testCase.negative) continue;
      assert.equal(needsRebuild(testCase), false, testCase.id);
    }
  });

  it('names a source for every expectation', () => {
    for (const testCase of corpus.cases) {
      assert.ok(testCase.inputSource, testCase.id);
      if (!testCase.expected.identity) continue;
      assert.ok(testCase.expected.identity.source, testCase.id);
      for (const [provider, expectation] of Object.entries(
        testCase.expected.providers
      )) {
        assert.ok(expectation.source, `${testCase.id} ${provider}`);
        assert.ok(
          ['present', 'absent', 'unverified'].includes(expectation.status)
        );
      }
    }
  });

  it('lists the engine files it drives, so CI reruns it when they change', () => {
    for (const file of ENGINE_SOURCES) {
      assert.ok(fs.existsSync(path.join(ROOT, file)), file);
    }
  });
});

describe('matching', () => {
  it('keeps a remix apart from the original but ignores featured credits', () => {
    assert.equal(sameTitle('Old Town Road', 'Old Town Road - Remix'), false);
    assert.equal(
      sameTitle('Uptown Funk (feat. Bruno Mars)', 'Uptown Funk'),
      true
    );
    assert.equal(sameTitle('Lemon', 'lemon'), true);
  });

  it('accepts artist aliases and a lead credit, never another artist', () => {
    const identity = { artist: 'Kenshi Yonezu', artistAliases: ['米津玄師'] };
    assert.equal(sameArtist(identity, '米津玄師'), true);
    assert.equal(sameArtist(identity, 'Kenshi Yonezu & Hatsune Miku'), true);
    assert.equal(sameArtist(identity, 'Kenshi'), false);
    assert.equal(sameArtist(identity, 'Ado'), false);
  });

  it('counts a resolved result for another artist as wrong-artist', () => {
    const testCase = {
      expected: {
        identity: {
          isrc: 'GBAHS1600463',
          artist: 'Ed Sheeran',
          title: 'Shape of You',
        },
        providers: {},
      },
    };
    const verdict = judgeCase(testCase, {
      parsed: { kind: 'track' },
      status: 'resolved',
      isrc: 'GBAHS1600463',
      artist: 'Somebody Else',
      title: 'Shape of You',
      providers: [],
    });
    assert.equal(verdict.wrongArtist, true);
    assert.equal(verdict.identity, false);
  });

  it('scores the projected YouTube link, so a watch URL without v is a miss', () => {
    const videoId = 'dQw4w9WgXcQ';
    const testCase = {
      expected: {
        identity: {
          isrc: 'USABC1234567',
          artist: 'Artist',
          title: 'Track',
        },
        providers: {
          youtube: {
            status: 'present',
            url: `https://music.youtube.com/watch?v=${videoId}`,
          },
        },
      },
    };
    const observation = {
      parsed: { kind: 'track' },
      status: 'resolved',
      isrc: 'USABC1234567',
      artist: 'Artist',
      title: 'Track',
    };
    const broken = judgeCase(testCase, {
      ...observation,
      providers: [
        { key: 'youtube_music', url: 'https://music.youtube.com/watch' },
      ],
    });
    assert.equal(broken.failures.includes('youtube:missing'), true);
    const kept = judgeCase(testCase, {
      ...observation,
      providers: [
        {
          key: 'youtube',
          url: `https://www.youtube.com/watch?v=${videoId}&access_token=secret`,
        },
      ],
    });
    assert.equal(kept.failures.includes('youtube:missing'), false);
    assert.equal(kept.failures.includes('youtube:wrong_link'), false);
    assert.equal(
      projectScoredUrl(`https://youtu.be/${videoId}?si=secret`),
      `https://youtu.be/${videoId}`
    );
    assert.equal(projectScoredUrl('https://music.youtube.com/watch'), null);
    assert.equal(
      projectScoredUrl('https://www.youtube.com/watch?v=short'),
      null
    );
  });
});

describe('baseline gate', () => {
  const baseline = {
    inputRecognized: 0.9,
    identityAccuracy: 0.5,
    negativesRejected: 1,
    wrongArtist: 0,
    providers: { deezer: { precision: 0.9, recall: 0.4 } },
    outage: { musicbrainz: 0.8 },
  };
  const metrics = {
    ...baseline,
    providers: { deezer: { precision: 0.9, recall: 0.4 } },
    outage: { musicbrainz: 0.8 },
  };

  it('passes at the baseline', () => {
    assert.deepEqual(compareToBaseline(metrics, baseline), []);
  });

  it('fails when any score drops or a wrong artist appears', () => {
    assert.equal(
      compareToBaseline({ ...metrics, identityAccuracy: 0.49 }, baseline)
        .length,
      1
    );
    assert.equal(
      compareToBaseline({ ...metrics, wrongArtist: 1 }, baseline).length,
      1
    );
    assert.equal(
      compareToBaseline(
        { ...metrics, providers: { deezer: { precision: null, recall: 0.4 } } },
        baseline
      ).length,
      1
    );
    assert.deepEqual(
      compareToBaseline({ ...metrics, outage: { musicbrainz: 0.5 } }, baseline),
      []
    );
  });

  it('fails when a previously surviving outage case is lost, not when the ratio drops', () => {
    const floor = {
      metrics: baseline,
      outageKept: { musicbrainz: ['td-01', 'td-02'] },
    };
    const kept = {
      musicbrainz: { keptIds: ['td-01', 'td-02'], rate: 0.5 },
    };
    assert.deepEqual(outageKeptRegressions(kept, floor), []);
    assert.match(
      outageKeptRegressions(
        { musicbrainz: { keptIds: ['td-01'], rate: 1 } },
        floor
      )[0],
      /lost previously surviving td-02/
    );
    assert.match(
      outageKeptRegressions(
        { musicbrainz: { keptIds: ['td-01'] } },
        { metrics: baseline }
      )[0],
      /missing committed survivor list/
    );
  });
});

describe('replay storage', () => {
  it('keeps IDs, URLs and identity fields, never the full payload', () => {
    const body = /** @type {Record<string, unknown>} */ (
      minimizeResponse('https://api.deezer.com/track/3135556', {
        id: 3135556,
        type: 'track',
        readable: true,
        title: 'Harder, Better, Faster, Stronger',
        isrc: 'GBDUW0000059',
        link: 'https://www.deezer.com/track/3135556',
        preview: 'https://cdns-preview.example/abc.mp3',
        md5_image: 'abc',
        rank: 900000,
        contributors: [{ id: 27, name: 'Daft Punk', picture: 'x' }],
        artist: { id: 27, name: 'Daft Punk', picture: 'x' },
      })
    );
    assert.deepEqual(Object.keys(body).sort(), [
      'artist',
      'id',
      'isrc',
      'link',
      'readable',
      'title',
      'type',
    ]);
    assert.deepEqual(body.artist, { id: 27, name: 'Daft Punk' });
    assert.equal(minimizeResponse('https://example.com/x', { a: 1 }), null);
    const deezer = /** @type {{ duration?: number }} */ (
      minimizeResponse('https://api.deezer.com/track/1', {
        id: 1,
        duration: 213,
        preview: 'https://cdns-preview.example/secret.mp3',
      })
    );
    assert.equal(deezer.duration, 213);
    const apple = /** @type {{ results: Array<Record<string, unknown>> }} */ (
      minimizeResponse('https://itunes.apple.com/lookup?id=1&entity=song', {
        results: [
          {
            trackName: 'Song',
            trackTimeMillis: 213000,
            previewUrl: 'https://audio.example/secret.m4a',
          },
        ],
      })
    );
    assert.deepEqual(apple.results[0], {
      trackName: 'Song',
      trackTimeMillis: 213000,
    });
    const recording = /** @type {Record<string, unknown>} */ (
      minimizeResponse(
        'https://musicbrainz.org/ws/2/recording/8f3471b5-7e6a-48da-86a9-c1c07a0f47ae?inc=artist-credits+isrcs',
        {
          id: '8f3471b5-7e6a-48da-86a9-c1c07a0f47ae',
          title: 'Never Gonna Give You Up',
          length: 213000,
          isrcs: ['GBARL9300135'],
          'artist-credit': [
            {
              name: 'Rick Astley',
              artist: {
                id: 'db92a151-1ac2-438b-bc43-b82e149ddd50',
                name: 'Rick Astley',
                country: 'GB',
              },
            },
          ],
          tags: [{ name: 'pop' }],
        }
      )
    );
    assert.deepEqual(recording.isrcs, ['GBARL9300135']);
    assert.equal(recording.length, 213000);
    assert.equal(recording.tags, undefined);
    assert.deepEqual(
      minimizeResponse(
        'https://musicbrainz.org/ws/2/artist/09d4a85c-4916-4b4e-bc96-c4cfcf371046?inc=aliases',
        {
          id: '09d4a85c-4916-4b4e-bc96-c4cfcf371046',
          name: '米津玄師',
          country: 'JP',
          aliases: [
            {
              name: 'Kenshi Yonezu',
              type: 'Artist name',
              primary: true,
              'sort-name': 'Yonezu, Kenshi',
            },
            { name: 'ハチ', type: 'Search hint' },
            { name: '米津 玄師', type: 'Artist name', ended: true },
            { name: '   ', type: 'Artist name' },
          ],
        }
      ),
      {
        id: '09d4a85c-4916-4b4e-bc96-c4cfcf371046',
        name: '米津玄師',
        aliases: [
          { name: 'Kenshi Yonezu', type: 'Artist name' },
          { name: 'ハチ', type: 'Search hint' },
          { name: '米津 玄師', type: 'Artist name', ended: true },
        ],
      }
    );
    assert.deepEqual(
      minimizeResponse(
        'https://musicbrainz.org/ws/2/url?resource=https%3A%2F%2Fmusic.apple.com%2Fus%2Fsong%2F1&inc=recording-rels',
        {
          created: '2020-01-01',
          urls: [
            {
              resource: 'https://music.apple.com/us/song/1',
              annotation: 'do not store',
              relations: [
                {
                  ended: false,
                  recording: {
                    id: '8f3471b5-7e6a-48da-86a9-c1c07a0f47ae',
                    title: 'Never Gonna Give You Up',
                  },
                },
                {
                  ended: true,
                  recording: { id: '8ac57f9f-0188-450a-b177-db336e5c2870' },
                },
              ],
            },
          ],
        }
      ),
      {
        urls: [
          {
            resource: 'https://music.apple.com/us/song/1',
            relations: [
              {
                ended: false,
                recording: { id: '8f3471b5-7e6a-48da-86a9-c1c07a0f47ae' },
              },
              {
                ended: true,
                recording: { id: '8ac57f9f-0188-450a-b177-db336e5c2870' },
              },
            ],
          },
        ],
      }
    );
  });

  it('keys requests independently of parameter order', () => {
    assert.equal(
      replayKey('https://itunes.apple.com/lookup?id=1&entity=song&country=us'),
      replayKey('https://itunes.apple.com/lookup?country=us&id=1&entity=song')
    );
    assert.equal(providerForHost('musicbrainz.org'), 'musicbrainz');
    assert.equal(providerForHost('example.com'), null);
  });

  it('derives contract answers from the corpus alone', () => {
    const responses = buildContractResponses(corpus.cases, corpus.territory);
    for (const [key, entry] of Object.entries(responses)) {
      assert.equal(entry.origin, 'contract', key);
      assert.match(
        key,
        /^GET https:\/\/(api\.deezer\.com|musicbrainz\.org|itunes\.apple\.com)\//
      );
    }
    assert.equal(
      idFromUrl('youtube', 'https://youtu.be/dQw4w9WgXcQ'),
      'dQw4w9WgXcQ'
    );
  });
});

describe('MusicBrainz refusal gate', () => {
  it('treats a recorded 503 as a failed recording, never an answer', () => {
    const clean = {
      'GET https://musicbrainz.org/ws/2/recording/1': { status: 200, body: {} },
      'GET https://api.deezer.com/track/1': { status: 503, body: {} },
    };
    assert.deepEqual(musicBrainzRefusals(clean), []);
    assert.deepEqual(recordingRegressions(clean), []);
    const refused = {
      ...clean,
      'GET https://musicbrainz.org/ws/2/isrc/USABC1234567': {
        status: 503,
        body: { recordings: [] },
      },
    };
    assert.equal(musicBrainzRefusals(refused).length, 1);
    assert.match(recordingRegressions(refused)[0], /1 MusicBrainz 503/);
  });
});

describe('artist-alias recording contract', () => {
  const aliasKey =
    'GET https://musicbrainz.org/ws/2/artist/09d4a85c-4916-4b4e-bc96-c4cfcf371046?fmt=json&inc=aliases';

  it('rejects a stored alias response that dropped alias name or type', () => {
    const stripped = {
      [aliasKey]: {
        status: 200,
        body: { id: '09d4a85c-4916-4b4e-bc96-c4cfcf371046', name: '米津玄師' },
      },
    };
    const typeless = {
      [aliasKey]: {
        status: 200,
        body: {
          id: '09d4a85c-4916-4b4e-bc96-c4cfcf371046',
          aliases: [{ name: 'Kenshi Yonezu' }],
        },
      },
    };
    assert.deepEqual(incompleteAliasRecordings(stripped), [aliasKey]);
    assert.deepEqual(incompleteAliasRecordings(typeless), [aliasKey]);
    assert.match(recordingRegressions(stripped)[0], /alias name and type/);
    assert.deepEqual(incompleteAliasRecordings(recordings), []);
  });

  it('fails when the engine requests the alias URL and the recording omits it', () => {
    const yt15 = corpus.cases.filter(item => item.id === 'yt-15');
    const withoutAlias = { ...recordings };
    delete withoutAlias[aliasKey];
    const run = runHarness({
      mode: 'offline',
      scenarios: ['base'],
      cases: yt15,
      recordedResponses: {
        ...buildContractResponses(yt15, corpus.territory),
        ...withoutAlias,
      },
    });
    const requests = run.results.flatMap(row => row.requests ?? []);
    assert.deepEqual(omittedAliasLookups(requests, withoutAlias), [aliasKey]);
    const complete = {
      ...withoutAlias,
      [aliasKey]: {
        status: 200,
        body: {
          id: '09d4a85c-4916-4b4e-bc96-c4cfcf371046',
          name: '米津玄師',
          aliases: [{ name: 'Kenshi Yonezu', type: 'Artist name' }],
        },
      },
    };
    assert.deepEqual(omittedAliasLookups(requests, complete), []);
  });
});

describe('offline run', () => {
  it('meets the committed baseline with a current fixture', () => {
    const child = spawnSync(
      process.execPath,
      [path.join(HERE, 'run.mjs'), '--offline', '--check', '--json'],
      { cwd: ROOT, encoding: 'utf8', timeout: 120_000 }
    );
    assert.equal(child.status, 0, `${child.stdout}\n${child.stderr}`);
    const result = JSON.parse(child.stdout.trim().split('\n').at(-1));
    assert.deepEqual(result.regressions, []);
    assert.equal(result.metrics.cases, corpus.cases.length);
  });
});
