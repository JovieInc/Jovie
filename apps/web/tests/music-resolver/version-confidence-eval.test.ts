import { afterEach, describe, expect, it, vi } from 'vitest';

import { resolveInHouse } from '@/lib/music-resolver/in-house';
import { createDefaultInHouseSources } from '@/lib/music-resolver/in-house-sources';
import { scoreCatalogMatch } from '@/lib/music-resolver/match-confidence';
import { classifyCatalogVersion } from '@/lib/music-resolver/version-classifier';
import {
  makeTrials,
  type SearchRow,
  type Trial,
  withRows,
} from './version-confidence-corpus';

vi.mock('server-only', () => ({}));

function expectedCalibrationError(
  rows: readonly { readonly confidence: number; readonly correct: boolean }[]
): number {
  const bins = Array.from({ length: 10 }, () => ({
    n: 0,
    predicted: 0,
    correct: 0,
  }));
  for (const row of rows) {
    const bin = bins[Math.min(9, Math.floor(row.confidence * 10))];
    if (!bin) throw new Error(`Invalid confidence: ${row.confidence}`);
    bin.n++;
    bin.predicted += row.confidence;
    bin.correct += Number(row.correct);
  }
  return (
    bins.reduce(
      (error, bin) => error + Math.abs(bin.predicted - bin.correct),
      0
    ) / rows.length
  );
}

describe('version-aware offline resolver evaluation', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('reports top-1 precision, hard-negative FPR, coverage and 10-bin ECE', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => {
      throw new Error('Live fetch forbidden in resolver evaluation');
    });
    vi.stubGlobal('fetch', fetch);
    const trials = makeTrials();
    const rows = await Promise.all(
      trials.map(async trial => {
        const { kind, title, artist } = trial;
        const result = await resolveInHouse(
          kind === 'track'
            ? { kind: 'track', title, artist }
            : { kind: 'album', title, artist },
          withRows(trial)
        );
        const resolved = result.status === 'resolved';
        const links = result.links.map(link => link.url);
        const correct =
          resolved &&
          links.length > 0 &&
          links.every(link => trial.expected.includes(link));
        return {
          ...trial,
          confidence: result.confidence,
          links,
          resolved,
          correct,
        };
      })
    );
    const resolved = rows.filter(row => row.resolved);
    const positives = rows.filter(row => row.expected.length > 0);
    const negatives = rows.filter(row => row.expected.length === 0);
    const excluded = ['remix', 'live', 'cover', 'deluxe'];
    const versionNegatives = negatives.filter(row =>
      excluded.some(label => row.name.includes(`${label}-`))
    );
    const fraction = (a: number, b: number) => a / b;
    const providerF1 = ['apple', 'deezer'].map(provider => {
      const owns = (url: string) =>
        new URL(url).hostname === `${provider}.example.test`;
      const predicted = rows.flatMap(row => row.links.filter(owns)).length;
      const expected = rows.flatMap(row => row.expected.filter(owns)).length;
      const correct = rows.flatMap(row =>
        row.links.filter(url => owns(url) && row.expected.includes(url))
      ).length;
      return (2 * correct) / (predicted + expected);
    });
    const metrics = {
      cases: rows.length,
      negatives: negatives.length,
      versionNegatives: versionNegatives.length,
      resolved: resolved.length,
      top1Precision: fraction(
        resolved.filter(row => row.correct).length,
        resolved.length
      ),
      hardNegativeFpr: fraction(
        negatives.filter(row => row.resolved).length,
        negatives.length
      ),
      versionFpr: fraction(
        versionNegatives.filter(row => row.resolved).length,
        versionNegatives.length
      ),
      coverage: fraction(
        positives.filter(row => row.correct).length,
        positives.length
      ),
      crossDspMacroF1: fraction(
        providerF1.reduce((sum, f1) => sum + f1, 0),
        providerF1.length
      ),
      ece: expectedCalibrationError(resolved),
    };
    console.info('resolver version-confidence:', JSON.stringify(metrics));
    expect(fetch).not.toHaveBeenCalled();
    expect(metrics.cases).toBeGreaterThanOrEqual(250);
    expect(negatives.length).toBeGreaterThanOrEqual(250);
    expect(metrics.top1Precision).toBeGreaterThanOrEqual(0.995);
    expect(metrics.hardNegativeFpr).toBeLessThanOrEqual(0.002);
    expect(metrics.versionFpr).toBeLessThanOrEqual(0.002);
    expect(metrics.coverage).toBeGreaterThanOrEqual(0.98);
    expect(metrics.crossDspMacroF1).toBeGreaterThanOrEqual(0.98);
    expect(metrics.ece).toBeLessThanOrEqual(0.02);
  });

  it('keeps literal titles intact and preserves qualified edition facets', () => {
    const artist = 'Example Artist';
    expect(
      classifyCatalogVersion({ title: 'Live and Let Live', artist }).title
    ).toBe('Live and Let Live');
    expect(
      classifyCatalogVersion({
        title: 'My Song (Live) (2024 Remaster) [feat. Voice]',
        artist,
      })
    ).toMatchObject({
      title: 'My Song',
      facets: new Set(['live', 'remaster']),
      guests: ['voice'],
    });
    expect(
      classifyCatalogVersion({ title: 'Album (Japanese Edition)', artist })
        .editionRegion
    ).toBe('japan');
    expect(
      classifyCatalogVersion({ title: 'Album (Expanded Edition)', artist })
        .facets
    ).toEqual(new Set(['deluxe']));
  });

  it('holds out missing identifiers, same-ID named takes and Latin folding', async () => {
    const title = 'Témoin de nuit';
    const artist = 'MØRK';
    const apple = {
      title,
      artist,
      provider: 'apple_music',
      url: 'https://apple.example.test/held-out',
      isrc: null,
      upc: null,
      provenance: 'exact_name',
      confidence: 0.72,
      durationMs: 243_000,
    };
    const deezer = {
      ...apple,
      provider: 'deezer',
      url: 'https://deezer.example.test/held-out',
    };
    const query = { kind: 'track', title, artist } as const;
    const check = (
      rows: readonly SearchRow[],
      overrides: Partial<Trial> = {}
    ) =>
      resolveInHouse(
        {
          ...query,
          title: overrides.title ?? title,
          artist: overrides.artist ?? artist,
        },
        withRows({
          ...query,
          name: 'holdout',
          rows,
          expected: [],
          ...overrides,
        })
      );
    const agreed = await check([apple, { ...deezer, durationMs: 242_000 }]);
    expect(agreed).toMatchObject({ status: 'resolved', isrc: null });
    expect(agreed.links).toHaveLength(2);
    expect(agreed.confidence).toBeGreaterThan(0.99);
    expect(
      (await check([apple, { ...deezer, durationMs: 236_000 }])).status
    ).toBe('ambiguous');
    expect(
      (await check([apple], { title: 'Temoin de nuit', artist: 'MORK' })).status
    ).toBe('ambiguous');

    const isrc = 'YAA000000123';
    const takeA = { ...apple, isrc, versionLabel: 'Live at the Docks' };
    const takeB = { ...deezer, isrc, versionLabel: 'Live at Town Hall' };
    expect(
      (await check([takeA, takeB], { title: `${title} (Live)` })).status
    ).toBe('ambiguous');
    const chosen = await check([takeA, takeB], {
      title: `${title} (Live at Town Hall)`,
    });
    expect(chosen.links.map(link => link.url)).toEqual([takeB.url]);
    const unaccented = await check(
      [
        { ...apple, isrc },
        { ...deezer, isrc },
      ],
      {
        title: 'Temoin de nuit',
        artist: 'MORK',
      }
    );
    expect(unaccented).toMatchObject({ status: 'resolved', isrc });
  });

  it('rejects structured Deezer version and Apple advisory metadata before publishing links', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async input => {
      const host = new URL(String(input)).hostname;
      if (host === 'itunes.apple.com')
        return Response.json({
          results: [
            {
              trackName: 'Second Bell',
              artistName: 'Signal Club',
              trackViewUrl: 'https://music.apple.com/us/song/second-bell/123',
              trackTimeMillis: 245_000,
              trackExplicitness: 'explicit',
            },
          ],
        });
      if (host === 'api.deezer.com')
        return Response.json({
          data: [
            {
              title: 'Second Bell',
              artist: { name: 'Signal Club' },
              link: 'https://www.deezer.com/track/123',
              title_version: '(Live at Union Hall)',
              duration: 245,
            },
          ],
        });
      throw new Error(`Unexpected fetch host ${host}`);
    });
    vi.stubGlobal('fetch', fetch);
    const sources = createDefaultInHouseSources();
    const query = {
      kind: 'track',
      title: 'Second Bell (Clean)',
      artist: 'Signal Club',
    } as const;
    const disputed = await resolveInHouse(query, sources);
    expect(disputed).toMatchObject({ status: 'ambiguous', links: [] });
    const live = await resolveInHouse(
      { ...query, title: 'Second Bell (Live)' },
      sources
    );
    expect(live.links.map(link => link.provider)).toEqual(['deezer']);
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it('does not publish a deluxe release returned by a standard album UPC lookup', async () => {
    const query = {
      kind: 'album',
      title: 'Harbour Lights',
      artist: 'Signal Club',
    } as const;
    const standard = {
      ...query,
      provider: 'apple_music',
      url: 'https://apple.example.test/harbour-lights',
      upc: '012345678901',
      confidence: 0.72,
      provenance: 'exact_name',
    };
    const deluxe = {
      ...standard,
      provider: 'deezer',
      title: 'Harbour Lights (Deluxe Edition)',
      url: 'https://deezer.example.test/harbour-lights-deluxe',
    };
    const trial = {
      ...query,
      name: 'release-metadata-conflict',
      rows: [standard],
      expected: [standard.url],
    };
    const result = await resolveInHouse(query, {
      ...withRows(trial),
      albumsByUpc: async () => [deluxe],
    });
    expect(result.links.map(link => link.url)).toEqual(trial.expected);
  });

  it('never lets identifiers or consensus override incompatible evidence', () => {
    const wanted = {
      title: 'Paper Satellites',
      artist: 'Northbound',
      isrc: 'USA000000001',
      durationMs: 196_000,
    };
    for (const [overrides, reason] of [
      [{ title: `${wanted.title} (Seaside Remix)` }, 'version_conflict'],
      [{ artist: 'The Other Artist' }, 'artist_conflict'],
      [{ durationMs: 278_000 }, 'duration_conflict'],
      [{ isrc: 'USZZZ0000001' }, 'identifier_conflict'],
    ] as const) {
      expect(
        scoreCatalogMatch('track', wanted, { ...wanted, ...overrides }, 3)
      ).toMatchObject({
        confidence: 0,
        rejectReason: reason,
      });
    }
    expect(
      scoreCatalogMatch('track', wanted, {
        ...wanted,
        title: `${wanted.title} (Live at Union Hall)`,
      }).confidence
    ).toBe(0);
    const agree = scoreCatalogMatch(
      'track',
      wanted,
      { ...wanted, durationMs: 196_500 },
      2
    );
    expect(agree.reasons).toEqual(
      expect.arrayContaining([
        'isrc_exact',
        'cross_dsp_consensus',
        'duration_agreement',
      ])
    );
    const withoutConsensus = scoreCatalogMatch('track', wanted, {
      ...wanted,
      durationMs: 196_500,
    });
    expect(agree.confidence).toBeGreaterThan(withoutConsensus.confidence);
    expect(
      scoreCatalogMatch(
        'album',
        { ...wanted, upc: '012345678901' },
        { ...wanted, upc: '12345678901' },
        2
      ).reasons
    ).toContain('upc_exact');
    expect(
      scoreCatalogMatch(
        'track',
        { ...wanted, artist: '青い海' },
        { ...wanted, artist: 'Aoi Umi', artistAliases: ['青い海'] },
        2
      ).reasons
    ).toContain('artist_folded_or_alias');
    expect(
      scoreCatalogMatch(
        'track',
        { ...wanted, artist: 'PAPA' },
        { ...wanted, artist: 'РАРА' }
      ).rejectReason
    ).toBe('artist_conflict');
  });
});
