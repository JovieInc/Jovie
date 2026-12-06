import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DESIGN_LOOP_QUEUE_SCHEMA,
  frameSeverity,
  rankDesignQueue,
} from './design-loop-rank.mjs';

const judgment = over => ({
  ssim: 0.9,
  sectionHeightRatio: 1,
  mockupAspectError: 0,
  mockupAreaError: 0,
  textBlockYDelta: 0,
  ...over,
});
const frame = (sectionId, verdict, over = {}) => ({
  sectionId,
  mode: 'dark',
  viewport: 1440,
  route: `/${sectionId.split('/')[1]}`,
  verdict,
  judgment: verdict === 'waiting' ? undefined : judgment(over),
});

test('a passing frame scores 0 whatever its numbers', () => {
  assert.equal(frameSeverity(frame('a/x', 'pass', { ssim: 0.1 })), 0);
});

test('severity blends structure and layout and caps at 1', () => {
  assert.equal(frameSeverity(frame('a/x', 'fail', { ssim: 0.5 })), 0.35);
  assert.equal(
    frameSeverity(frame('a/x', 'fail', { ssim: 0, textBlockYDelta: 9 })),
    1
  );
  assert.equal(
    frameSeverity(frame('a/x', 'fail', { ssim: 1, sectionHeightRatio: 0.5 })),
    0.15
  );
});

test('an unmeasured failure ranks as worst, never as clean', () => {
  assert.equal(frameSeverity({ sectionId: 'a/x', verdict: 'fail' }), 1);
});

test('ranks surfaces worst first, a surface takes its worst frame', () => {
  const queue = rankDesignQueue(
    {
      frames: [
        frame('landing/home', 'fail', { ssim: 0.8 }),
        frame('checkout/pricing', 'fail', { ssim: 0.1 }),
        frame('checkout/success', 'fail', { ssim: 0.85 }),
        frame('signin/signin', 'pass'),
        frame('chat/chat', 'waiting'),
      ],
      triptychs: [
        {
          sectionId: 'checkout/pricing',
          mode: 'dark',
          viewport: 1440,
          file: 'triptych-p.png',
        },
      ],
    },
    { at: '2026-12-06T00:00:00Z', sha: 'abc' }
  );
  assert.equal(queue.schema, DESIGN_LOOP_QUEUE_SCHEMA);
  assert.deepEqual(
    queue.items.map(i => [i.rank, i.surface, i.score, i.state]),
    [
      [1, 'checkout', 63, 'drifting'],
      [2, 'landing', 14, 'drifting'],
      [3, 'signin', 0, 'matching'],
    ]
  );
  assert.equal(queue.items[0].frames[0].triptych, 'triptych-p.png');
  assert.equal(queue.weightsSource, 'uniform');
  // A waiting capture is unjudged, so it is not in the queue at all.
  assert.ok(!queue.items.some(i => i.surface === 'chat'));
});

test('funnel weights reorder the queue; bad weights fall back to 1', () => {
  const receipt = {
    frames: [
      frame('landing/home', 'fail', { ssim: 0.5 }),
      frame('claim/claim', 'fail', { ssim: 0.4 }),
    ],
  };
  const plain = rankDesignQueue(receipt);
  assert.equal(plain.items[0].surface, 'claim');
  const weighted = rankDesignQueue(receipt, {
    weights: { landing: 2, claim: -1 },
  });
  assert.equal(weighted.weightsSource, 'funnel');
  assert.deepEqual(
    weighted.items.map(i => [i.surface, i.weight]),
    [
      ['landing', 2],
      ['claim', 1],
    ]
  );
});

test('same receipt, same queue (deterministic)', () => {
  const receipt = { frames: [frame('a/x', 'fail', { ssim: 0.3 })] };
  const at = '2026-12-06T00:00:00Z';
  assert.deepEqual(
    rankDesignQueue(receipt, { at }),
    rankDesignQueue(receipt, { at })
  );
});

test('the Pen match issue lists drifting surfaces worst first with scores', async () => {
  const { fileDesignFixIssues } = await import(
    '../lib/prod-cert-design-loop.mjs'
  );
  const looks = (surface, status) => ({
    surface,
    sha: 'a'.repeat(40),
    looks: {
      status,
      checks: [{ id: 'pen.matches-production', status, summary: 'differs' }],
    },
  });
  /** @type {any} */
  let filed;
  await fileDesignFixIssues(
    [
      looks('landing', 'failed'),
      looks('checkout', 'failed'),
      looks('signin', 'passed'),
    ],
    {
      penReceipt: {
        frames: [
          frame('landing/home', 'fail', { ssim: 0.8 }),
          frame('checkout/pricing', 'fail', { ssim: 0.1 }),
          frame('signin/signin', 'pass'),
        ],
      },
      queueOut: null,
      deps: {
        upsert: async args => {
          filed = args;
          return { ok: true };
        },
        close: async () => ({ ok: true }),
      },
    }
  );
  const order = [
    ...filed.description.matchAll(/- \*\*(\w+)\*\* \(drift score (\d+)\)/g),
  ].map(m => [m[1], Number(m[2])]);
  assert.deepEqual(order, [
    ['checkout', 63],
    ['landing', 14],
  ]);
});
