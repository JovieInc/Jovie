import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { recordDirections } from '../design/pen-eval-ledger.mjs';
import { compareDirections } from './compare-directions.mjs';
import { generateDirections, selectDirection } from './directions.mjs';
import { frameDigest } from './frame-identity.mjs';
import { runPanel } from './judges.mjs';
import { loadBrief, reviewFrame } from './run.mjs';

function scratch(t) {
  const dir = mkdtempSync(join(tmpdir(), 'pen-certification-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('disabled save refuses persistence with a failing exit status', t => {
  const dir = scratch(t);
  writeFileSync(join(dir, 'disabled'), '');
  const result = spawnSync(
    process.execPath,
    [fileURLToPath(new URL('./run.mjs', import.meta.url)), 'save'],
    { env: { ...process.env, PEN_REVIEW_STATE: dir }, encoding: 'utf8' }
  );
  assert.equal(result.status, 3, result.stderr);
  assert.match(result.stdout, /disabled/);
});

for (const change of ['after final panel', 'between quiet rounds']) {
  test(`review does not certify changes ${change}`, async t => {
    const dir = scratch(t);
    const path = join(dir, 'render.png');
    writeFileSync(path, 'render fixture');
    let reads = 0;
    let panels = 0;
    const renamed = [];
    const receipt = await reviewFrame(
      'F',
      {
        receiptsDir: dir,
        holder: 'test',
        maxRounds: 2,
      },
      {
        getTrees: () => [
          {
            id: 'F',
            name: 'PROPOSAL / A',
            content:
              ++reads >= (change === 'after final panel' ? 4 : 3)
                ? 'changed'
                : 'original',
          },
        ],
        getFacts: () => ({ name: 'PROPOSAL / A', w: 800, nodes: [] }),
        renderFrame: async () => ({
          path,
          buf: Buffer.from('fixture'),
          md5: 'a',
          guard: [],
          attempt: 0,
          renderer: 'test',
          stable: true,
        }),
        panelFor: async () => {
          panels++;
          return {
            complete: true,
            judges: [],
            gates: {
              status: 'evaluated',
              pass: true,
              failed: [],
              schema: 'test',
              model: 'test',
              profile: 'app',
              surface: 'test',
              advisory: false,
              certified: false,
            },
          };
        },
        rename: (id, name) => renamed.push([id, name]),
        record: () => {},
      }
    );
    assert.equal(panels, 2);
    assert.equal(receipt.verdict, 'fail');
    assert.equal(receipt.readyMarked, undefined);
    assert.deepEqual(renamed, []);
    if (change === 'after final panel')
      assert.match(receipt.failure, /changed/);
  });
}

const tree = {
  id: 'F',
  name: 'PROPOSAL / Test',
  type: 'frame',
  layout: 'vertical',
  children: [
    { id: 'T', type: 'text', content: 'Open the album' },
    { id: 'I', fill: { type: 'image', url: 'images/a.png' } },
  ],
};
const brief = loadBrief(tree.name);
const seeds = brief.directions;
const experiment = {
  digest: frameDigest(tree),
  alternatives: {
    [seeds.layout]: { id: 'F', value: 'horizontal' },
    [seeds.copy]: { id: 'T', value: 'Open album' },
    [seeds.mediaSubject]: { id: 'I', value: 'images/b.png' },
    [seeds.mediaType]: { id: 'I', value: 'images/c.png' },
  },
  media: {
    'images/a.png': { subject: 'band', medium: 'photo' },
    'images/b.png': { subject: 'venue', medium: 'photo' },
    'images/c.png': { subject: 'band', medium: 'illustration' },
  },
};

const gates = {
  status: 'evaluated',
  pass: true,
  failed: [],
  schema: 'test',
  model: 'test',
  profile: 'app',
  surface: 'test',
  advisory: false,
  certified: false,
};

function rank(scores, calls = [], complete = true) {
  return selectDirection(tree, brief, experiment, {
    capture: candidate => ({
      png: Buffer.from(candidate.children[0].content),
      facts: { nodes: [] },
    }),
    score: async () => ({
      score: scores.shift(),
      label: 'adheres',
      violations: [],
    }),
    panel: async input => {
      const { png } = input;
      calls.push(png);
      return runPanel({
        ...input,
        auth: null,
        gate: async () => gates,
        confirm: async () => 1,
        vision: async () =>
          complete
            ? JSON.stringify({
                material: png.toString() !== 'Open album',
                issue: 'fixture',
                element: 'title',
                fix: 'shorten',
              })
            : '',
      });
    },
  });
}

test('seeded edits stay independent and reject mixed media axes and foreign targets', () => {
  const candidates = generateDirections(tree, seeds, experiment);
  assert.equal(new Set(candidates.map(c => c.digest)).size, 4);
  assert.equal(frameDigest(tree), experiment.digest);
  for (const { id, patch, tree: actual } of candidates) {
    const expected = structuredClone(tree);
    Object.assign(
      [expected, ...expected.children].find(n => n.id === id),
      patch
    );
    assert.deepEqual(actual, expected);
  }
  const bad = structuredClone(experiment);
  bad.media['images/b.png'].medium = 'illustration';
  assert.throws(
    () => generateDirections(tree, seeds, bad),
    /only mediaSubject/
  );
  bad.alternatives[seeds.copy].id = 'other';
  assert.throws(() => generateDirections(tree, seeds, bad), /Missing copy/);
});

test('reference ties use only tied panels; incomplete references compare all on one scale', async () => {
  const calls = [];
  assert.equal((await rank([90, 90, 80, 70], calls)).winner.axis, 'copy');
  assert.equal(calls.length, 2);
  assert.equal((await rank([99, null, 80, 70], calls)).winner.axis, 'copy');
  assert.equal(calls.length, 6);
  await assert.rejects(rank([99, null, 80, 70], [], false), /Incomplete/);
});

test('only the ranked winner enters both quiet rounds; paired evidence gates promotion', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'pen-eval-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'fixture.png');
  const ledger = join(dir, 'ledger.jsonl');
  writeFileSync(path, 'fixture');
  const rendered = [];
  const applied = [];
  async function run(arm) {
    const live = structuredClone(tree);
    return reviewFrame(
      'F',
      { holder: 'test', receiptsDir: dir, experiment: { ...experiment, arm } },
      {
        getTrees: () => [live],
        getFacts: () => ({ nodes: [], w: 800, name: tree.name }),
        directionTools: {
          select: () => rank([70, 80, 99, 90]),
          apply: ({ id, patch }) => {
            applied.push(id);
            Object.assign(
              live.children.find(n => n.id === id),
              patch
            );
          },
          logDirections: r => recordDirections(ledger, r),
        },
        renderFrame: async () => {
          rendered.push(live.children[1].fill.url);
          return {
            path,
            buf: Buffer.from('fixture'),
            guard: [],
            attempt: 0,
            md5: 'a',
            renderer: 'test',
            stable: true,
          };
        },
        panelFor: async () => ({ complete: true, judges: [], gates }),
        score: async () => ({
          score: arm === 'single' ? 80 : 90,
          label: 'adheres',
          violations: [],
        }),
        record: () => {},
        rename: () => assert.fail('eval must not certify'),
      }
    );
  }
  const single = await run('single');
  const four = await run('four');
  assert.deepEqual(applied, ['I']);
  assert.deepEqual(rendered, [
    'images/a.png',
    'images/a.png',
    'images/b.png',
    'images/b.png',
  ]);
  const row = JSON.parse(readFileSync(ledger, 'utf8'));
  assert.deepEqual(row.ranks, four.directions.ranks);
  assert.deepEqual(
    row.ranks.map(r => r.rank),
    [1, 2, 3, 4]
  );
  assert.doesNotMatch(JSON.stringify(row), /images\//);
  assert.equal(compareDirections([[single, four]]).promote, true);
  four.rounds.push(four.rounds[0]);
  assert.equal(compareDirections([[single, four]]).promote, false);
  four.eval.score = null;
  assert.equal(compareDirections([[single, four]]).cases[0].loss, 'incomplete');
  assert.equal(compareDirections([]).promote, false);
});
