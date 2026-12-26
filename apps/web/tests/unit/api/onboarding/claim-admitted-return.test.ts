import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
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
 * The waitlist receipt uses up the browser session. Approval or payment comes
 * later, so an admitted artist returns with a finished interview and no cookie.
 *
 * Real PostgreSQL (PGlite) with the production migrations: whether they can
 * finish is decided by their rows, so the lookup runs against real ones.
 */
const h = vi.hoisted(() => ({
  client: null as unknown as PGlite,
  db: null as unknown as ReturnType<typeof drizzle>,
  userId: '',
  userStatus: 'waitlist_approved' as string,
  sessionId: null as string | null,
  proof: false,
  materialize: vi.fn(),
  activateTrial: vi.fn(),
  submitWaitlist: vi.fn(),
}));

vi.mock('@/lib/db', async () => {
  const pglite = await import('@electric-sql/pglite');
  const orm = await import('drizzle-orm/pglite');
  h.client = new pglite.PGlite();
  h.db = orm.drizzle(h.client);
  return { db: h.db };
});
vi.mock('@/lib/auth/cached', () => ({
  getCachedAuth: async () => ({ userId: h.userId, sessionId: 'ba-1' }),
  getCachedCurrentUser: async () => null,
}));
vi.mock('@/lib/auth/session', () => ({
  getDbUser: async () => ({ id: h.userId, userStatus: h.userStatus }),
}));
vi.mock('@/lib/onboarding/session', () => ({
  getCurrentOnboardingSessionId: async () => h.sessionId,
  clearOnboardingSessionCookie: vi.fn(),
}));
vi.mock('@/lib/onboarding/claim-profile', () => ({
  materializeClaimedOnboardingProfile: h.materialize,
}));
vi.mock('@/app/onboarding/actions/activate-trial', () => ({
  activateTrial: h.activateTrial,
}));
vi.mock('@/lib/waitlist/access-request', () => ({
  submitWaitlistAccessRequest: h.submitWaitlist,
}));
vi.mock('@/lib/waitlist/golden-path-admission.server', () => ({
  readGoldenPathTurnContext: async () => ({
    verdict: 'BLOCKED',
    holdReason: null,
  }),
  requiresProofBeforePublic: async () => h.proof,
}));

import { POST } from '@/app/api/onboarding/claim/route';
import { users } from '@/lib/db/schema/auth';
import { chatConversations, chatMessages } from '@/lib/db/schema/chat';
import { creatorProfiles } from '@/lib/db/schema/profiles';

/** An account whose anonymous interview reached `decision`. */
async function seedInterview(decision: string) {
  const [user] = await h.db
    .insert(users)
    .values({ email: 'artist@example.test', userStatus: 'waitlist_approved' })
    .returning({ id: users.id });
  h.userId = user?.id ?? '';
  const [conversation] = await h.db
    .insert(chatConversations)
    .values({ userId: h.userId, sessionId: 'sess-used' })
    .returning({ id: chatConversations.id });
  const conversationId = conversation?.id ?? '';
  await h.db.insert(chatMessages).values({
    conversationId,
    role: 'assistant',
    content: 'Done',
    toolCalls: [
      {
        schemaVersion: 2,
        toolCallId: 'decision-1',
        toolName: 'proposeNextStep',
        state: 'succeeded',
        input: {},
        output: {
          action: 'propose_next_step',
          decision: { kind: decision, rationale: 'controlled', score: 30 },
        },
        uiHint: 'artifact',
      },
    ],
  });
  return conversationId;
}

const finishOnboarding = () =>
  h.db.insert(creatorProfiles).values({
    userId: h.userId,
    creatorType: 'artist',
    username: 'artist',
    usernameNormalized: 'artist',
    displayName: 'Artist',
    onboardingCompletedAt: new Date(),
  });

const claim = async () => {
  const res = await POST(
    new Request('http://localhost/api/onboarding/claim', { method: 'POST' })
  );
  return { status: res.status, body: await res.json() };
};

describe('POST /api/onboarding/claim for an artist admitted after their receipt', () => {
  let conversationId = '';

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
    Object.assign(h, {
      userStatus: 'waitlist_approved',
      sessionId: null,
      proof: false,
    });
    h.submitWaitlist.mockReset();
    h.activateTrial.mockReset().mockResolvedValue(true);
    h.materialize.mockReset().mockResolvedValue({
      profileId: 'profile-1',
      handle: 'artist',
      status: 'created',
    });
    await h.client.exec(
      'TRUNCATE chat_messages, chat_conversations, creator_profiles, users CASCADE'
    );
    conversationId = await seedInterview('waitlist');
  });

  it.each([
    ['no session cookie', null],
    ['a used-up session cookie', 'sess-used'],
  ])('finishes sign-up with %s', async (_label, sessionId) => {
    h.sessionId = sessionId;

    const { status, body } = await claim();

    expect(status).toBe(200);
    expect(body).toMatchObject({
      alreadyClaimed: true,
      conversationId,
      readyForCheckout: true,
    });
    expect(h.materialize).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: h.userId,
        conversationId,
        visibility: 'unproven',
      })
    );
    expect(h.submitWaitlist).not.toHaveBeenCalled();
    // Pricing and the terms promise every new account this trial.
    expect(h.activateTrial).toHaveBeenCalledExactlyOnceWith(h.userId);
  });

  it('starts no trial when no account was opened', async () => {
    h.materialize.mockResolvedValue({
      profileId: null,
      handle: null,
      status: 'skipped',
    });

    await claim();

    expect(h.activateTrial).not.toHaveBeenCalled();
  });

  it('keeps the page private until an artist who needs proof has given it', async () => {
    h.materialize.mockResolvedValueOnce({
      profileId: 'profile-1',
      handle: 'artist',
      status: 'created',
      proofPending: true,
    });

    const { body } = await claim();

    expect(body).toMatchObject({ proofPending: true });
    expect(h.materialize).toHaveBeenCalledWith(
      expect.objectContaining({ visibility: 'unproven' })
    );
  });

  it.each([
    [
      'is still waiting',
      async () => Object.assign(h, { userStatus: 'waitlist_pending' }),
    ],
    ['is suspended', async () => Object.assign(h, { userStatus: 'suspended' })],
    ['already finished sign-up', finishOnboarding],
    [
      'never finished the interview',
      async () => {
        await h.client.exec('TRUNCATE users CASCADE');
        await seedInterview('needs_more_info');
      },
    ],
  ])('does nothing for an account that %s', async (_label, arrange) => {
    await arrange();

    await expect(claim()).resolves.toEqual({
      status: 200,
      body: { claimed: 0 },
    });
    expect(h.materialize).not.toHaveBeenCalled();
    expect(h.activateTrial).not.toHaveBeenCalled();
  });
});
