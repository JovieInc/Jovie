// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  it,
  vi,
} from 'vitest';
import { OFFER } from '@/lib/billing/offer/offer';
import type { DbOrTransaction } from '@/lib/db';
import { ingestionJobs } from '@/lib/db/schema/ingestion';

const { getSummerCard, sendStreamEmail, submitSummerCard } = vi.hoisted(() => ({
  getSummerCard: vi.fn(),
  sendStreamEmail: vi.fn(),
  submitSummerCard: vi.fn(),
}));
vi.mock('@/lib/ovie/summer-cards.server', () => ({
  getSummerCard,
  submitSummerCard,
}));
vi.mock('@/lib/email/gateway', () => ({ sendStreamEmail }));
vi.mock('@/lib/recovery/email', () => ({
  buildUnsubscribeUrl: () =>
    'https://jov.ie/api/unsubscribe/recovery?token=preview',
}));

import {
  enqueueDueTrialReminders,
  processTrialReminder,
} from './trial-reminder';

const database = new PGlite();
const db = drizzle(database);
const conn = db as unknown as DbOrTransaction;
const start = new Date('2026-11-01T10:00:00.000Z');
const day = (offset: number) =>
  new Date(start.getTime() + offset * 24 * 60 * 60 * 1000);
const userId = 'da6514bd-c2cd-4b29-898d-95062d89af8c';

// PGlite initializes a local PostgreSQL WASM instance before the cases run.
beforeAll(async () => {
  await database.exec(`
    CREATE TABLE users (
      id uuid PRIMARY KEY, plan text, user_status text, is_pro boolean, email text,
      trial_started_at timestamp, trial_ends_at timestamp, trial_converted_at timestamp,
      deleted_at timestamp, outbound_suppressed_at timestamp
    );
    CREATE TABLE ingestion_jobs (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), job_type text NOT NULL,
      payload jsonb NOT NULL, status text DEFAULT 'pending', error text,
      attempts integer DEFAULT 0, run_at timestamp NOT NULL,
      priority integer DEFAULT 0, max_attempts integer DEFAULT 3,
      next_run_at timestamp, dedup_key text UNIQUE, created_at timestamp DEFAULT now(),
      updated_at timestamp DEFAULT now()
    );
  `);
}, 15_000);

beforeEach(async () => {
  getSummerCard.mockResolvedValue({
    kind: 'outbound',
    status: 'approved',
    resolution: 'founder',
  });
  sendStreamEmail.mockResolvedValue({ status: 'sent' });
  await database.exec('TRUNCATE users, ingestion_jobs');
  await database.query(
    `INSERT INTO users (id, plan, user_status, email, trial_started_at, trial_ends_at)
     VALUES ($1, 'trial', 'active', 'trial@example.test', $2, $3)`,
    [userId, start.toISOString(), day(OFFER.trial.days).toISOString()]
  );
});

afterEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

afterAll(() => database.close());

it('queues exactly one email for each due reminder day across repeated runs', async () => {
  for (const [offset, expected] of [
    [9, 0],
    [10, 1],
    [10, 0],
    [11, 0],
    [13, 1],
    [13, 0],
    [14, 0],
  ]) {
    await expect(enqueueDueTrialReminders(conn, day(offset))).resolves.toEqual({
      queued: expected,
    });
  }
  const jobs = await db
    .select()
    .from(ingestionJobs)
    .orderBy(ingestionJobs.runAt);
  expect(jobs.map(job => job.payload)).toEqual(
    OFFER.trial.reminderDays.map(day => ({ userId, day }))
  );
  expect(sendStreamEmail).not.toHaveBeenCalled();
});

it.each([
  null,
  { kind: 'outbound', status: 'pending' },
  { kind: 'outbound', status: 'approved', resolution: 'default' },
])(
  'queues and sends nothing without explicit founder approval (%j)',
  async card => {
    getSummerCard.mockResolvedValue(card);
    await expect(enqueueDueTrialReminders(conn, day(10))).resolves.toEqual({
      queued: 0,
    });
    await processTrialReminder(conn, { userId, day: 10 });
    expect(sendStreamEmail).not.toHaveBeenCalled();
  }
);

it('files the production outbound card without queuing a send', async () => {
  vi.stubEnv('VERCEL_ENV', 'production');
  getSummerCard.mockResolvedValue(null);
  submitSummerCard.mockResolvedValue({ outcome: 'created' });

  await expect(enqueueDueTrialReminders(conn, day(10))).resolves.toEqual({
    queued: 0,
  });
  expect(submitSummerCard).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      idempotencyKey: 'jov-16047-trial-reminders-v1',
      kind: 'outbound',
      defaultDecision: 'none',
      evidence: [expect.stringContaining('JOV-16047')],
    })
  );
  expect(sendStreamEmail).not.toHaveBeenCalled();
});

it.each(OFFER.trial.reminderDays)(
  'sends the offer email for day %s and skips a paid upgrade',
  async offset => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(day(offset));
    vi.stubEnv('LEGAL_MAILING_ADDRESS', '123 Preview Street');
    await processTrialReminder(conn, { userId, day: offset });
    expect(sendStreamEmail).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        to: 'trial@example.test',
        stream: 'lifecycle',
        approval: { cardId: expect.stringMatching(/^sc_/) },
        idempotencyKey: `send_trial_reminder:${userId}:${offset}`,
        text: expect.stringContaining(
          'The trial returns to Free unless you upgrade.'
        ),
        headers: expect.objectContaining({
          'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
        }),
      })
    );

    await database.exec("UPDATE users SET plan = 'pro'");
    await processTrialReminder(conn, { userId, day: offset });
    expect(sendStreamEmail).toHaveBeenCalledTimes(1);
  }
);
