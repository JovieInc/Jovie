import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  buildRedesignRequests,
  collectCandidates,
  DESIGN_LOOP_CANDIDATE_SCHEMA,
  DESIGN_LOOP_REQUEST_SCHEMA,
  laneOf,
  publishCandidates,
  resolveLoopDir,
  syncDecisions,
  writeRequests,
} from './design-loop-request.mjs';

const frame = (sectionId, over = {}) => ({
  sectionId,
  route: '/pricing',
  viewport: 1440,
  verdict: 'fail',
  ssim: 0.6,
  severity: 0.4,
  penNodeId: 'pen-1',
  triptych: `captures/${sectionId.replace('/', '-')}.png`,
  ...over,
});
const item = (surface, frames, state = 'drifting') => ({
  surface,
  score: 40,
  severity: 0.4,
  weight: 1,
  state,
  frames,
  refs: [`ref:${surface}`],
});
const queue = {
  schema: 'jovie.design-loop-queue/v1',
  sha: 'abcdef1234567890',
  runUrl: 'https://example.test/run/1',
  items: [
    item('pricing', [frame('pricing/plans')]),
    item('home', [frame('home/hero', { penNodeId: null })]),
    item('footer', [frame('footer/links', { penNodeId: null })]),
    item('about', [frame('about/x', { verdict: 'pass' })], 'matching'),
  ],
};
const at = '2026-12-06T00:00:00.000Z';

test('lanes: locked frame is build, missing frame is redesign', () => {
  assert.equal(laneOf(queue.items[0]), 'build');
  assert.equal(laneOf(queue.items[1]), 'redesign');
  assert.equal(laneOf(queue.items[3]), null);
});

test('top N redesign-lane surfaces become requests, worst first', () => {
  const requests = buildRedesignRequests(queue, { top: 1, at });
  assert.equal(requests.length, 1);
  const [request] = requests;
  assert.equal(request.schema, DESIGN_LOOP_REQUEST_SCHEMA);
  assert.equal(request.id, 'home-abcdef12');
  assert.equal(request.why, 'no-locked-frame');
  assert.deepEqual(request.penNodeIds, []);
  assert.equal(request.sections[0].render, 'render-home-hero.png');
  assert.ok(request.rules.includes('docs/design-system/TASTE_LIBRARY.md'));
});

test('a named surface is requested with its reason, once', () => {
  const requests = buildRedesignRequests(queue, {
    top: 1,
    surfaces: ['pricing', 'home'],
    why: 'conversion',
    at,
  });
  const pairs = requests.map(r => `${r.surface}:${r.why}`);
  assert.deepEqual(pairs, ['home:no-locked-frame', 'pricing:conversion']);
  assert.deepEqual(requests[1].penNodeIds, ['pen-1']);
});

test('writing is idempotent and copies the current render', () => {
  const dir = mkdtempSync(join(tmpdir(), 'design-loop-'));
  const renders = join(dir, 'renders');
  mkdirSync(renders);
  writeFileSync(join(renders, 'home-hero.png'), 'png');
  const requests = buildRedesignRequests(queue, { top: 1, at });
  const first = writeRequests(dir, requests, { renders });
  assert.deepEqual(first, { written: ['home-abcdef12'], skipped: [] });
  const folder = join(dir, 'requests', 'home-abcdef12');
  const render = readFileSync(join(folder, 'render-home-hero.png'), 'utf8');
  assert.equal(render, 'png');
  const again = writeRequests(dir, buildRedesignRequests(queue, { at }));
  assert.deepEqual(again, { written: [], skipped: ['home-abcdef12'] });
});

test('collect returns good candidates and reports bad ones', () => {
  const dir = mkdtempSync(join(tmpdir(), 'design-loop-'));
  writeRequests(dir, buildRedesignRequests(queue, { top: 1, at }));
  const base = join(dir, 'requests', 'home-abcdef12', 'candidates');
  const candidate = (n, doc, png = true) => {
    mkdirSync(join(base, n), { recursive: true });
    writeFileSync(join(base, n, 'candidate.json'), JSON.stringify(doc));
    if (png) writeFileSync(join(base, n, 'frame.png'), 'png');
  };
  const good = {
    schema: DESIGN_LOOP_CANDIDATE_SCHEMA,
    requestId: 'home-abcdef12',
    penNodeIds: ['pen-9'],
    image: 'frame.png',
  };
  candidate('1', good);
  candidate('2', { ...good, requestId: 'other' });
  candidate('3', good, false);
  const result = collectCandidates(dir);
  assert.equal(result.ready.length, 1);
  assert.equal(result.ready[0].surface, 'home');
  assert.deepEqual(result.ready[0].penNodeIds, ['pen-9']);
  assert.deepEqual(
    result.rejected.map(r => r.candidate),
    ['2', '3']
  );
});

test('loop dir: explicit, then env, then the default', () => {
  assert.equal(resolveLoopDir('/x'), '/x');
  assert.equal(resolveLoopDir(undefined, { DESIGN_LOOP_DIR: '/y' }), '/y');
  const fallback = resolveLoopDir(undefined, {});
  assert.ok(fallback.endsWith('Documents/Jovie/Design Loop'));
});

function loopWithCandidates() {
  const dir = mkdtempSync(join(tmpdir(), 'design-loop-'));
  const renders = join(dir, 'renders');
  mkdirSync(renders);
  writeFileSync(join(renders, 'home-hero.png'), 'render');
  writeRequests(dir, buildRedesignRequests(queue, { top: 1, at }), {
    renders,
  });
  const base = join(dir, 'requests', 'home-abcdef12', 'candidates');
  for (const [n, verdict] of [
    ['1', 'pass'],
    ['2', 'fail'],
  ]) {
    mkdirSync(join(base, n), { recursive: true });
    writeFileSync(
      join(base, n, 'candidate.json'),
      JSON.stringify({
        schema: DESIGN_LOOP_CANDIDATE_SCHEMA,
        requestId: 'home-abcdef12',
        penNodeIds: ['pen-9'],
        image: 'frame.png',
      })
    );
    writeFileSync(join(base, n, 'frame.png'), 'frame');
    writeFileSync(join(base, n, 'critique.json'), JSON.stringify({ verdict }));
  }
  return { dir, base };
}

function fakeFetch(respond) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    calls.push({ url, init });
    return respond(url, init);
  };
  return { calls, fetch };
}

test('publish sends only critiqued candidates, frame and render', async () => {
  const { dir } = loopWithCandidates();
  const { calls, fetch } = fakeFetch(() => ({ ok: true, status: 201 }));
  const result = await publishCandidates(dir, {
    token: 't',
    origin: 'https://example.test',
    fetch,
  });
  assert.deepEqual(result.published, ['home-abcdef12/1']);
  assert.deepEqual(result.skipped, ['home-abcdef12/2']);
  assert.equal(calls.length, 1);
  const { url, init } = calls[0];
  assert.equal(url, 'https://example.test/api/ovie/design-candidates');
  assert.equal(init.headers.authorization, 'Bearer t');
  const body = JSON.parse(init.body);
  assert.equal(body.surface, 'home');
  assert.equal(Buffer.from(body.frame, 'base64').toString(), 'frame');
  assert.equal(Buffer.from(body.render, 'base64').toString(), 'render');
});

test('publish reports a refused candidate as failed', async () => {
  const { dir } = loopWithCandidates();
  const { fetch } = fakeFetch(() => ({ ok: false, status: 409 }));
  const result = await publishCandidates(dir, { token: 't', fetch });
  assert.deepEqual(result.failed, ['home-abcdef12/1: HTTP 409']);
});

test('sync writes the decision once Tim answers', async () => {
  const { dir, base } = loopWithCandidates();
  let status = 'pending';
  const { calls, fetch } = fakeFetch(() => ({
    ok: true,
    status: 200,
    json: async () => ({ status, locked: status === 'approved' }),
  }));
  assert.deepEqual(await syncDecisions(dir, { token: 't', fetch }), []);
  assert.match(calls[0].url, /requestId=home-abcdef12&candidate=1$/u);
  status = 'approved';
  const decided = await syncDecisions(dir, { token: 't', fetch });
  assert.ok(decided.includes('home-abcdef12/1'));
  const decision = JSON.parse(
    readFileSync(join(base, '1', 'decision.json'), 'utf8')
  );
  assert.equal(decision.locked, true);
});
