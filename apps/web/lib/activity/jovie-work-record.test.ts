// @vitest-environment node
/**
 * The Jovie Work record (JOV-16929) through the real route, on Postgres
 * (PGlite with every production migration), with two made-up artists.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { NextRequest } from 'next/server';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import type {
  JovieWorkRecordFeed,
  JovieWorkRecordInput,
} from './jovie-work-record';

const state = vi.hoisted(() => ({
  db: null as unknown,
  userId: '',
  profileId: '',
}));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/db', () => ({
  get db() {
    return state.db;
  },
}));
vi.mock('@/lib/auth/cached', () => ({
  getCachedAuth: async () => ({ userId: state.userId }),
}));
vi.mock('@/lib/auth/session', () => ({
  getSessionContext: async () => ({
    user: { id: state.userId },
    profile: { id: state.profileId },
    clerkUserId: state.userId,
  }),
  SESSION_ERRORS: {},
}));
vi.mock('@/lib/error-tracking', () => ({ captureError: vi.fn() }));

import { GET } from '@/app/api/dashboard/jovie-work/recent/route';
import { decideJovieWorkResult } from './jovie-work-record';
import { appendJovieWorkRecord } from './jovie-work-record.server';

const NOW = new Date('2026-06-30T12:00:00.000Z');
const ALMA = {
  userId: '00000000-0000-4000-8000-0000000000a1',
  profileId: '00000000-0000-4000-8000-0000000000a2',
};
const BRAM = {
  userId: '00000000-0000-4000-8000-0000000000b1',
  profileId: '00000000-0000-4000-8000-0000000000b2',
};
const MIGRATIONS = path.join(process.cwd(), 'drizzle', 'migrations');
const client = new PGlite();

const day = (date: string) => `2026-${date}T09:00:00.000Z`;
const measured = (value: number | string, date: string) => ({
  value,
  method: 'Ask the same question three times',
  source: 'https://example.com/check',
  measuredAt: day(date),
  kind: 'observation' as const,
});
const wrong = (date: string) => ({
  checkedAt: day(date),
  source: 'https://example.com/check',
  tries: [false, false, false] as [boolean, boolean, boolean],
});
const right = (date: string) => ({
  checkedAt: day(date),
  source: 'https://example.com/check',
  tries: [true, true, true] as [boolean, boolean, boolean],
  quotesFixedPage: true,
});
const proof = {
  methodWrittenAt: day('05-01'),
  beforeChecks: [wrong('05-02'), wrong('05-03')],
  split: {
    pickedAtRandomAt: day('05-04'),
    firstHalfFixedAt: day('05-05'),
    secondHalfFixedAt: day('05-19'),
    half: 'first' as const,
  },
  afterChecks: [right('05-07'), right('05-21')],
  nothingElseExplainsIt: {
    kind: 'causal' as const,
    source: 'https://example.com/review',
    checkedAt: day('05-22'),
  },
};

const entry = (
  over: Partial<JovieWorkRecordInput> = {}
): JovieWorkRecordInput => ({
  creatorProfileId: ALMA.profileId,
  workItemId: 'growth:song-page',
  title: 'Fixed a song page',
  stepStatus: 'done',
  why: 'The page named the wrong writer.',
  before: measured(0, '05-03'),
  after: measured(3, '05-21'),
  betterWhen: 'higher',
  ...over,
});

const RESULT_CASES: Record<string, Partial<JovieWorkRecordInput>> = {
  win: { winProof: proof },
  changed: {},
  no_change: { after: measured(0, '05-21') },
  worse: { before: measured(3, '05-03'), after: measured(1, '05-21') },
  waiting: { after: null, measureDueAt: day('07-14') },
  cant_tell: { before: null },
};

async function read(
  who: typeof ALMA,
  query = 'include=record'
): Promise<JovieWorkRecordFeed> {
  state.userId = who.userId;
  state.profileId = who.profileId;
  const response = await GET(
    new NextRequest(
      `https://example.com/api/dashboard/jovie-work/recent?${query}`
    )
  );
  expect(response.status).toBe(200);
  return response.json();
}

/** One closed queue item for `who`, decided the way the queue records it. */
async function approval(
  who: typeof ALMA,
  n: number,
  event: Record<string, unknown> | null
) {
  const source = `00000000-0000-4000-8000-00000000c${String(n).padStart(3, '0')}`;
  const item = `00000000-0000-4000-8000-00000000d${String(n).padStart(3, '0')}`;
  await client.query(
    `INSERT INTO profile_action_approvals (id, creator_profile_id, requested_by, action, expires_at)
     VALUES ($1, $2, $3, 'links.mutate', now())`,
    [source, who.profileId, who.userId]
  );
  await client.query(
    `INSERT INTO approval_queue_items (id, recipient_user_id, workspace, source, source_ref, revision, dedupe_key, title, recommendation, risk, deep_link, state, decision, decided_at)
     VALUES ($1, $2, 'customer', 'profile-approval', $3, '1', $3, 'Ask', 'Approve', 'low', '/app', 'decided', 'approve', now())`,
    [item, who.userId, source]
  );
  if (event) {
    await client.query(
      `INSERT INTO approval_queue_events (id, type, queue_key, item_id, payload)
       VALUES ($1, 'approval.item.closed', $2, $3, $4)`,
      [
        `approval.item.closed:${item}`,
        `customer:${who.userId}`,
        item,
        JSON.stringify({ state: 'decided', decidedVia: 'web', ...event }),
      ]
    );
  }
  return item;
}

beforeAll(async () => {
  const journal = JSON.parse(
    readFileSync(path.join(MIGRATIONS, 'meta', '_journal.json'), 'utf8')
  ) as { entries: { tag: string }[] };
  for (const { tag } of journal.entries) {
    await client.exec(
      readFileSync(path.join(MIGRATIONS, `${tag}.sql`), 'utf8').replaceAll(
        '--> statement-breakpoint',
        ''
      )
    );
  }
  state.db = drizzle(client);
}, 120_000);
afterAll(() => client.close());

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  await client.exec(
    'DELETE FROM creator_profiles; DELETE FROM users; DELETE FROM approval_queue_events; DELETE FROM approval_queue_items'
  );
  for (const [who, name] of [
    [ALMA, 'Alma Example'],
    [BRAM, 'Bram Example'],
  ] as const) {
    await client.query(
      `INSERT INTO users (id, name, user_status) VALUES ($1, $2, 'active')`,
      [who.userId, name]
    );
    await client.query(
      `INSERT INTO creator_profiles (id, user_id, creator_type, username, username_normalized)
       VALUES ($1, $2, 'artist', $3, $3)`,
      [who.profileId, who.userId, name.split(' ')[0]?.toLowerCase()]
    );
  }
  return () => vi.useRealTimers();
});

describe('results', () => {
  it.each(Object.entries(RESULT_CASES))(
    'reads %s from the evidence and stores it',
    async (result, over) => {
      await appendJovieWorkRecord(entry(over));
      const feed = await read(ALMA, 'include=record&range=90d');
      expect(feed.items[0]?.record?.result).toBe(result);
      expect(feed.results[result as 'win']).toBe(1);
    }
  );

  it.each([
    ['no before', { before: null }, 'cant_tell'],
    [
      'one baseline day',
      {
        winProof: { ...proof, beforeChecks: [wrong('05-02'), wrong('05-02')] },
      },
      'changed',
    ],
    [
      'a right try before',
      {
        winProof: {
          ...proof,
          beforeChecks: [
            wrong('05-02'),
            { ...wrong('05-03'), tries: [false, true, false] },
          ],
        },
      },
      'changed',
    ],
    [
      'a method written late',
      { winProof: { ...proof, methodWrittenAt: day('05-04') } },
      'changed',
    ],
    [
      'halves under two weeks apart',
      {
        winProof: {
          ...proof,
          split: { ...proof.split, secondHalfFixedAt: day('05-18') },
        },
      },
      'changed',
    ],
    [
      'no second check two weeks later',
      { winProof: { ...proof, afterChecks: [right('05-07'), right('05-20')] } },
      'changed',
    ],
    [
      'a wrong try after',
      {
        winProof: {
          ...proof,
          afterChecks: [
            right('05-07'),
            { ...right('05-21'), tries: [true, true, false] },
          ],
        },
      },
      'changed',
    ],
    [
      'an answer that quotes another page',
      {
        winProof: {
          ...proof,
          afterChecks: [
            right('05-07'),
            { ...right('05-21'), quotesFixedPage: false },
          ],
        },
      },
      'changed',
    ],
    [
      'a cause review before the last check',
      {
        winProof: {
          ...proof,
          nothingElseExplainsIt: {
            ...proof.nothingElseExplainsIt,
            checkedAt: day('05-20'),
          },
        },
      },
      'changed',
    ],
    [
      'no checks at all',
      { winProof: { ...proof, beforeChecks: [], afterChecks: [] } },
      'changed',
    ],
    ['a failed step', { stepStatus: 'failed', winProof: proof }, 'cant_tell'],
    [
      'proof that work ran, not what it did',
      {
        after: { ...measured(3, '05-21'), kind: 'execution' },
        winProof: proof,
      },
      'cant_tell',
    ],
    [
      'two different methods',
      {
        after: { ...measured(3, '05-21'), method: 'Another way' },
        winProof: proof,
      },
      'cant_tell',
    ],
  ] as [string, Partial<JovieWorkRecordInput>, string][])(
    'never calls %s a win',
    (_name, over, expected) => {
      expect(
        decideJovieWorkResult({ ...entry({ winProof: proof }), ...over }, NOW)
      ).toBe(expected);
    }
  );

  it('turns an overdue wait into cannot tell', async () => {
    await appendJovieWorkRecord(entry(RESULT_CASES.waiting));
    vi.setSystemTime(new Date('2026-07-15T12:00:00.000Z'));
    const feed = await read(ALMA, 'include=record&range=90d');
    expect(feed.results).toMatchObject({ waiting: 0, cant_tell: 1 });
  });

  it('refuses a result passed in by the caller', async () => {
    await expect(
      appendJovieWorkRecord({
        ...entry(),
        result: 'win',
      } as JovieWorkRecordInput)
    ).rejects.toThrow();
  });
});

it('returns only wins when asked, with how many ended every other way', async () => {
  for (const [result, over] of Object.entries(RESULT_CASES)) {
    await appendJovieWorkRecord(
      entry({ ...over, workItemId: `growth:${result}` })
    );
  }
  const feed = await read(ALMA, 'result=win&range=90d');
  expect(feed.items.map(item => item.id)).toEqual(['growth:win']);
  expect(feed.results).toEqual({
    win: 1,
    changed: 1,
    no_change: 1,
    worse: 1,
    waiting: 1,
    cant_tell: 1,
  });
});

it('keeps the old entry readable when it is corrected, and refuses edits', async () => {
  const first = await appendJovieWorkRecord(entry({ winProof: proof }));
  await appendJovieWorkRecord(entry({ why: 'Corrected reason.' }));
  await expect(
    client.query(`UPDATE jovie_work_records SET why = 'x' WHERE id = $1`, [
      first.id,
    ])
  ).rejects.toThrow('append only');
  await expect(
    client.query('DELETE FROM jovie_work_records WHERE id = $1', [first.id])
  ).rejects.toThrow('append only');

  const feed = await read(ALMA, 'include=record&range=90d');
  expect(feed.items).toHaveLength(1);
  expect(feed.items[0]?.record).toMatchObject({
    revision: 2,
    why: 'Corrected reason.',
    result: 'changed',
    earlier: [
      { revision: 1, why: 'The page named the wrong writer.', result: 'win' },
    ],
  });
  expect(feed.results).toMatchObject({ win: 0, changed: 1 });

  await client.query('DELETE FROM creator_profiles WHERE id = $1', [
    ALMA.profileId,
  ]);
  const left = await client.query('SELECT id FROM jovie_work_records');
  expect(left.rows).toEqual([]);
});

it('reads who said yes from the approval events and infers nothing', async () => {
  const yes = { decision: 'approve', decidedBy: ALMA.userId };
  const cases = {
    yes: await approval(ALMA, 1, yes),
    no: await approval(ALMA, 2, { ...yes, decision: 'reject' }),
    unnamed: await approval(ALMA, 3, { decision: 'approve', decidedBy: null }),
    'no-event': await approval(ALMA, 4, null),
    'by-default': await approval(ALMA, 5, { ...yes, decidedVia: 'default' }),
    'by-job': await approval(ALMA, 6, { ...yes, decidedBy: 'system:sync' }),
    foreign: await approval(BRAM, 7, { ...yes, decidedBy: BRAM.userId }),
    never: null,
  };
  for (const [key, approvalItemId] of Object.entries(cases)) {
    await appendJovieWorkRecord(
      entry({ workItemId: `growth:${key}`, approvalItemId })
    );
  }
  const feed = await read(ALMA, 'include=record&range=90d');
  const labels = Object.fromEntries(
    feed.items.map(item => [item.id.slice(7), item.record?.approval.label])
  );
  const none = 'No approval on record';
  expect(labels).toEqual({
    yes: 'Approved by Alma Example',
    no: 'Declined by Alma Example',
    unnamed: 'Approved',
    'no-event': none,
    'by-default': none,
    'by-job': none,
    foreign: none,
    never: none,
  });
  const events = await client.query('SELECT id FROM approval_queue_events');
  expect(events.rows).toHaveLength(6);
});

it('shows failed and blocked steps, and joins a record onto its feed item', async () => {
  await appendJovieWorkRecord(
    entry({ workItemId: 'growth:f', stepStatus: 'failed' })
  );
  await appendJovieWorkRecord(
    entry({ workItemId: 'growth:b', stepStatus: 'blocked' })
  );
  const run = '00000000-0000-4000-8000-0000000000e1';
  await client.query(
    `INSERT INTO retouch_jobs (id, user_id, status, source_asset_id, style_version, model, created_at)
     VALUES ($1, $2, 'completed', 'asset', '1', 'test', $3)`,
    [run, ALMA.userId, NOW]
  );
  await appendJovieWorkRecord(entry({ workItemId: `retouch:${run}` }));

  const feed = await read(ALMA, 'include=record&range=90d');
  const byId = new Map(feed.items.map(item => [item.id, item]));
  expect(byId.size).toBe(3);
  expect(byId.get('growth:f')).toMatchObject({
    phase: 'failed',
    statusLabel: 'Failed',
    record: { result: 'cant_tell' },
  });
  expect(byId.get('growth:b')).toMatchObject({ statusLabel: 'Blocked' });
  expect(byId.get(`retouch:${run}`)).toMatchObject({
    title: 'Profile retouch',
    record: { why: 'The page named the wrong writer.', result: 'changed' },
  });

  const plain = await read(ALMA, 'phase=completed&range=90d');
  expect(Object.keys(plain)).toEqual(['items']);
  expect(plain.items.map(item => item.id)).toEqual([`retouch:${run}`]);
  expect(plain.items[0]).not.toHaveProperty('record');
});

it('never shows one artist the record of another', async () => {
  await appendJovieWorkRecord(entry({ why: 'Only for Alma.' }));
  await appendJovieWorkRecord(
    entry({
      creatorProfileId: BRAM.profileId,
      why: 'Only for Bram.',
      after: measured(0, '05-21'),
    })
  );
  const alma = await read(ALMA, 'include=record&range=90d');
  const bram = await read(BRAM, 'include=record&range=90d');
  expect(alma.items.map(item => item.record?.why)).toEqual(['Only for Alma.']);
  expect(bram.items.map(item => item.record?.why)).toEqual(['Only for Bram.']);
  expect(alma.results).toMatchObject({ changed: 1, no_change: 0 });
  expect(bram.results).toMatchObject({ changed: 0, no_change: 1 });
  expect(alma.items[0]?.record?.earlier).toEqual([]);

  state.userId = BRAM.userId;
  state.profileId = BRAM.profileId;
  const crossed = await GET(
    new NextRequest(
      `https://example.com/api/dashboard/jovie-work/recent?include=record&profileId=${ALMA.profileId}`
    )
  );
  expect(crossed.status).toBe(409);

  await client.exec(`CREATE ROLE reader; GRANT SELECT, INSERT ON jovie_work_records TO reader;
    GRANT SELECT ON users, creator_profiles, user_profile_claims TO reader;`);
  await client.query(
    `INSERT INTO user_profile_claims (user_id, creator_profile_id, role) VALUES ($1, $2, 'owner')
     ON CONFLICT DO NOTHING`,
    [BRAM.userId, BRAM.profileId]
  );
  await client.exec(
    `SET ROLE reader; SET app.clerk_user_id = '${BRAM.userId}'`
  );
  try {
    const rows = await client.query<{ why: string }>(
      'SELECT why FROM jovie_work_records'
    );
    expect(rows.rows).toEqual([{ why: 'Only for Bram.' }]);
    await expect(
      client.query(
        `INSERT INTO jovie_work_records (creator_profile_id, work_item_id, revision, title, step_status, why, result)
         VALUES ($1, 'growth:x', 1, 'x', 'done', 'x', 'cant_tell')`,
        [BRAM.profileId]
      )
    ).rejects.toThrow('row-level security');
  } finally {
    await client.exec(
      'RESET ROLE; RESET app.clerk_user_id; DROP OWNED BY reader; DROP ROLE reader'
    );
  }
});
