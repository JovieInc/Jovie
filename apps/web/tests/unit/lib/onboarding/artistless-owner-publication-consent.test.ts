import { readFileSync } from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import type { DbOrTransaction } from '@/lib/db';

const pg = new PGlite();
const client = drizzle(pg);
vi.mock('server-only', () => ({}));
vi.mock('@/lib/db', () => ({
  get db() {
    return client;
  },
}));
vi.mock('@/lib/db/legacy-transaction', () => ({
  runAtomicDbOperation: (fn: (tx: DbOrTransaction) => Promise<unknown>) =>
    client.transaction(tx => fn(tx as unknown as DbOrTransaction)),
}));
let authenticatedUserId: string | null = null;
let impersonator: string | undefined;
vi.mock('@/lib/auth/cached', () => ({
  getCachedAuth: async () => ({
    userId: authenticatedUserId,
    actorUserId: impersonator,
  }),
}));
vi.mock('@/lib/onboarding/session', () => ({
  getCurrentOnboardingSessionId: async () => 'hermetic-session',
  clearOnboardingSessionCookie: vi.fn(),
}));
vi.mock('@/lib/analytics/signup-replay.server', () => ({
  linkOnboardingSessionReplaysToUser: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/lib/auth/session', () => ({
  withDbSession: async (fn: (userId: string) => Promise<unknown>) =>
    fn(authenticatedUserId!),
  requireAuth: async () => {
    if (!authenticatedUserId) throw new Error('Unauthorized');
    return authenticatedUserId;
  },
  getDbUser: async (id: string) =>
    (
      await pg.query(
        'SELECT user_status AS "userStatus" FROM users WHERE id=$1',
        [id]
      )
    ).rows[0],
  withDbSessionTx: (fn: (tx: DbOrTransaction) => Promise<unknown>) =>
    client.transaction(tx => fn(tx as unknown as DbOrTransaction)),
}));
vi.mock('@/lib/waitlist/settings', () => ({
  isWaitlistGateEnabled: async () => true,
}));
vi.mock('@/lib/accounts/request-account-class.server', () => ({
  readRequestAccountClassHeader: async () => null,
}));
vi.mock('@/lib/analytics/signup-funnel.server', () => ({
  recordFunnelStep: vi.fn(),
}));
vi.mock('@/lib/acquisition/artist-offer-funnel.server', () => ({
  recordArtistOfferStage: vi.fn(),
}));
vi.mock('@/lib/tasks/chat-work-record', () => ({
  ensureChatWorkRecord: vi.fn(),
}));
vi.mock('@/lib/wallet/apple/profile-pass', () => ({
  refreshAppleWalletProfilePassForProfileId: vi.fn(),
}));
vi.mock('@/app/api/dashboard/profile/lib/response', async load => ({
  ...(await load<typeof import('@/app/api/dashboard/profile/lib/response')>()),
  finalizeProfileResponse: vi.fn(),
}));
vi.mock('@/lib/error-tracking', () => ({ captureError: vi.fn() }));
vi.mock('@/lib/cache/profile', () => ({ invalidateProfileCache: vi.fn() }));
vi.mock('@/lib/observability/revenue-spine', () => ({
  captureRevenueSpineFailure: vi.fn(),
}));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined }),
}));

beforeAll(async () => {
  const dir = path.join(process.cwd(), 'drizzle/migrations');
  const journal = JSON.parse(
    readFileSync(path.join(dir, 'meta/_journal.json'), 'utf8')
  ) as { entries: { tag: string }[] };
  for (const { tag } of journal.entries)
    await pg.exec(
      readFileSync(path.join(dir, `${tag}.sql`), 'utf8').replaceAll(
        '--> statement-breakpoint',
        ''
      )
    );
}, 120000);
afterAll(() => pg.close());
beforeEach(async () => {
  authenticatedUserId = null;
  impersonator = undefined;
  await pg.exec(
    'TRUNCATE users, ba_users, waitlist_entries, creator_profiles CASCADE'
  );
});

describe('ordinary artistless owner profile without a Publish action', () => {
  it.each([
    'private-before',
    'private-after',
    'unrelated',
    'unknown',
    'public',
    'withdrawn',
    'race',
    'approver',
    'spoof',
    'impersonation',
    'manager',
    'owner-publishes',
    'legacy',
  ])(
    'keeps the right public state through claim replay: %s',
    async scenario => {
      const { provisionAppUser } = await import('@/lib/auth/provision');
      const { materializeClaimedOnboardingProfile } = await import(
        '@/lib/onboarding/claim-profile'
      );
      const { readPublicCreatorVisibilityByUsername } = await import(
        '@/lib/profile/public-creator-visibility.server'
      );
      const { approveWaitlistEntryInTx } = await import(
        '@/lib/waitlist/approval'
      );
      const { POST: claim } = await import('@/app/api/onboarding/claim/route');
      const { PUT: edit } = await import('@/app/api/dashboard/profile/route');
      const handle = 'rehearsal-creator-017';
      const email = 'fixture@offline.example';
      const provider = 'hermetic-ordinary-account';
      const conversationId = '10000000-0000-4000-8000-000000000001';
      const admin = '20000000-0000-4000-8000-000000000001';
      await pg.query(
        'INSERT INTO ba_users(id,email,email_verified,name) VALUES($1,$2,true,$3)',
        [provider, email, 'Rehearsal']
      );
      const userId = await provisionAppUser({
        betterAuthUserId: provider,
        email,
        emailVerified: true,
      });
      expect(userId).toBeTruthy();
      if (!userId) throw new Error('no user');
      authenticatedUserId = userId;
      const {
        rows: [{ waitlist_entry_id: entry }],
      } = await pg.query<{ waitlist_entry_id: string }>(
        'SELECT waitlist_entry_id FROM users WHERE id=$1',
        [userId]
      );
      const lock = async () =>
        (
          await pg.query(
            'SELECT id,source,locked_at FROM price_locks WHERE user_id=$1',
            [userId]
          )
        ).rows;
      const signupLock = await lock();
      expect(signupLock).toEqual([
        expect.objectContaining({ source: 'signup' }),
      ]);
      await pg.query(
        "INSERT INTO chat_conversations(id,user_id,session_id) VALUES($1,$2,'hermetic-session')",
        [conversationId, userId]
      );
      const events = [
        {
          schemaVersion: 2,
          toolCallId: 'handle',
          toolName: 'checkHandle',
          state: 'succeeded',
          output: { action: 'check_handle', handle, available: true },
          uiHint: 'artifact',
        },
        {
          schemaVersion: 2,
          toolCallId: 'decision',
          toolName: 'proposeNextStep',
          state: 'succeeded',
          output: {
            action: 'propose_next_step',
            decision: { kind: 'waitlist' },
          },
          uiHint: 'artifact',
        },
      ];
      await pg.query(
        "INSERT INTO chat_messages(conversation_id,role,content,tool_calls) VALUES ($1,'assistant','',$2::jsonb)",
        [conversationId, JSON.stringify(events)]
      );
      const args = { userId, conversationId, ipAddress: null, userAgent: null };
      const reserved = await materializeClaimedOnboardingProfile({
        ...args,
        visibility: 'reserved',
        waitlistEntryId: entry,
      });
      expect(reserved.handle).toBe(handle);
      expect(await readPublicCreatorVisibilityByUsername(handle)).toBeNull();
      const write = (updates: Record<string, unknown>) =>
        edit(
          new Request('http://localhost/api/dashboard/profile', {
            method: 'PUT',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ profileId: reserved.profileId, updates }),
          })
        );
      if (scenario === 'private-before')
        expect(
          (await write({ isPublic: false, bio: 'Saved owner bio' })).status
        ).toBe(200);
      await pg.query(
        "INSERT INTO users(id,email,is_admin,user_status) VALUES($1,'reviewer@offline.example',true,'active')",
        [admin]
      );
      const approved = await client.transaction(tx =>
        approveWaitlistEntryInTx(tx as unknown as DbOrTransaction, entry, {
          actorType: 'admin',
          actorUserId: admin,
        })
      );
      expect(approved).toMatchObject({
        outcome: 'approved',
        profileId: reserved.profileId,
        userId,
      });
      expect(await readPublicCreatorVisibilityByUsername(handle)).toBeNull();
      expect(
        (
          await pg.query(
            'SELECT user_id,is_claimed,is_public,spotify_id FROM creator_profiles WHERE id=$1',
            [reserved.profileId]
          )
        ).rows
      ).toEqual([
        {
          user_id: userId,
          is_claimed: true,
          is_public: false,
          spotify_id: null,
        },
      ]);
      if (
        ['private-after', 'manager', 'owner-publishes', 'legacy'].includes(
          scenario
        )
      )
        expect(
          (await write({ isPublic: false, bio: 'Saved owner bio' })).status
        ).toBe(200);
      if (scenario === 'unrelated')
        expect((await write({ bio: 'Ordinary edit' })).status).toBe(200);
      if (
        scenario === 'public' ||
        scenario === 'withdrawn' ||
        scenario === 'owner-publishes'
      )
        expect((await write({ isPublic: true })).status).toBe(200);
      if (scenario === 'withdrawn')
        await pg.query(
          'UPDATE creator_profiles SET is_public=false WHERE id=$1',
          [reserved.profileId]
        );
      if (scenario === 'approver') {
        authenticatedUserId = admin;
        expect((await write({ isPublic: false })).status).toBe(404);
        authenticatedUserId = userId;
      }
      if (scenario === 'impersonation') {
        impersonator = admin;
        expect((await write({ isPublic: false })).status).toBe(403);
        impersonator = undefined;
      }
      if (scenario === 'manager') {
        await pg.query(
          "INSERT INTO user_profile_claims(user_id,creator_profile_id,role) VALUES($1,$3,'owner'),($2,$3,'manager')",
          [userId, admin, reserved.profileId]
        );
        authenticatedUserId = admin;
        expect((await write({ isPublic: true })).status).toBe(403);
        authenticatedUserId = userId;
      }
      if (scenario === 'legacy') {
        const { fetchExistingProfile, updateExistingProfile } = await import(
          '@/app/onboarding/actions/profile-setup'
        );
        const { updateCreatorProfile } = await import(
          '@/app/app/(shell)/dashboard/actions/creator-profile'
        );
        expect(
          (await updateCreatorProfile(reserved.profileId!, { isPublic: true }))
            .ownerPublicationChoice
        ).toBe(true);
        const oldProfile = await fetchExistingProfile(
          client as unknown as DbOrTransaction,
          userId
        );
        if (!oldProfile || oldProfile.ownerPublicationChoice !== true)
          throw new Error('missing published profile');
        expect(
          (await updateCreatorProfile(reserved.profileId!, { isPublic: false }))
            .ownerPublicationChoice
        ).toBe(false);
        await client.transaction(tx =>
          updateExistingProfile(
            tx as unknown as DbOrTransaction,
            oldProfile,
            handle,
            'Rehearsal',
            handle
          )
        );
        expect(await readPublicCreatorVisibilityByUsername(handle)).toBeNull();
      }
      if (scenario === 'spoof')
        expect((await write({ ownerPublicationChoice: false })).status).toBe(
          400
        );
      const replay = () =>
        claim(
          new Request('http://localhost/api/onboarding/claim', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: '{}',
          })
        );
      if (scenario === 'race') {
        const [r, w] = await Promise.all([
          replay(),
          write({ isPublic: false, bio: 'Saved owner bio' }),
        ]);
        expect(r.status).toBe(200);
        expect(w.status).toBe(200);
      }
      const response = await replay();
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        alreadyClaimed: true,
        profile: { profileId: reserved.profileId },
      });
      expect(await lock()).toEqual(signupLock);
      const privacy = [
        'private-before',
        'private-after',
        'race',
        'manager',
        'legacy',
      ].includes(scenario);
      const choice = privacy
        ? false
        : ['public', 'withdrawn', 'owner-publishes'].includes(scenario)
          ? true
          : null;
      const visible = await readPublicCreatorVisibilityByUsername(handle);
      if (privacy || scenario === 'withdrawn') expect(visible).toBeNull();
      else
        expect(visible).toMatchObject({
          id: reserved.profileId,
          isClaimed: true,
        });
      const [state] = (
        await pg.query<{ choice: boolean | null; bio: string | null }>(
          'SELECT owner_publication_choice AS choice,bio FROM creator_profiles WHERE id=$1',
          [reserved.profileId]
        )
      ).rows;
      expect(state.choice).toBe(choice);
      if (privacy) expect(state.bio).toBe('Saved owner bio');
    }
  );
});
