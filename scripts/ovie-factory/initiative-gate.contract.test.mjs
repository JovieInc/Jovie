import assert from 'node:assert/strict';
import { test } from 'node:test';
import limits from './initiative-gate.json' with { type: 'json' };
import { admit, command, prove, review } from './initiative-gate.mts';

const now = '2026-12-23T21:00:00Z';
const tight = {
  ...limits,
  tier: 1,
  maxRunning: 1,
  maxStartsPerDay: 1,
  maxDays: 1,
};
const body = (over = {}) =>
  Object.entries({
    Outcome: 'The picture check photographs the right screen.',
    Check: '```sh\nnode check.mjs\n```',
    Baseline: '3152',
    Target: '150 or fewer',
    Owns: '`.github/scripts/pr-visual-*`',
    Never: 'Loosen the check.',
    ...over,
  })
    .filter(([, text]) => text)
    .map(([name, text]) => `## ${name}\n\n${text}`)
    .join('\n\n');
const proof = (exit, at, model = 'openai/gpt-6.2-sol') => ({
  exit,
  at,
  model,
  sha: at,
  check: 'blob-1',
});
const it = (over = {}) => ({
  id: 'I-14',
  status: 'Active',
  content: body(),
  targetDate: '2026-12-24',
  proofs: [proof(1, now)],
  ...over,
});
const other = {
  id: 'I-20',
  owns: ['apps/ios/'],
  startedAt: '2026-12-20T00:00:00Z',
};

test('a complete initiative whose check is red starts', () => {
  assert.deepEqual(admit(it(), [], now), { action: 'start', reasons: [] });
});

test('each way an initiative can be unready is refused with its reason', () => {
  /** @type {[object, string][]} */
  const cases = [
    [{ content: '' }, 'missing: Check'],
    [{ content: body({ Check: '' }) }, 'missing: Check'],
    [{ content: body({ Check: 'Tim likes it' }) }, 'Check is not one command'],
    [{ content: body({ Target: 'much better' }) }, 'Target has no number'],
    [{ content: body({ Owns: 'the web app' }) }, 'Owns names no path'],
    [{ status: 'Proposed' }, 'status is Proposed, not Active'],
    [{ madeByCaptain: true }, 'made by a captain'],
    [{ targetDate: null }, 'no target date'],
    [{ targetDate: '2026-12-03' }, 'target date has passed'],
    [{ targetDate: '2027-03-01' }, 'target date is more than 1 day(s) out'],
    [{ proofs: [] }, 'Check has not been run'],
    [
      { proofs: [{ ...proof(1, now), check: undefined }] },
      'Check version not recorded',
    ],
    [{ proofs: [proof(0, now)] }, 'Check already passes'],
    [{ proofs: [proof(127, now)] }, 'Check is broken (exit 127)'],
  ];
  for (const [over, reason] of cases) {
    const verdict = admit(it(over), [], now, tight);
    assert.equal(verdict.action, 'refuse', reason);
    assert.ok(
      verdict.reasons.includes(reason),
      `${reason} in ${verdict.reasons}`
    );
  }
});

test('caps and shared paths make it wait, never start', () => {
  assert.equal(admit(it(), [other], now, tight).action, 'wait');
  const roomy = { ...tight, maxRunning: 5 };
  assert.equal(admit(it(), [other], now, roomy).action, 'start');
  assert.deepEqual(
    admit(it(), [{ ...other, owns: ['.github/scripts/'] }], now, roomy).reasons,
    ['shares paths with I-20']
  );
  assert.deepEqual(
    admit(it(), [{ ...other, startedAt: now }], now, roomy).reasons,
    ['1 started today']
  );
  assert.equal(
    admit(it(), [{ ...other, id: 'I-14' }], now, roomy).action,
    'refuse'
  );
});

test('5,000 new initiatives at once start only the cap', () => {
  const running = [];
  for (let n = 0; n < 5000; n++) {
    const next = it({
      id: `I-${n}`,
      content: body({ Owns: `\`area-${n}/\`` }),
    });
    if (admit(next, running, now).action === 'start')
      running.push({ id: next.id, owns: [`area-${n}/`], startedAt: now });
  }
  assert.equal(running.length, limits.maxRunning);
});

const captain = (over = {}) => ({
  model: 'xai/grok-4.7',
  startedAt: '2026-12-23T20:00:00Z',
  lastMovementAt: '2026-12-23T23:00:00Z',
  nudged: false,
  failedAttempts: 0,
  chargedDollars: 0,
  ...over,
});
const later = '2026-12-23T23:30:00Z';
const red = proof(1, '2026-12-23T19:00:00Z');
const green = [
  red,
  proof(0, '2026-12-23T22:00:00Z'),
  proof(0, '2026-12-23T23:05:00Z'),
];

test('closes only on two green checks, an hour apart, by another model family', () => {
  const act = (proofs, over = {}) =>
    review(it({ proofs }), captain(over), later).action;
  assert.equal(act(green), 'close');
  assert.equal(act(green.slice(0, 2)), 'continue');
  assert.equal(
    act([...green.slice(0, 2), proof(0, '2026-12-23T22:10:00Z')]),
    'continue'
  );
  assert.equal(
    act(green.map(p => ({ ...p, model: 'xai/grok-5' }))),
    'continue'
  );
  assert.equal(act([...green, proof(1, '2026-12-23T23:20:00Z')]), 'continue');
  assert.equal(act(green, { startedAt: '2026-12-23T22:30:00Z' }), 'continue');
  assert.equal(
    act([red, ...green.slice(1).map(p => ({ ...p, check: 'edited' }))]),
    'return'
  );
});

test('every bad ending returns the initiative with a reason', () => {
  const end = (over, at = later, proofs = []) =>
    review(it({ proofs }), captain(over), at);
  assert.deepEqual(end({ chargedDollars: 21.61 }, later, green).reasons, [
    'charged $21.61',
  ]);
  assert.equal(end({}, '2026-12-25T00:00:00Z').action, 'return');
  assert.equal(end({ failedAttempts: 3 }).action, 'return');
  assert.equal(end({ lastMovementAt: '2026-12-23T20:00:00Z' }).action, 'nudge');
  assert.equal(
    end({ lastMovementAt: '2026-12-23T20:00:00Z', nudged: true }).action,
    'return'
  );
});

test('reads one command from a fence or inline code', () => {
  assert.equal(command('Run `node a.mjs --x`.'), 'node a.mjs --x');
  assert.equal(command('```\na\nb\n```'), null);
});

test('prove runs the Check, records the version that ran, and refuses a loose one', () => {
  const root = new URL('../..', import.meta.url).pathname;
  const run = check =>
    prove(it({ content: body({ Check: `\`${check}\`` }) }), 'm', root);
  const got = run('node --check scripts/ovie-factory/initiative-gate.mts');
  assert.equal(got.exit, 0);
  assert.match(got.check, /^[0-9a-f]{40}$/);
  assert.throws(() => run('node -e 1'), /names no file/);
});
