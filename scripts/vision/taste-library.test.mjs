import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { readTasteLabels } from '../invariants/art-direction/taste-labels.mjs';
import {
  cosine,
  EMBED_BACKEND,
  imageVector,
  imageVectors,
  nearestCalls,
  readEmbedIndex,
  textVector,
} from './taste-library.mjs';

const sharp = createRequire(
  new URL('../../apps/web/package.json', import.meta.url)
)('sharp');

const solid = async (rgb, file) => {
  await sharp({
    create: { width: 32, height: 32, channels: 3, background: rgb },
  })
    .png()
    .toFile(file);
  return file;
};

test('text vectors are deterministic, unit length, and closer for related words', () => {
  const a = textVector('homepage hero dark monolith');
  assert.deepEqual(a, textVector('homepage hero dark monolith'));
  assert.ok(Math.abs(cosine(a, a) - 1) < 1e-3);
  assert.ok(
    cosine(a, textVector('homepage hero abstract dark')) >
      cosine(a, textVector('logo bar streaming icons'))
  );
});

test('image vectors separate a dark frame from a magenta one', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'taste-img-'));
  const dark = await imageVector(
    await solid({ r: 10, g: 10, b: 12 }, join(dir, 'a.png'))
  );
  const dark2 = await imageVector(
    await solid({ r: 14, g: 12, b: 14 }, join(dir, 'b.png'))
  );
  const magenta = await imageVector(
    await solid({ r: 220, g: 20, b: 160 }, join(dir, 'c.png'))
  );
  assert.ok(cosine(dark, dark2) > cosine(dark, magenta));
});

test('the checked-in index covers every labelled image with the current backend', async () => {
  const index = readEmbedIndex();
  assert.equal(index.backend, EMBED_BACKEND);
  const fresh = await imageVectors(undefined, readTasteLabels(), null);
  for (const [id, entry] of Object.entries(fresh))
    assert.equal(
      index.vectors[id]?.sha,
      entry.sha,
      `run taste-library.mjs embed (${id})`
    );
});

const fixtureRows = () =>
  Array.from({ length: 16 }, (_, i) => ({
    id: `call-${i}`,
    by: 'tim',
    verdict: ['approve', 'reject', 'fix', 'fix'][i % 4],
    split: i < 3 ? 'heldout' : 'library',
    surface: i % 2 ? 'homepage hero dark abstract' : 'logo bar streaming icons',
    words: `call ${i}`,
  }));

test('nearest calls never include held-out or agent rows and show both keeps and kills', () => {
  const rows = fixtureRows();
  const hits = nearestCalls({
    rows,
    query: { text: 'homepage hero dark abstract' },
    k: 8,
  });
  assert.equal(hits.length, 8);
  for (const h of hits) assert.notEqual(h.row.split, 'heldout');
  assert.ok(hits.filter(h => h.row.verdict === 'approve').length >= 2);
  assert.ok(hits.filter(h => h.row.verdict !== 'approve').length >= 2);
  const withAgent = [...rows, { ...rows[5], id: 'agent-view', by: 'agent' }];
  assert.ok(
    !nearestCalls({ rows: withAgent, query: { text: 'call 5' } }).some(
      h => h.row.id === 'agent-view'
    )
  );
  assert.equal(nearestCalls({ rows, query: { text: 'x' }, k: 40 }).length, 12);
  assert.equal(nearestCalls({ rows, query: { text: 'x' }, k: 1 }).length, 6);
});
