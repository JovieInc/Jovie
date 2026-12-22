import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import { eq } from 'drizzle-orm';
import type { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';

/**
 * The session gives the route an app user id. The outcome test used to hand
 * the service a different id by hand, so it passed while every real request
 * answered "Profile not found". Start at the route, on real rows.
 */
const h = vi.hoisted(() => ({
  client: null as unknown as PGlite,
  db: null as unknown as ReturnType<typeof drizzle>,
  userId: '',
}));

vi.mock('@/lib/db', async () => {
  const pglite = await import('@electric-sql/pglite');
  const orm = await import('drizzle-orm/pglite');
  h.client = new pglite.PGlite();
  h.db = orm.drizzle(h.client);
  return { db: h.db };
});
vi.mock('@/lib/auth/cached', () => ({
  getOptionalAuth: async () => ({ userId: h.userId }),
}));
vi.mock('@/lib/flags/server', () => ({ getAppFlagValue: async () => true }));
vi.mock('@/lib/entitlements/server', () => ({
  getCurrentUserEntitlements: async () => ({ canGenerateAlbumArt: true }),
}));
vi.mock('@/lib/cache/releases', () => ({ invalidateReleaseCaches: vi.fn() }));
vi.mock('@/lib/error-tracking', () => ({ captureError: vi.fn() }));
vi.mock('@/app/api/images/artwork/upload/process', () => ({
  processArtworkBufferToSizes: async () => ({ '1000': Buffer.from('art') }),
}));
vi.mock('@/app/api/images/upload/lib', () => ({
  AVIF_MIME_TYPE: 'image/avif',
  getVercelBlobUploader: async () => null,
  withTimeout: (work: Promise<unknown>) => work,
}));
vi.mock('@/lib/services/album-art/storage', () => ({
  fetchAlbumArtManifest: async (input: { profileId: string }) => ({
    profileId: input.profileId,
  }),
  findManifestCandidate: (_manifest: unknown, id: string) => ({
    id,
    model: 'stub',
    styleId: 'stub',
    prompt: 'stub',
  }),
  fetchCandidateBuffer: async () => Buffer.from('art'),
}));

import { POST } from '@/app/api/chat/album-art/apply/route';
import { users } from '@/lib/db/schema/auth';
import { discogReleases } from '@/lib/db/schema/content';
import { creatorProfiles } from '@/lib/db/schema/profiles';

async function seedArtist(handle: string) {
  const [user] = await h.db
    .insert(users)
    .values({
      email: `${handle}@example.test`,
      userStatus: 'active',
      clerkId: `ba:${handle}`,
    })
    .returning({ id: users.id });
  const [profile] = await h.db
    .insert(creatorProfiles)
    .values({
      userId: user?.id,
      creatorType: 'artist',
      username: handle,
      usernameNormalized: handle,
    })
    .returning({ id: creatorProfiles.id });
  const [release] = await h.db
    .insert(discogReleases)
    .values({
      creatorProfileId: profile?.id ?? '',
      title: 'Night Bus',
      slug: 'night-bus',
      releaseType: 'single',
    })
    .returning({ id: discogReleases.id });
  if (!user || !profile || !release) throw new Error('seed failed');
  return { userId: user.id, profileId: profile.id, releaseId: release.id };
}

const apply = (artist: { profileId: string; releaseId: string }) =>
  POST(
    new Request('http://localhost/api/chat/album-art/apply', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        profileId: artist.profileId,
        releaseId: artist.releaseId,
        generationId: '11111111-1111-4111-8111-111111111111',
        candidateId: '22222222-2222-4222-8222-222222222222',
      }),
    })
  );
const readArtwork = async (id: string) =>
  (
    await h.db
      .select({ artworkUrl: discogReleases.artworkUrl })
      .from(discogReleases)
      .where(eq(discogReleases.id, id))
  )[0]?.artworkUrl;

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
  await h.client.exec('TRUNCATE users, creator_profiles CASCADE');
});

it('puts the chosen cover on the signed-in artist’s own release', async () => {
  const artist = await seedArtist('owner');
  h.userId = artist.userId;

  const response = await apply(artist);

  expect(response.status).toBe(200);
  expect(await readArtwork(artist.releaseId)).toContain(artist.releaseId);
});

it('never touches a release of another artist', async () => {
  const owner = await seedArtist('owner');
  const other = await seedArtist('other');
  h.userId = other.userId;

  expect((await apply(owner)).status).toBe(404);
  expect((await apply({ ...owner, profileId: other.profileId })).status).toBe(
    404
  );
  expect(await readArtwork(owner.releaseId)).toBeNull();
});
