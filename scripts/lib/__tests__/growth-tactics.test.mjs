import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  coverage,
  INDEX_PATH,
  loadSources,
  loadTactics,
  rankTactics,
  renderIndex,
  searchTactics,
  validateRegistry,
  validateTactic,
  watchUrl,
} from '../growth-tactics.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const tactics = loadTactics(repoRoot);
const sources = loadSources(repoRoot);
const good = overrides => ({
  ...tactics.entries.find(t => t.id === 'presale-before-paywall'),
  ...overrides,
});
const withEntries = entries => ({ ...tactics, entries });

describe('growth tactic registry', () => {
  it('validates the committed registry and coverage ledger', () => {
    expect(validateRegistry(tactics, sources)).toEqual([]);
  });

  it('keeps the generated index current', () => {
    expect(readFileSync(join(repoRoot, INDEX_PATH), 'utf8')).toBe(
      renderIndex(tactics, sources)
    );
  });

  it('catalogues every Growth Hacker TV video', () => {
    const counts = coverage(sources);
    expect(counts.total).toBe(201);
    expect(
      counts.extracted +
        counts.pending +
        counts['no-transcript'] +
        counts['no-tactics']
    ).toBe(201);
  });

  it('rejects missing fields, unknown enums and bad timestamps', () => {
    expect(validateTactic(good({ mechanism: '' }))).toContain(
      'tactic presale-before-paywall: mechanism is required'
    );
    expect(validateTactic(good({ channel: 'tiktok-magic' })).join()).toMatch(
      /unknown channel/u
    );
    expect(
      validateTactic(
        good({ sources: [{ videoId: 's7A5pGyOG-A', timestamp: 'early' }] })
      ).join()
    ).toMatch(/timestamp/u);
    expect(
      validateTactic(good({ jovieFit: { score: 9, note: 'x' } })).join()
    ).toMatch(/score/u);
  });

  it('rejects duplicates and sources outside the ledger', () => {
    const dupe = good({ id: 'presale-copy' });
    expect(
      validateRegistry(withEntries([...tactics.entries, dupe]), sources).join()
    ).toMatch(/duplicate name/u);
    const stray = good({
      id: 'stray',
      name: 'Stray',
      fastShipRank: null,
      sources: [{ videoId: 'AAAAAAAAAAA', timestamp: '1:00' }],
    });
    expect(
      validateRegistry(withEntries([...tactics.entries, stray]), sources).join()
    ).toMatch(/not in the coverage ledger/u);
  });

  it('rejects duplicate videos in the coverage ledger', () => {
    const [channel] = sources.sources;
    const [video] = channel.videos;
    const duplicate = { ...channel, videos: [...channel.videos, video] };

    expect(
      validateRegistry(tactics, { ...sources, sources: [duplicate] })
    ).toContain(`video ${video.videoId}: listed twice`);
  });

  it('rejects a taken fast-ship rank', () => {
    const clash = good({ id: 'clash', name: 'Clash', fastShipRank: 2 });
    expect(
      validateRegistry(withEntries([...tactics.entries, clash]), sources).join()
    ).toMatch(/fastShipRank 2 is taken/u);
  });

  it('ranks fast-ship flags first and searches across fields', () => {
    expect(rankTactics(tactics.entries)[0].id).toBe('presale-before-paywall');
    expect(searchTactics(tactics.entries, 'checkout').map(t => t.id)).toContain(
      'two-click-paid-signup'
    );
    expect(
      searchTactics(tactics.entries, 'checkout', { stage: 'retention' })
    ).toEqual([]);
  });

  it('builds timestamped watch links', () => {
    expect(watchUrl('s7A5pGyOG-A', '3:53-4:43')).toBe(
      'https://www.youtube.com/watch?v=s7A5pGyOG-A&t=233s'
    );
  });
});
