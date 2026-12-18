// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

const holder = vi.hoisted(() => ({ db: null as unknown }));
vi.mock('@/lib/db', () => ({
  get db() {
    return holder.db;
  },
}));

import { creatorProfiles } from '@/lib/db/schema/profiles';
import { getEntitlements } from '@/lib/entitlements/registry';
import {
  getReleaseEmailMonthlyUsage,
  PRO_RELEASE_EMAILS_PER_MONTH,
  releaseEmailPeriod,
  reserveIncludedReleaseEmail,
} from './quota';
import {
  getReleaseEmailAccess,
  paidFanSendGate,
  planIncludesReleaseEmails,
  RELEASE_EMAIL_CAP_REACHED,
  RELEASE_EMAIL_UPGRADE_REASON,
  releaseEmailSendOutcome,
} from './release-email-cap';

let client: PGlite;
let profileId: string;

// Real PostgreSQL with the production migrations; no production DB.
beforeAll(async () => {
  client = new PGlite();
  const dir = path.join(process.cwd(), 'drizzle', 'migrations');
  const journal = JSON.parse(
    readFileSync(path.join(dir, 'meta', '_journal.json'), 'utf8')
  ) as { entries: { tag: string }[] };
  for (const { tag } of journal.entries) {
    await client.exec(
      readFileSync(path.join(dir, `${tag}.sql`), 'utf8').replaceAll(
        '--> statement-breakpoint',
        ''
      )
    );
  }
  const database = drizzle(client);
  holder.db = database;
  const [profile] = await database
    .insert(creatorProfiles)
    .values({
      creatorType: 'artist',
      username: 'capartist',
      usernameNormalized: 'capartist',
    } as never)
    .returning({ id: creatorProfiles.id });
  profileId = profile!.id;
}, 120_000);

afterAll(async () => client?.close());

beforeEach(async () => {
  await client.exec('TRUNCATE release_email_monthly_usage');
});

const NOV = new Date('2026-11-28T12:00:00Z');
const DEC = new Date('2026-12-01T00:00:00Z');

const releaseSender = {
  creatorProfileId: '',
  displayName: 'Artist',
  emailType: 'release_notification' as const,
};

describe('release email monthly cap', () => {
  it('includes 5,000 fan release emails per artist per month', () => {
    expect(PRO_RELEASE_EMAILS_PER_MONTH).toBe(5_000);
  });

  it('keys the month in UTC', () => {
    expect(releaseEmailPeriod(new Date('2026-11-30T23:59:59Z'))).toBe(
      '2026-11'
    );
    expect(releaseEmailPeriod(DEC)).toBe('2026-12');
  });

  it('never reserves past the cap and counts every refused send as overage', async () => {
    const results = [];
    for (let i = 0; i < 5; i += 1) {
      results.push(await reserveIncludedReleaseEmail(profileId, NOV, 3));
    }
    expect(results).toEqual([
      { reserved: true, includedSent: 1 },
      { reserved: true, includedSent: 2 },
      { reserved: true, includedSent: 3 },
      { reserved: false, overageCount: 1 },
      { reserved: false, overageCount: 2 },
    ]);
    const { rows } = await client.query<{
      included_sent: number;
      overage_count: number;
    }>('SELECT included_sent, overage_count FROM release_email_monthly_usage');
    expect(rows).toEqual([{ included_sent: 3, overage_count: 2 }]);
  });

  it('holds the cap under concurrent reservations', async () => {
    const results = await Promise.all(
      Array.from({ length: 12 }, () =>
        reserveIncludedReleaseEmail(profileId, NOV, 5)
      )
    );
    expect(results.filter(r => r.reserved)).toHaveLength(5);
    expect(results.filter(r => !r.reserved)).toHaveLength(7);
    const usage = await getReleaseEmailMonthlyUsage(profileId, NOV);
    expect(usage.includedSent).toBe(5);
    expect(usage.overageCount).toBe(7);
  });

  it('starts a new allowance each calendar month', async () => {
    await reserveIncludedReleaseEmail(profileId, NOV, 1);
    expect(await reserveIncludedReleaseEmail(profileId, NOV, 1)).toEqual({
      reserved: false,
      overageCount: 1,
    });
    expect(await reserveIncludedReleaseEmail(profileId, DEC, 1)).toEqual({
      reserved: true,
      includedSent: 1,
    });
  });

  it('reports usage against the Pro cap', async () => {
    await reserveIncludedReleaseEmail(profileId, NOV);
    await reserveIncludedReleaseEmail(profileId, NOV);
    expect(await getReleaseEmailMonthlyUsage(profileId, NOV)).toEqual({
      periodMonth: '2026-11',
      cap: 5_000,
      includedSent: 2,
      remaining: 4_998,
      overageCount: 0,
    });
  });
});

describe('release email access', () => {
  const entry = (plan: 'free' | 'pro' | 'max' | 'trial', legacy = false) => ({
    plan,
    entitlements: {
      booleans: {
        canSendNotifications: plan === 'trial' || (legacy && plan !== 'free'),
      },
    },
  });

  it('gives Free a clear upgrade state, not an error', () => {
    expect(getReleaseEmailAccess(entry('free'))).toEqual({
      state: 'upgrade_required',
      requiredPlan: 'pro',
      message: RELEASE_EMAIL_UPGRADE_REASON,
    });
  });

  it('includes capped release emails with the current Pro offer and legacy Max', () => {
    for (const plan of ['pro', 'max'] as const) {
      expect(getReleaseEmailAccess(entry(plan))).toEqual({
        state: 'included',
        monthlyCap: 5_000,
      });
    }
  });

  it('includes release emails for legacy founding and growth subscribers (JOV-17481)', () => {
    expect(planIncludesReleaseEmails('founding')).toBe(true);
    expect(planIncludesReleaseEmails('growth')).toBe(true);
    expect(planIncludesReleaseEmails('free')).toBe(false);
    expect(planIncludesReleaseEmails('trial')).toBe(false);
  });

  it('keeps the trial on its lifetime allowance', () => {
    expect(getReleaseEmailAccess(entry('trial'))).toEqual({ state: 'trial' });
  });
});

describe('paidFanSendGate', () => {
  const pro = { booleans: { ...getEntitlements('pro').booleans } };
  const currentPro = {
    booleans: { ...pro.booleans, canSendNotifications: false },
  };
  const sender = () => ({ ...releaseSender, creatorProfileId: profileId });
  // The send path reads the clock for the month key; pin only Date.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOV });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('lets a current-offer Pro release email through by reserving the cap', async () => {
    expect(
      await paidFanSendGate(sender(), 'email', 'pro', currentPro)
    ).toBeNull();
    expect(
      (await getReleaseEmailMonthlyUsage(profileId, NOV)).includedSent
    ).toBe(1);
  });

  it('refuses at the cap with a skip, not an error', async () => {
    await client.query(
      `INSERT INTO release_email_monthly_usage (creator_profile_id, period_month, included_sent)
       VALUES ($1, $2, $3)`,
      [profileId, releaseEmailPeriod(NOV), PRO_RELEASE_EMAILS_PER_MONTH]
    );
    expect(await paidFanSendGate(sender(), 'email', 'pro', currentPro)).toEqual(
      { channel: 'email', status: 'skipped', detail: RELEASE_EMAIL_CAP_REACHED }
    );
  });

  it('does not open SMS or marketing sends to the current Pro offer', async () => {
    expect(
      await paidFanSendGate(sender(), 'sms', 'pro', currentPro)
    ).toBeUndefined();
    expect(
      await paidFanSendGate(
        { ...sender(), emailType: 'marketing' },
        'email',
        'pro',
        currentPro
      )
    ).toBeUndefined();
  });

  it('leaves Free and trial to the caller', async () => {
    const free = { booleans: getEntitlements('free').booleans };
    expect(
      await paidFanSendGate(sender(), 'email', 'free', free)
    ).toBeUndefined();
    expect(
      await paidFanSendGate(sender(), 'email', 'trial', pro)
    ).toBeUndefined();
  });
});

describe('releaseEmailSendOutcome', () => {
  const empty = { results: [], delivered: [], skipped: [], errors: [] };

  it('marks a delivered email sent', () => {
    expect(releaseEmailSendOutcome({ ...empty, delivered: ['email'] })).toEqual(
      { status: 'sent', error: null, result: 'sent' }
    );
  });

  it('cancels a send refused at the cap instead of failing it', () => {
    expect(
      releaseEmailSendOutcome({
        ...empty,
        skipped: [
          {
            channel: 'email',
            status: 'skipped',
            detail: RELEASE_EMAIL_CAP_REACHED,
          },
        ],
      })
    ).toEqual({
      status: 'cancelled',
      error: 'Monthly release email cap reached; counted as overage',
      result: 'skipped',
    });
  });

  it('keeps provider errors as failures', () => {
    expect(
      releaseEmailSendOutcome({
        ...empty,
        errors: [{ channel: 'email', status: 'error', error: 'boom' }],
      })
    ).toEqual({ status: 'failed', error: 'boom', result: 'failed' });
  });
});
