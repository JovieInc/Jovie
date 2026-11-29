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
import { detectSpotifyReleases } from './spotify-release-detection';

const { getEntitlements, importCatalog } = vi.hoisted(() => ({
  getEntitlements: vi.fn(),
  importCatalog: vi.fn(),
}));

const postgres = new PGlite();

vi.mock('@/lib/auth/session', () => ({}));
vi.mock('@/lib/db', () => ({
  get db() {
    return drizzle(postgres);
  },
}));
vi.mock('@/lib/entitlements/creator-plan', () => ({
  getBatchCreatorEntitlements: getEntitlements,
}));
vi.mock('./spotify-import', () => ({
  importReleasesFromSpotify: importCatalog,
}));

const NOW = new Date('2026-10-30T12:00:00Z');

async function addProfile(
  id: string,
  {
    spotifyId = id,
    lastAttempt = null,
    role = 'owner',
    subscription = 'confirmed',
  }: {
    spotifyId?: string | null;
    lastAttempt?: string | null;
    role?: string;
    subscription?: 'confirmed' | 'pending' | 'unsubscribed';
  } = {}
) {
  await postgres.query('INSERT INTO creator_profiles VALUES ($1, $2, $3)', [
    id,
    spotifyId,
    lastAttempt,
  ]);
  await postgres.query('INSERT INTO user_profile_claims VALUES ($1, $2)', [
    id,
    role,
  ]);
  await postgres.query(
    'INSERT INTO notification_subscriptions VALUES ($1, $2, $3)',
    [
      id,
      subscription === 'pending' ? null : NOW,
      subscription === 'unsubscribed' ? NOW : null,
    ]
  );
}

describe('Spotify release detection', () => {
  beforeAll(async () => {
    await postgres.exec(`
      CREATE TABLE creator_profiles (
        id text PRIMARY KEY,
        spotify_id text,
        spotify_release_sync_attempted_at timestamptz
      );
      CREATE TABLE user_profile_claims (creator_profile_id text, role text);
      CREATE TABLE notification_subscriptions (
        creator_profile_id text,
        confirmed_at timestamp,
        unsubscribed_at timestamp
      );
    `);
  });

  beforeEach(async () => {
    await postgres.exec(
      'TRUNCATE creator_profiles, user_profile_claims, notification_subscriptions'
    );
    importCatalog.mockReset().mockResolvedValue({ success: true, imported: 1 });
    getEntitlements.mockReset().mockImplementation(
      async (ids: string[]) =>
        new Map(
          ids.map(id => [
            id,
            {
              plan: id === 'free' ? 'free' : 'pro',
              entitlements: {
                booleans: { canSendNotifications: false },
              },
            },
          ])
        )
    );
  });

  afterAll(async () => {
    await postgres.close();
  });

  it('selects only entitled claimed profiles with Spotify and a confirmed, active subscriber', async () => {
    await addProfile('eligible', { lastAttempt: '2026-10-30T06:00:00Z' });
    await addProfile('too-recent', { lastAttempt: '2026-10-30T06:00:01Z' });
    await addProfile('no-spotify', { spotifyId: null });
    await addProfile('no-owner', { role: 'manager' });
    await addProfile('not-confirmed', { subscription: 'pending' });
    await addProfile('unsubscribed', { subscription: 'unsubscribed' });
    await addProfile('free');

    expect(await detectSpotifyReleases(NOW)).toEqual({
      attempted: 1,
      synced: 1,
      failed: 0,
      imported: 1,
    });
    expect(importCatalog).toHaveBeenCalledExactlyOnceWith(
      'eligible',
      'eligible',
      {
        releaseDateFrom: new Date('2026-10-27T12:00:00Z'),
        discoverLinks: false,
        signal: expect.any(AbortSignal),
      }
    );
    await detectSpotifyReleases(NOW);
    expect(importCatalog).toHaveBeenCalledOnce();
  });

  it('caps attempted profiles at four and polls never-synced and oldest profiles first', async () => {
    await addProfile('fifth', { lastAttempt: '2026-10-30T05:00:00Z' });
    await addProfile('fourth', { lastAttempt: '2026-10-29T05:00:00Z' });
    await addProfile('third', { lastAttempt: '2026-10-28T05:00:00Z' });
    await addProfile('second', { lastAttempt: '2026-10-27T05:00:00Z' });
    await addProfile('first');
    await addProfile('free');

    expect(await detectSpotifyReleases(NOW)).toMatchObject({ attempted: 4 });
    expect(importCatalog.mock.calls.map(([id]) => id)).toEqual([
      'first',
      'second',
      'third',
      'fourth',
    ]);
    await detectSpotifyReleases(NOW);
    expect(importCatalog.mock.calls.map(([id]) => id)).toEqual([
      'first',
      'second',
      'third',
      'fourth',
      'fifth',
    ]);
  });

  it('claims a profile once across overlapping runs and backs off a failed import', async () => {
    await addProfile('eligible');
    importCatalog.mockResolvedValueOnce({
      success: false,
      errors: ['Spotify unavailable'],
    });

    const results = await Promise.all([
      detectSpotifyReleases(NOW),
      detectSpotifyReleases(NOW),
    ]);
    expect(results.map(result => result.failed).sort()).toEqual([0, 1]);
    expect(importCatalog).toHaveBeenCalledOnce();

    expect(
      await detectSpotifyReleases(new Date('2026-10-30T17:59:59Z'))
    ).toMatchObject({ attempted: 0 });
    expect(
      await detectSpotifyReleases(new Date('2026-10-30T18:00:00Z'))
    ).toMatchObject({ synced: 1 });
  });
});
