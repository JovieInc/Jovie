import { join, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { checkCorpus, loadCorpus, splitCorpus } from './corpus';

const corpusRoot = join(resolve(import.meta.dirname), '__fixtures__', 'corpus');

describe('seed corpus', () => {
  it('loads and validates every case', async () => {
    const corpus = await loadCorpus(corpusRoot);
    const check = checkCorpus(corpus);
    expect(check.problems).toEqual([]);
    expect(check.ok).toBe(true);
    expect(check.stats.cases).toBe(corpus.cases.length);
    expect(check.stats.cassettes).toBeGreaterThan(0);
    expect(Object.keys(check.stats.strata).sort()).toEqual([
      'S1',
      'S3',
      'S5',
      'S7',
      'S8',
    ]);
  });

  it('merges shared cassettes and keeps per-case ownership', async () => {
    const corpus = await loadCorpus(corpusRoot);
    const isrcCase = corpus.cases.find(entry => entry.doc.id === 'S1-0001');
    expect(isrcCase).toBeDefined();
    expect(isrcCase!.cassettes.length).toBeGreaterThan(
      isrcCase!.ownCassetteCount
    );
    const invalidCase = corpus.cases.find(entry => entry.doc.id === 'S7-0002');
    expect(invalidCase?.ownCassetteCount).toBe(0);
  });

  it('splits by release, never by case', async () => {
    const corpus = await loadCorpus(corpusRoot);
    const split = splitCorpus(corpus.cases, { seed: 'phase2a-seed-v1' });
    const trainReleases = new Set(split.train.map(entry => entry.doc.release));
    const holdoutReleases = new Set(
      split.holdout.map(entry => entry.doc.release)
    );
    for (const release of trainReleases) {
      expect(holdoutReleases.has(release)).toBe(false);
    }
    expect(split.train.length + split.holdout.length).toBe(corpus.cases.length);
    // Deterministic: the same seed yields the same split.
    const again = splitCorpus(corpus.cases, { seed: 'phase2a-seed-v1' });
    expect(again.holdout.map(entry => entry.doc.id)).toEqual(
      split.holdout.map(entry => entry.doc.id)
    );
  });

  it('reports a missing manifest instead of an empty corpus', async () => {
    await expect(
      loadCorpus(join(corpusRoot, 'does-not-exist'))
    ).rejects.toThrow(/Corpus manifest not found/);
  });
});
