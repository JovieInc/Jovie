import assert from 'node:assert/strict';
import test from 'node:test';
import { sweepHolds } from '../../hold-contract.mjs';
import {
  hasExplicitOnGreen,
  hasParkMarker,
} from '../auto-ready-provenance.mjs';
import {
  evaluatePark,
  MAX_PARK_MS,
  PARK_GRACE_MS,
  parkComment,
  readParkReceipt,
  releasedBody,
  withParkReceipt,
} from '../park-receipt.mjs';
import { parsePrOpenArgv } from '../pr-open-parse.mjs';

const PARK = '<!-- jovie-auto-ready: park -->';
const NOW = Date.parse('2026-12-27T00:00:00Z');
const HOUR = 3600 * 1000;
const at = ms => new Date(ms).toISOString();
const parked = fields =>
  `Text\n\n${PARK}\n<!-- jovie-park/v1 ${JSON.stringify({
    owner: 'JOVI-723',
    reason: 'needs the new tables',
    since: at(NOW - HOUR),
    ...fields,
  })} -->\n`;
const said = (verdict, ms, viewerDidAuthor = true) => ({
  body: parkComment(verdict, 42),
  createdAt: at(ms),
  viewerDidAuthor,
});
const asked = { action: 'ask', reason: 'missing' };

test('--park refuses a hold with no reason or no end', () => {
  const error = (...flags) =>
    parsePrOpenArgv(['update', '42', ...flags]).flagError;
  assert.match(error('--park'), /needs a reason and an end/);
  assert.match(
    error('--park', '--park-reason', 'x'),
    /needs a reason and an end/
  );
  assert.match(
    error('--park', '--park-after', '1'),
    /needs a reason and an end/
  );
  assert.match(
    error('--park', '--park-reason', 'x', '--park-until', 'someday'),
    /needs a reason and an end/
  );
  assert.match(error('--park-reason', 'x'), /go with --park/);
  assert.equal(
    error('--park', '--park-reason', 'x', '--park-after', '#12'),
    undefined
  );
  assert.equal(
    error(
      '--park',
      '--park-reason',
      'x',
      '--park-until',
      '2026-12-28T18:00:00Z'
    ),
    undefined
  );
});

test('a park names its owner, and a plain update keeps the receipt', () => {
  const body = withParkReceipt(
    `Text\n\n${PARK}\n\n<!-- agent-session: JOVI-723 -->\n`,
    { park: true, parkReason: 'waits -- for\ntables', parkAfter: '#29923' },
    { env: {}, now: NOW }
  );
  assert.deepEqual(readParkReceipt(body), {
    owner: 'JOVI-723',
    reason: 'waits - for tables',
    since: NOW,
    until: null,
    after: 29923,
  });
  const redrafted = withParkReceipt(
    `New text\n\n${PARK}\n`,
    {},
    { prior: body }
  );
  assert.deepEqual(readParkReceipt(redrafted), readParkReceipt(body));
  assert.equal(
    readParkReceipt(withParkReceipt('New text', {}, { prior: body })),
    null
  );
});

test('a park ends with its event, its time or the seven-day limit', () => {
  const verdict = (fields, afterState) =>
    evaluatePark({ body: parked(fields), now: NOW, afterState });
  for (const [fields, state, action, reason] of [
    [{ after: 29923 }, 'OPEN', 'keep', 'receipt-valid'],
    [{ after: 29923 }, 'MERGED', 'release', 'event'],
    [{ after: 29923 }, 'CLOSED', 'release', 'event'],
    [{ until: at(NOW + HOUR) }, null, 'keep', 'receipt-valid'],
    [{ until: at(NOW) }, null, 'release', 'expired'],
    [
      { until: at(NOW + 90 * HOUR), since: at(NOW - MAX_PARK_MS) },
      null,
      'release',
      'expired',
    ],
  ])
    assert.deepEqual(verdict(fields, state), {
      action,
      reason,
      owner: 'JOVI-723',
    });
});

test('a park with no usable receipt is asked once, then released after a day', () => {
  const verdict = (comments = [], extra = {}) =>
    evaluatePark({ body: `Text\n\n${PARK}`, now: NOW, comments, ...extra });
  assert.deepEqual(verdict(), asked);
  assert.equal(verdict([said(asked, NOW - HOUR)]).reason, 'grace');
  assert.equal(verdict([said(asked, NOW - PARK_GRACE_MS)]).action, 'release');
  // Someone else pasting the notice does not start the clock.
  assert.deepEqual(verdict([said(asked, NOW - PARK_GRACE_MS, false)]), asked);
  // A new park after a release gets its own day.
  assert.deepEqual(
    verdict([
      said(asked, NOW - 3 * PARK_GRACE_MS),
      said({ action: 'release', reason: 'missing' }, NOW - 2 * PARK_GRACE_MS),
    ]),
    asked
  );
  assert.equal(verdict([], { completeComments: false }).action, 'keep');
  for (const broken of [{ owner: '' }, { reason: ' ' }, { since: 'x' }, {}])
    assert.equal(
      evaluatePark({ body: parked(broken), now: NOW }).reason,
      'missing'
    );
});

test('a do-not-ready pin is never released: its owner is told once', () => {
  const input = {
    body: parked({ after: 29923 }),
    labels: ['do-not-ready'],
    now: NOW,
    afterState: 'MERGED',
  };
  const verdict = evaluatePark(input);
  assert.deepEqual(verdict, {
    action: 'ask',
    reason: 'event',
    owner: 'JOVI-723',
  });
  assert.equal(
    evaluatePark({ ...input, comments: [said(verdict, NOW)] }).reason,
    'pinned-by-label'
  );
  assert.equal(
    evaluatePark({
      ...input,
      body: PARK,
      comments: [said(asked, NOW - 9 * PARK_GRACE_MS)],
    }).reason,
    'pinned-by-label'
  );
});

test('a released body ships on green and carries no trace of the park', () => {
  const body = releasedBody(parked({ after: 29923 }));
  assert.equal(body, 'Text\n\n<!-- jovie-auto-ready: on-green -->\n');
  assert.equal(hasParkMarker(body), false);
  assert.equal(hasExplicitOnGreen(body), true);
});

test('the sweep ends a park whose event happened and readies the draft', async () => {
  const run = async (pr, dryRun = false) => {
    const calls = [];
    const note =
      name =>
      async (...args) => {
        calls.push([name, ...args]);
      };
    await sweepHolds({
      now: NOW,
      dryRun,
      io: {
        listHeld: async () => [42],
        read: async () => ({
          state: 'OPEN',
          isDraft: true,
          labels: { nodes: [] },
          comments: { pageInfo: { hasPreviousPage: false }, nodes: [] },
          ...pr,
        }),
        stateOf: async number => (number === 29923 ? 'MERGED' : 'OPEN'),
        comment: note('comment'),
        setBody: note('body'),
        ready: note('ready'),
        unlabel: note('unlabel'),
      },
    });
    return calls.map(([name]) => name);
  };
  const over = { body: parked({ after: 29923 }) };
  assert.deepEqual(await run(over), ['comment', 'body', 'ready']);
  assert.deepEqual(await run({ ...over, isDraft: false }), ['comment', 'body']);
  assert.deepEqual(await run(over, true), []);
  assert.deepEqual(await run({ body: parked({ after: 7 }) }), []);
  assert.deepEqual(await run({ body: PARK }), ['comment']);
  assert.deepEqual(await run({ body: 'Text' }), []);
});
