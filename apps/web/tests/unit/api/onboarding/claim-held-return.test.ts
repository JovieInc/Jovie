import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import { eq } from 'drizzle-orm';
import type { drizzle } from 'drizzle-orm/pglite';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

/**
 * An artist our own checks held comes back once the checks are green. Real
 * PostgreSQL (PGlite) with the production migrations: the hold, the daily slot
 * and the account status live in four tables that have to agree.
 */
const h = vi.hoisted(() => ({
  client: null as unknown as PGlite,
  db: null as unknown as ReturnType<typeof drizzle>,
  userId: '',
  decision: { admit: false, reason: 'hold_golden_path_not_green' },
  undecided: false,
  materialize: vi.fn(),
  activateTrial: vi.fn(),
}));

vi.mock('@/lib/db', async () => {
  const pglite = await import('@electric-sql/pglite');
  const orm = await import('drizzle-orm/pglite');
  h.client = new pglite.PGlite();
  h.db = orm.drizzle(h.client);
  return { db: h.db };
});
vi.mock('@/lib/ingestion/session', () => ({
  withSystemIngestionSession: (run: (tx: unknown) => Promise<unknown>) =>
    h.db.transaction(tx => run(tx)),
}));
vi.mock('@/lib/auth/cached', () => ({
  getCachedAuth: async () => ({ userId: h.userId, sessionId: 'ba-1' }),
  getCachedCurrentUser: async () => ({
    fullName: 'Test Artist',
    primaryEmailAddress: { emailAddress: 'artist@example.test' },
  }),
}));
vi.mock('@/lib/onboarding/claim-profile', () => ({
  materializeClaimedOnboardingProfile: h.materialize,
}));
vi.mock('@/app/onboarding/actions/activate-trial', () => ({
  activateTrial: h.activateTrial,
}));
// Reads on its own connection, which PGlite's single connection cannot serve
// while the decision's transaction is open.
vi.mock('@/lib/waitlist/support-load.server', () => ({
  readSupportLoadCapacity: async (settings: {
    autoAcceptDailyLimit: number;
    autoAcceptedToday: number;
  }) => ({
    band: 'open',
    dailyLimit: settings.autoAcceptDailyLimit,
    remaining: settings.autoAcceptDailyLimit - settings.autoAcceptedToday,
  }),
}));
vi.mock('@/lib/waitlist/golden-path-admission.server', () => ({
  readGoldenPathTurnContext: async () => {
    if (h.undecided) throw new AdmissionUndecidedError();
    return {
      verdict: h.decision.admit ? 'ELIGIBLE' : 'BLOCKED',
      holdReason: null,
    };
  },
  requiresProofBeforePublic: async () => true,
}));
vi.mock('@/lib/waitlist/admission-evidence.server', () => ({
  holdStaleGoldenPathAdmission: async (decision: unknown) => decision,
}));

import { POST } from '@/app/api/onboarding/claim/route';
import { users } from '@/lib/db/schema/auth';
import { chatConversations, chatMessages } from '@/lib/db/schema/chat';
import { ingestionJobs } from '@/lib/db/schema/ingestion';
import {
  waitlistAuditLogs,
  waitlistEntries,
  waitlistSettings,
} from '@/lib/db/schema/waitlist';
import { AdmissionUndecidedError } from '@/lib/waitlist/golden-path-admission';
import { instantAccessDecisionMessageRows } from './claim-message-rows';

const GREEN = { admit: true, reason: 'admit_resolved_artist' };

const claim = async () => {
  const res = await POST(
    new Request('http://localhost/api/onboarding/claim', { method: 'POST' })
  );
  return { status: res.status, body: await res.json() };
};
const readUser = async () =>
  (await h.db.select().from(users).where(eq(users.id, h.userId)))[0];
const readEntry = async () => (await h.db.select().from(waitlistEntries))[0];
const usedSlots = async () =>
  (await h.db.select().from(waitlistSettings))[0]?.autoAcceptedToday;

/** An artist on the waitlist whose recorded decision was `hold`. */
async function seedHeldArtist(hold: string | null) {
  const [entry] = await h.db
    .insert(waitlistEntries)
    .values({
      email: 'artist@example.test',
      emailNormalized: 'artist@example.test',
      fullName: 'Test Artist',
      primarySocialUrl: 'https://open.spotify.com/artist/artist-1',
      primarySocialPlatform: 'spotify',
      primarySocialUrlNormalized: 'https://open.spotify.com/artist/artist-1',
      source: 'onboarding_chat_claim',
      status: 'waitlisted',
      // What a second visit leaves behind on the entry itself.
      statusReason: 'already_waitlisted',
    })
    .returning({ id: waitlistEntries.id });
  const [user] = await h.db
    .insert(users)
    .values({
      email: 'artist@example.test',
      userStatus: 'waitlist_pending',
      waitlistEntryId: entry?.id,
    })
    .returning({ id: users.id });
  if (!entry || !user) throw new Error('seed failed');
  h.userId = user.id;
  await h.db.insert(waitlistAuditLogs).values({
    waitlistEntryId: entry.id,
    toStatus: 'waitlisted',
    actorType: 'system',
    reason: 'waitlist_gate_enabled',
    metadata: hold ? { goldenPathHold: hold } : {},
  });
  const [conversation] = await h.db
    .insert(chatConversations)
    .values({ userId: user.id, sessionId: 'sess-used' })
    .returning({ id: chatConversations.id });
  await h.db.insert(chatMessages).values(
    instantAccessDecisionMessageRows().map(row => ({
      conversationId: conversation?.id ?? '',
      role: 'assistant' as const,
      content: 'Done',
      toolCalls: row.toolCalls,
    }))
  );
}

async function expectStillHeld() {
  expect((await readUser())?.userStatus).toBe('waitlist_pending');
  expect((await readEntry())?.status).toBe('waitlisted');
  expect(h.activateTrial).not.toHaveBeenCalled();
  await expectNoEmailQueued();
}

async function expectNoEmailQueued() {
  const jobs = await h.db.select().from(ingestionJobs);
  expect(jobs.filter(job => job.jobType === 'send_waitlist_email')).toEqual([]);
}

describe('POST /api/onboarding/claim for an artist our own checks held', () => {
  beforeAll(async () => {
    const dir = path.join(process.cwd(), 'drizzle', 'migrations');
    const journal = JSON.parse(
      readFileSync(path.join(dir, 'meta', '_journal.json'), 'utf8')
    ) as { entries: { tag: string }[] };
    for (const { tag } of journal.entries) {
      await h.client.exec(
        readFileSync(path.join(dir, `${tag}.sql`), 'utf8').replaceAll(
          '--> statement-breakpoint',
          ''
        )
      );
    }
  }, 180_000);
  afterAll(async () => h.client.close());
  beforeEach(async () => {
    Object.assign(h, { decision: GREEN, undecided: false });
    h.activateTrial.mockReset().mockResolvedValue(true);
    h.materialize.mockReset().mockResolvedValue({
      profileId: 'profile-1',
      handle: 'artist',
      status: 'created',
    });
    await h.client.exec(
      'TRUNCATE waitlist_audit_logs, chat_messages, chat_conversations, creator_profiles, ingestion_jobs, users, waitlist_entries, waitlist_settings CASCADE'
    );
    await h.db.insert(waitlistSettings).values({
      id: 1,
      gateEnabled: true,
      autoAcceptEnabled: true,
      autoAcceptDailyLimit: 10,
      autoAcceptedToday: 0,
      autoAcceptResetsAt: new Date(Date.now() + 86_400_000),
    });
  });

  const returnable = [
    'hold_golden_path_not_green',
    'hold_learnings_unavailable',
    'hold_capacity_full',
    'hold_outranked',
    'hold_auto_accept_disabled',
    'hold_open_learnings',
    'hold_support_load',
  ] as const;

  it.each(returnable)('resumes setup without a chat after %s', async hold => {
    await seedHeldArtist(hold);
    await h.db.delete(chatConversations);
    expect((await claim()).body).toEqual({ claimed: 0, heldAction: 'resume' });
    await expectStillHeld();
    expect(await usedSlots()).toBe(0);
    expect(h.materialize).not.toHaveBeenCalled();
  });

  it('keeps the opening time for a full day even without a chat', async () => {
    await seedHeldArtist('hold_capacity_full');
    await h.db.delete(chatConversations);
    await h.db.update(waitlistSettings).set({ autoAcceptedToday: 10 });
    expect((await claim()).body).toEqual({ claimed: 0 });
    await expectStillHeld();
  });

  it('resumes an unfinished interview without a terminal decision', async () => {
    await seedHeldArtist('hold_outranked');
    await h.db.delete(chatMessages);
    expect((await claim()).body).toEqual({ claimed: 0, heldAction: 'resume' });
    await expectStillHeld();
  });

  it.each(returnable)(
    'admits them on return after %s, using one daily slot',
    async hold => {
      await seedHeldArtist(hold);

      const { status, body } = await claim();

      expect(status).toBe(200);
      expect(body).toMatchObject({ readyForCheckout: true });
      expect((await readUser())?.userStatus).toBe('waitlist_approved');
      expect((await readEntry())?.status).toBe('approved');
      expect(await usedSlots()).toBe(1);
      expect(h.activateTrial).toHaveBeenCalledExactlyOnceWith(h.userId);
      const log = await h.db.select().from(waitlistAuditLogs);
      expect(log.map(row => row.toStatus).sort()).toEqual([
        'approved',
        'waitlisted',
      ]);
      await expectNoEmailQueued();
    }
  );

  it('keeps them held while the checks are still red, then admits them', async () => {
    await seedHeldArtist('hold_golden_path_not_green');
    h.decision = { admit: false, reason: 'hold_golden_path_not_green' };

    expect((await claim()).body).toEqual({ claimed: 0 });
    await expectStillHeld();

    h.decision = GREEN;
    expect((await claim()).body).toMatchObject({ readyForCheckout: true });
  });

  it('asks the page to retry when the checks give no answer', async () => {
    await seedHeldArtist('hold_golden_path_not_green');
    h.undecided = true;

    expect((await claim()).body).toMatchObject({ admissionPending: true });
    await expectStillHeld();
  });

  it('does not pass the daily limit', async () => {
    await seedHeldArtist('hold_golden_path_not_green');
    await h.db.update(waitlistSettings).set({ autoAcceptedToday: 10 });

    expect((await claim()).body).toEqual({ claimed: 0 });
    await expectStillHeld();
    expect(await usedSlots()).toBe(10);
  });

  it('keeps an artist held for a full day waiting until places open again', async () => {
    await seedHeldArtist('hold_capacity_full');
    await h.db.update(waitlistSettings).set({ autoAcceptedToday: 10 });

    expect((await claim()).body).toEqual({ claimed: 0 });
    await expectStillHeld();

    await h.db
      .update(waitlistSettings)
      .set({ autoAcceptResetsAt: new Date(Date.now() - 1000) });
    expect((await claim()).body).toMatchObject({ readyForCheckout: true });
    expect(await usedSlots()).toBe(1);
  });

  it.each([
    'hold_high_profile_needs_verification',
    'hold_identity_unresolved',
    'hold_reach_unknown',
    'unknown',
    null,
  ])('does not reconsider an artist held for %s', async hold => {
    await seedHeldArtist(hold);

    expect((await claim()).body).toEqual({ claimed: 0, heldAction: 'support' });
    await expectStillHeld();
    expect(await usedSlots()).toBe(0);
  });
});
