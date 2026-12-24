/**
 * Smart link eval corpus builder and holdout split (JOV-16519). Provider calls
 * are replaced with stub fetchers, so nothing here touches the network.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  classifyUrl,
  creditName,
  isPlaceholder,
  mergeAliases,
  needsRebuild,
  pickMatch,
  rebuildCase,
  retryDelayMs,
  sameRecordingAlternates,
  withYoutubeAlternates,
  youtubeRelationUrls,
} from './build-corpus.mjs';
import { HOLDOUT_SHARE, isHoldout, selectSplit } from './split.mjs';

const DATE = '2026-12-06';
const recalled = {
  isrc: 'ZZEVL2600001',
  artist: 'Daft Punk',
  title: 'One More Time',
};
const deezerRow = {
  isrc: 'GBDUW0000059',
  artist: 'Daft Punk',
  title: 'One More Time',
  url: 'https://www.deezer.com/track/3135556',
  readable: true,
};

function stubs(overrides = {}) {
  return {
    deezer: async () => deezerRow,
    musicBrainz: async () => ({
      id: 'mb-1',
      links: { youtube: 'https://www.youtube.com/watch?v=FGBhQbmPwH8' },
    }),
    apple: async () => 'https://music.apple.com/us/album/1?i=2',
    linkIsRecording: async () => false,
    ...overrides,
  };
}

function positive(bucket, input) {
  return {
    id: `${bucket}-01`,
    bucket,
    input,
    expected: { identity: { ...recalled, source: 'recalled' }, providers: {} },
  };
}

describe('placeholder detection', () => {
  it('flags the synthetic ids and leaves real ones alone', () => {
    assert.equal(isPlaceholder('ZZEVL2600001'), true);
    assert.equal(isPlaceholder('https://www.deezer.com/track/999000123'), true);
    assert.equal(isPlaceholder('GBDUW0000059'), false);
    assert.equal(isPlaceholder(undefined), false);
  });

  it('rebuilds positives without a live source and never negatives', () => {
    assert.equal(
      needsRebuild(positive('deezer', 'https://www.deezer.com/track/1')),
      true
    );
    assert.equal(
      needsRebuild({ negative: true, input: 'ZZEVL2600001' }),
      false
    );
    const live = positive('deezer', 'https://www.deezer.com/track/1');
    live.expected.identity = {
      isrc: 'GBDUW0000059',
      artist: 'Daft Punk',
      title: 'One More Time',
      source: `live: deezer (${DATE})`,
    };
    assert.equal(needsRebuild(live), false);
  });
});

describe('helpers', () => {
  it('classifies provider links by host', () => {
    assert.equal(classifyUrl('https://open.spotify.com/track/x'), 'spotify');
    assert.equal(classifyUrl('https://youtu.be/x'), 'youtube');
    assert.equal(classifyUrl('https://tidal.com/browse/track/1'), 'tidal');
    assert.equal(
      classifyUrl('https://music.apple.com/us/album/1'),
      'apple_music'
    );
    assert.equal(classifyUrl('https://example.com/x'), null);
    assert.equal(classifyUrl('not a url'), null);
  });

  it('picks only a row whose own artist and title match', () => {
    const rows = [
      { a: 'Someone Else', t: 'One More Time' },
      { a: 'Daft Punk', t: 'One More Time' },
    ];
    const hit = pickMatch(recalled, rows, row => ({
      artist: row.a,
      title: row.t,
    }));
    assert.equal(hit, rows[1]);
    assert.equal(
      pickMatch(recalled, [rows[0]], row => ({ artist: row.a, title: row.t })),
      null
    );
  });

  it('joins MusicBrainz artist credits with their join phrases', () => {
    const recording = {
      'artist-credit': [{ name: 'A', joinphrase: ' & ' }, { name: 'B' }],
    };
    assert.equal(creditName(recording), 'A & B');
    assert.equal(creditName(undefined), '');
  });
});

describe('youtube alternates', () => {
  it('records other non-ended YouTube url-rels on the same recording', () => {
    const relations = [
      {
        ended: false,
        url: { resource: 'https://music.youtube.com/watch?v=4D7u5KF7SP8' },
      },
      {
        ended: false,
        url: { resource: 'https://www.youtube.com/watch?v=5NV6Rdv1a3I' },
      },
      {
        ended: true,
        url: { resource: 'https://www.youtube.com/watch?v=endedvideo1' },
      },
      { ended: false, url: { resource: 'https://www.deezer.com/track/1' } },
    ];
    const urls = youtubeRelationUrls(relations);
    const expectation = withYoutubeAlternates(
      {
        status: 'present',
        url: urls[0],
        source: 'live: musicbrainz url-rel (2026-12-23)',
      },
      urls,
      '2026-12-23'
    );
    assert.deepEqual(expectation.alternates, [
      'https://www.youtube.com/watch?v=5NV6Rdv1a3I',
    ]);
    assert.match(expectation.alternatesSource, /same recording/);
  });
});

describe('rebuildCase', () => {
  it('records extra YouTube url-rels on the same recording as alternates', async () => {
    const { case: rebuilt } = await rebuildCase(
      positive('isrc', 'ZZEVL2600001'),
      DATE,
      stubs({
        musicBrainz: async () => ({
          id: 'mb-1',
          links: { youtube: 'https://music.youtube.com/watch?v=4D7u5KF7SP8' },
          youtubeUrls: [
            'https://music.youtube.com/watch?v=4D7u5KF7SP8',
            'https://www.youtube.com/watch?v=5NV6Rdv1a3I',
          ],
        }),
      })
    );
    assert.deepEqual(rebuilt.expected.providers.youtube.alternates, [
      'https://www.youtube.com/watch?v=5NV6Rdv1a3I',
    ]);
  });

  it('takes identity from Deezer and links from MusicBrainz', async () => {
    const { case: rebuilt } = await rebuildCase(
      positive('youtube', 'https://www.youtube.com/watch?v=placeholder'),
      DATE,
      stubs()
    );
    assert.equal(rebuilt.input, 'https://www.youtube.com/watch?v=FGBhQbmPwH8');
    assert.equal(rebuilt.expected.identity.isrc, 'GBDUW0000059');
    assert.equal(
      rebuilt.expected.identity.confirmedBy,
      'musicbrainz recording mb-1'
    );
    assert.equal(rebuilt.expected.providers.deezer.status, 'present');
    assert.equal(rebuilt.expected.providers.tidal.status, 'unverified');
    assert.equal(rebuilt.expected.providers.apple_music.status, 'unverified');
  });

  it('uses the real ISRC as input for an ISRC case', async () => {
    const { case: rebuilt } = await rebuildCase(
      positive('isrc', 'ZZEVL2600001'),
      DATE,
      stubs()
    );
    assert.equal(rebuilt.input, 'GBDUW0000059');
  });

  it('marks Deezer absent when the track is not readable', async () => {
    const { case: rebuilt } = await rebuildCase(
      positive('deezer', 'https://www.deezer.com/track/999000001'),
      DATE,
      stubs({ deezer: async () => ({ ...deezerRow, readable: false }) })
    );
    assert.equal(rebuilt.expected.providers.deezer.status, 'absent');
  });

  it('excludes a case no provider can confirm', async () => {
    const none = await rebuildCase(
      positive('deezer', 'x'),
      DATE,
      stubs({ deezer: async () => null })
    );
    assert.match(none.excluded, /no Deezer or MusicBrainz record/);
    const noLink = await rebuildCase(
      positive('tidal', 'https://tidal.com/browse/track/999000001'),
      DATE,
      stubs()
    );
    assert.match(noLink.excluded, /no real tidal link/);
  });

  it('keeps a recalled real link only when MusicBrainz ties it to the recording', async () => {
    const link = 'https://tidal.com/browse/track/12345';
    const kept = await rebuildCase(
      positive('tidal', link),
      DATE,
      stubs({
        linkIsRecording: async (url, id) => url === link && id === 'mb-1',
      })
    );
    assert.equal(kept.case.input, link);
    assert.match(kept.case.inputSource, /url lookup confirms recall/);
  });
});

describe('provider resilience', () => {
  it('waits as long as the provider asks, else backs off, within caps', () => {
    assert.equal(retryDelayMs(1, null), 2000);
    assert.equal(retryDelayMs(5, null), 30_000);
    assert.equal(retryDelayMs(1, '10'), 10_000);
    assert.equal(retryDelayMs(1, '600'), 60_000);
    assert.equal(retryDelayMs(3, 'not a number'), 8000);
  });

  it('falls back to a MusicBrainz identity when Deezer search misses', async () => {
    const { case: rebuilt } = await rebuildCase(
      positive('isrc', 'ZZEVL2600001'),
      DATE,
      stubs({
        deezer: async () => null,
        musicBrainzIdentity: async () => ({
          ...deezerRow,
          url: null,
          readable: false,
          source: 'musicbrainz search + deezer isrc',
        }),
      })
    );
    assert.equal(rebuilt.input, 'GBDUW0000059');
    assert.match(rebuilt.expected.identity.source, /musicbrainz search/);
    assert.equal(rebuilt.expected.providers.deezer.status, 'unverified');
  });

  it('keeps the case when MusicBrainz misses, losing only its links', async () => {
    const { case: rebuilt } = await rebuildCase(
      positive('deezer', 'https://www.deezer.com/track/999000001'),
      DATE,
      stubs({
        musicBrainz: async () => {
          throw new Error('musicbrainz timeout');
        },
      })
    );
    assert.equal(rebuilt.input, deezerRow.url);
    assert.equal(rebuilt.expected.identity.confirmedBy, undefined);
    assert.equal(rebuilt.expected.providers.youtube.status, 'unverified');
  });

  it('fails loudly when MusicBrainz keeps refusing instead of recording a 503', async () => {
    await assert.rejects(
      () =>
        rebuildCase(
          positive('deezer', 'https://www.deezer.com/track/999000001'),
          DATE,
          stubs({
            musicBrainz: async () => {
              throw new Error(
                'https://musicbrainz.org/ws/2/recording/1: provider kept refusing (429/503)'
              );
            },
          })
        ),
      /kept refusing \(429\/503\)/
    );
  });
});

describe('holdout split', () => {
  it('is stable and holds out about a fifth', () => {
    const ids = Array.from({ length: 1000 }, (_, i) => `case-${i}`);
    assert.deepEqual(ids.map(isHoldout), ids.map(isHoldout));
    const share = ids.filter(isHoldout).length / ids.length;
    assert.ok(Math.abs(share - HOLDOUT_SHARE) < 0.05, `holdout share ${share}`);
  });

  it('partitions cases into dev and holdout', () => {
    const cases = Array.from({ length: 50 }, (_, i) => ({ id: `c${i}` }));
    const dev = selectSplit(cases, 'dev');
    const holdout = selectSplit(cases, 'holdout');
    assert.equal(dev.length + holdout.length, cases.length);
    assert.deepEqual(selectSplit(cases, 'all'), cases);
    assert.throws(() => selectSplit(cases, 'test'));
  });
});

describe('mergeAliases', () => {
  it('keeps the recalled spelling when the live record spells the artist another way', () => {
    assert.deepEqual(
      mergeAliases({ artist: 'Kino', artistAliases: ['Кино'] }, 'Кино'),
      ['Kino']
    );
  });

  it('adds nothing when the live record uses the recalled name', () => {
    assert.deepEqual(mergeAliases({ artist: 'Daft Punk' }, 'daft punk'), []);
  });

  it('carries the alias into the rebuilt case', async () => {
    const result = await rebuildCase(
      positive('deezer', 'https://www.deezer.com/track/1'),
      DATE,
      stubs({ deezer: async () => ({ ...deezerRow, artist: 'Daft-Punk' }) })
    );
    assert.deepEqual(result.case.expected.identity.artistAliases, [
      'Daft Punk',
    ]);
  });
});

describe('sameRecordingAlternates', () => {
  const isrc = 'GBDUW0000059';
  const primary = 'https://www.deezer.com/track/3135556';

  it('accepts another release of the same recording', () => {
    assert.deepEqual(
      sameRecordingAlternates(primary, isrc, [
        { isrc, readable: true, url: 'https://www.deezer.com/track/9' },
      ]),
      ['https://www.deezer.com/track/9']
    );
  });

  it('rejects another ISRC, an unplayable track, the primary itself and a missing answer', () => {
    assert.deepEqual(
      sameRecordingAlternates(primary, isrc, [
        {
          isrc: 'USXXX0000001',
          readable: true,
          url: 'https://www.deezer.com/track/8',
        },
        { isrc, readable: false, url: 'https://www.deezer.com/track/7' },
        { isrc, readable: true, url: primary },
        null,
      ]),
      []
    );
  });

  it('records the alternate on the rebuilt case', async () => {
    const result = await rebuildCase(
      positive('deezer', 'https://www.deezer.com/track/1'),
      DATE,
      stubs({
        deezerByIsrc: async () => ({
          isrc: 'GBDUW0000059',
          readable: true,
          url: 'https://www.deezer.com/track/9',
        }),
      })
    );
    assert.deepEqual(result.case.expected.providers.deezer.alternates, [
      'https://www.deezer.com/track/9',
    ]);
  });
});
