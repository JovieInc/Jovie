import assert from 'node:assert/strict';
import test from 'node:test';
import { collectCanonSources } from './canon-merged-sources.mjs';

const date = '2026-12-06';
const mergedAt = `${date}T23:00:00Z`;
const pull = number => ({
  number,
  html_url: `https://github.com/JovieInc/Jovie/pull/${number}`,
  pull_request: { merged_at: mergedAt },
});

const page = (total_count, items) => ({
  total_count,
  incomplete_results: false,
  items,
});

test('collects paginated canon changes including paths renamed out of canon', async () => {
  const result = await collectCanonSources(date, async endpoint => {
    if (endpoint.startsWith('search/')) {
      assert.match(
        decodeURIComponent(endpoint),
        /is:merged base:main merged:2026-12-06/
      );
      return [page(2, [pull(2)]), page(2, [pull(1)])];
    }
    if (endpoint.includes('/pulls/1/')) return [[{ filename: 'README.md' }]];
    return [
      [{ filename: 'docs/design.md', previous_filename: 'canon/DESIGN.md' }],
      [{ filename: 'canon/PRODUCT.md' }, { filename: 'canon/DESIGN.md' }],
    ];
  });

  assert.deepEqual(result, {
    date,
    repository: 'JovieInc/Jovie',
    sources: [
      {
        url: pull(2).html_url,
        mergedAt,
        paths: ['canon/DESIGN.md', 'canon/PRODUCT.md'],
      },
    ],
  });
});

test('returns an empty source list on a day without merges', async () => {
  assert.deepEqual(
    (await collectCanonSources(date, async () => [page(0, [])])).sources,
    []
  );
});

test('fails instead of reporting partial search results', async () => {
  await assert.rejects(
    () => collectCanonSources(date, async () => [page(2, [pull(1)])]),
    /Incomplete/
  );
});

test('rejects an invalid date before reading GitHub', async () => {
  await assert.rejects(
    () => collectCanonSources('2026-02-30', assert.fail),
    /valid UTC date/
  );
});

test('accepts merged pull requests with no changed files', async () => {
  const result = await collectCanonSources(date, async endpoint =>
    endpoint.startsWith('search/') ? [page(1, [pull(1)])] : [[]]
  );
  assert.deepEqual(result.sources, []);
});
