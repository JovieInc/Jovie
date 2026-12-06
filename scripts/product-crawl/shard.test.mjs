// ci-lane: script-contract-node
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { productReady } from './ready-gate.mjs';
import {
  inShard,
  mergeReceipts,
  parseShard,
  shardOf,
  summaryLines,
} from './shard.mjs';

const routes = [
  ...new Set(
    JSON.parse(
      readFileSync(
        'docs/product/generated/artist-launch-inventory.json',
        'utf8'
      )
    )
      .inventory.filter(i => i.kind === 'page')
      .map(i => i.route)
  ),
];

test('parseShard reads i/n and defaults to the whole crawl', () => {
  assert.deepEqual(parseShard(''), { index: 1, count: 1 });
  assert.deepEqual(parseShard('3/4'), { index: 3, count: 4 });
  for (const bad of ['0/4', '5/4', '2', 'a/b', '1/0'])
    assert.throws(() => parseShard(bad), /--shard must look like/);
});

test('every route lands in exactly one shard, and the shards are balanced', () => {
  const count = 4;
  const sizes = [0, 0, 0, 0];
  for (const route of routes) {
    const owners = [1, 2, 3, 4].filter(index =>
      inShard(route, { index, count })
    );
    assert.equal(owners.length, 1, route);
    assert.equal(shardOf(route, count), owners[0]); // stable
    sizes[owners[0] - 1] += 1;
  }
  const even = routes.length / count;
  for (const n of sizes)
    assert.ok(n > even * 0.6 && n < even * 1.4, `${sizes}`);
});

const page = (route, identity, extra = {}) => ({
  route,
  url: route,
  identity,
  viewport: 'desktop',
  status: 200,
  cls: 0,
  lcpMs: 500,
  longestTaskMs: 10,
  loadMs: 400,
  consoleErrors: [],
  failedRequests: [],
  ...extra,
});

/**
 * A whole crawl, then the same crawl as the shards would have written it.
 * @param {number} count @returns {{ whole: any, shards: any[] }}
 */
function fixture(count) {
  const rs = ['/', '/about', '/pricing', '/signin', '/[username]', '/app'];
  const at = '2026-11-14T20:00:00Z';
  const base = {
    schema: 'product-crawl/v1',
    origin: 'https://fixture.invalid',
    sha: 'abc',
    at,
    signedIn: true,
    samples: {},
    sitemapProblem: null,
    closedInProduction: [],
  };
  const pages = rs.flatMap(r => [
    page(r, 'stranger', r === '/pricing' ? { cls: 0.9 } : {}),
    page(r, 'signed-in'),
  ]);
  const uncovered = [{ route: '/app', reason: 'needs a fixture' }];
  const whole = {
    ...base,
    routes: rs,
    uncovered,
    outOfTime: null,
    overlayWalks: { walks: [], left: 0 },
    pages,
  };
  const shards = Array.from({ length: count }, (_, i) => {
    const shard = { index: i + 1, count };
    const mine = r => inShard(r, shard);
    return {
      ...base,
      shard,
      routes: rs.filter(mine),
      uncovered: uncovered.filter(u => mine(u.route)),
      outOfTime: null,
      overlayWalks: { walks: [], left: 0 },
      pages: pages.filter(p => mine(p.route)),
    };
  });
  return { whole, shards };
}

test('merged shards are judged exactly like the whole crawl', () => {
  const now = Date.parse('2026-11-14T21:00:00Z');
  const { whole, shards } = fixture(4);
  const merged = mergeReceipts(shards.reverse());
  assert.deepEqual([...merged.routes].sort(), [...whole.routes].sort());
  assert.equal(merged.pages.length, whole.pages.length);
  const a = productReady(whole, { now });
  const b = productReady(merged, { now });
  assert.deepEqual(b.reasons, a.reasons);
  assert.equal(b.findings.length, a.findings.length);
  assert.ok(a.findings.length > 0, 'fixture has a finding to carry over');
  assert.match(summaryLines(merged, b)[2], /Crawled in 4 parallel shards/);
});

test('a missing shard, a duplicate shard or another build never merges', () => {
  const { shards } = fixture(4);
  assert.throws(() => mergeReceipts(shards.slice(1)), /not one whole crawl/);
  assert.throws(
    () => mergeReceipts([...shards.slice(1), shards[1]]),
    /not one whole crawl/
  );
  assert.throws(
    () => mergeReceipts([{ ...shards[0], sha: 'other' }, ...shards.slice(1)]),
    /disagree on sha/
  );
  assert.throws(() => mergeReceipts([]), /no shard receipts/);
});

test('deadline and walk gaps add up across shards', () => {
  const { shards } = fixture(2);
  shards[0].outOfTime = { loadsLeft: 3, resamplesLeft: 0 };
  shards[1].outOfTime = { loadsLeft: 2, resamplesLeft: 1 };
  shards[1].overlayWalks = { walks: [{ route: '/' }], left: 4 };
  const merged = mergeReceipts(shards);
  assert.deepEqual(merged.outOfTime, { loadsLeft: 5, resamplesLeft: 1 });
  assert.deepEqual(merged.overlayWalks, { walks: [{ route: '/' }], left: 4 });
});

test('a shard that lost its sign-in fails the merged gate', () => {
  const now = Date.parse('2026-11-14T21:00:00Z');
  const { shards } = fixture(4);
  const lost = shards[2];
  lost.signedIn = false;
  lost.pages = lost.pages.filter(p => p.identity === 'stranger');
  const merged = mergeReceipts(shards);
  assert.equal(merged.signedIn, false);
  assert.deepEqual(merged.strangerOnlyShards, [3]);
  const { ready, reasons } = productReady(merged, { now });
  assert.equal(ready, false);
  assert.ok(
    reasons.includes('shard 3 crawled only as a stranger'),
    `${reasons}`
  );
});

test('merged receipts preserve the skipped overlay targets and partial cleanup state', () => {
  const { shards } = fixture(2);
  shards[0].overlayWalks = {
    walks: [],
    left: 1,
    skipped: [{ route: '/pricing', reason: 'deadline' }],
  };
  shards[1].overlayWalks = {
    walks: [
      {
        route: '/',
        identity: 'stranger',
        steps: [],
        stoppedForTime: true,
        cleanupPending: true,
      },
    ],
    left: 0,
  };
  shards[0].measurementReuses = 2;
  const merged = mergeReceipts(shards);
  assert.deepEqual(merged.overlayWalks.skipped, [
    { route: '/pricing', reason: 'deadline' },
  ]);
  assert.equal(merged.measurementReuses, 2);
  const verdict = productReady(merged, {
    now: Date.parse('2026-11-14T21:00:00Z'),
  });
  assert.ok(
    verdict.reasons.some(reason => reason.includes('overlay pages not walked'))
  );
  assert.ok(verdict.reasons.includes('overlay walk cleanup is unconfirmed'));
});

test('the summary counts covered, redirected-as-expected and not-covered routes, so a pass cannot hide gaps', () => {
  const at = (route, finalUrl, extra = {}) => ({
    route,
    url: route,
    finalUrl,
    identity: 'signed-in',
    viewport: 'desktop',
    status: 200,
    ...extra,
  });
  const receipt = {
    origin: 'https://jov.ie',
    sha: 'abc',
    at: '2026-11-14T20:00:00Z',
    routes: [
      '/',
      '/app',
      '/app/settings',
      '/app/admin/costs',
      '/app/chat/[id]',
      '/app/threads',
    ],
    uncovered: [
      {
        route: '/app/chat/[id]',
        kind: 'no-sample',
        reason:
          'not covered: no sample (signed-in /app/chats links no conversation)',
      },
    ],
    pages: [
      { ...at('/', '/'), identity: 'stranger' },
      at('/app', '/app', { screenshot: 'screens/desktop-app-1.png' }),
      at('/app/settings', '/app/settings/account'),
      at('/app/admin/costs', '/app'),
      at('/app/threads', '/app/library'),
    ],
  };
  const lines = summaryLines(receipt, productReady(receipt)).join('\n');
  assert.match(
    lines,
    /Coverage: 2 routes covered, 1 redirected as expected, 0 reviewed exceptions, 3 not covered \(1 need an admin identity, 1 no sample, 1 redirected elsewhere, 0 other\)\./
  );
  assert.match(lines, /1 signed-in screenshots/);
  assert.match(lines, /### Not covered \(3\)/);
  assert.match(
    lines,
    /\| \/app\/admin\/costs \| needs-admin \| not covered \(needs admin identity\): the test identity was sent to \/app \|/
  );
  assert.match(
    lines,
    /\| \/app\/threads \| redirected \| not covered: landed on \/app\/library \|/
  );
});
