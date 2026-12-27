import { readFileSync } from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { NextRequest } from 'next/server';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import type { PendingClaimContext } from '@/lib/claim/types';
import type { DbOrTransaction } from '@/lib/db';

const pg = new PGlite();
const client = drizzle(pg);
let pending: PendingClaimContext | null = null;
vi.mock('@/lib/db', () => ({
  get db() {
    return client;
  },
}));
vi.mock('@/lib/auth/session', () => ({
  withDbSessionTx: (fn: (tx: DbOrTransaction) => Promise<unknown>) =>
    client.transaction(tx => fn(tx as unknown as DbOrTransaction)),
}));
vi.mock('@/lib/claim/context', () => ({
  writePendingClaimContext: async (context: PendingClaimContext) => {
    pending = context;
    return context;
  },
  applyPendingClaimCookie: (response: Response) => response,
  readPendingClaimContext: async () => pending,
}));
vi.mock('@/lib/rate-limit', () => ({
  getClientIP: () => '127.0.0.1',
  claimTokenAccessLimiter: { limit: async () => ({ success: true }) },
}));
vi.mock('@/lib/server-analytics', () => ({
  trackServerEventTx: async () => ({ ok: true }),
  trackServerEvent: async () => ({ ok: true }),
}));
vi.mock('@/lib/onboarding/catalog-import.server', () => ({
  savePrivateCatalog: vi.fn(),
  scheduleOnboardingCatalogImport: vi.fn(),
}));
vi.mock('@/lib/cache/profile', () => ({ invalidateProfileCache: vi.fn() }));
vi.mock('@/lib/claim/claim-verification-review.server', () => ({
  fileClaimVerificationCard: vi.fn(),
}));
const { materializeClaimedOnboardingProfile } = await import(
  '@/lib/onboarding/claim-profile'
);
const { getSpotifyProfileIdentityConflict } = await import(
  '@/lib/profile/spotify-profile-identity'
);
const { GET } = await import('@/app/claim/start/route');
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

it.each([620, 90000])(
  'finishes an unclaimed artist at %i followers without publishing or restarting setup',
  async followers => {
    pending = null;
    const userId = crypto.randomUUID(),
      conversationId = crypto.randomUUID(),
      profileId = crypto.randomUUID();
    const id = String(followers).padStart(22, '0');
    const artist = {
      id,
      name: 'Fictional Sun',
      url: 'https://open.spotify.com/artist/' + id,
      followers,
      genres: [],
    };
    const handle = 'sun' + followers;
    await pg.query(
      "INSERT INTO users(id,email,user_status) VALUES($1,$2,'active')",
      [userId, handle + '@offline.example']
    );
    await pg.query(
      "INSERT INTO creator_profiles(id,username,username_normalized,spotify_id,spotify_followers,is_claimed,is_public,creator_type) VALUES($1,$2,$2,$3,$4,false,true,'artist')",
      [profileId, 'old' + handle, id, followers]
    );
    expect(
      await getSpotifyProfileIdentityConflict(
        client as unknown as DbOrTransaction,
        id,
        null
      )
    ).toBe('unclaimed');
    const response = await GET(
      new NextRequest('https://offline.example/claim/start?spotify=' + id, {
        headers: { 'X-Jovie-Onboarding': 'music' },
      })
    );
    expect(response.status).toBe(204);
    expect(response.headers.get('location')).toBeNull();
    await pg.query(
      'INSERT INTO chat_conversations(id,user_id,session_id) VALUES($1,$2,$3)',
      [conversationId, userId, handle]
    );
    const events = [
      {
        toolName: 'confirmSpotifyArtist',
        output: {
          action: 'spotify_artist_confirmed',
          spotifyArtistId: id,
          artist,
        },
      },
      {
        toolName: 'checkHandle',
        output: { action: 'handle_confirmed', handle },
      },
    ].map(e => ({
      ...e,
      schemaVersion: 2,
      toolCallId: e.toolName,
      state: 'succeeded',
      uiHint: 'artifact',
    }));
    await pg.query(
      "INSERT INTO chat_messages(conversation_id,role,content,tool_calls) VALUES ($1,'assistant','',$2::jsonb)",
      [conversationId, JSON.stringify(events)]
    );
    const args = { userId, conversationId, ipAddress: null, userAgent: null };
    const result = await materializeClaimedOnboardingProfile(args);
    expect(result).toMatchObject({ handle, proofPending: true });
    const small = followers === 620;
    expect(result.profileId === profileId).toBe(small);
    const read = async () =>
      (
        await pg.query(
          'SELECT id,spotify_id,is_claimed,is_public,settings FROM creator_profiles WHERE user_id=$1',
          [userId]
        )
      ).rows;
    expect(await read()).toMatchObject([
      {
        id: result.profileId,
        spotify_id: small ? id : null,
        is_claimed: true,
        is_public: false,
        settings: {
          claimVerification: {
            status: 'pending_verification',
            proofOnly: true,
            spotifyArtistId: id,
          },
        },
      },
    ]);
    expect(
      (
        await pg.query(
          'SELECT id,user_id FROM creator_profiles WHERE spotify_id=$1',
          [id]
        )
      ).rows
    ).toEqual([{ id: profileId, user_id: small ? userId : null }]);
    expect((await materializeClaimedOnboardingProfile(args)).profileId).toBe(
      result.profileId
    );
  }
);
