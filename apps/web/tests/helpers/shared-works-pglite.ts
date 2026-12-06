import { readFileSync } from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, beforeEach, expect } from 'vitest';
import { users } from '@/lib/db/schema/auth';
import {
  artists,
  discogReleases,
  releaseArtists,
} from '@/lib/db/schema/content';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import {
  bindWorkIdentities,
  resolveIngestOwnership,
  type WorkIdentity,
} from '@/lib/works/shared-works.server';

/**
 * Shared-works eval fixture: real PostgreSQL (PGlite) with the production
 * migrations, plus seeds for the "Take Me Over" case (Tim, 2026-12-05): one
 * release credited to two artists, owned by whoever imported it first.
 */

let client: PGlite;
export let database: ReturnType<typeof drizzle>;
export const db = () => database as never;

/** First row of an insert's RETURNING, or a loud failure. */
function firstRow<T>(rows: T[]): T {
  const [row] = rows;
  if (row === undefined) throw new Error('insert returned no row');
  return row;
}

/** Registers the PGlite lifecycle for the calling test file. */
export function registerSharedWorksPglite() {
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
    database = drizzle(client);
  }, 180_000);

  afterAll(async () => client?.close());

  beforeEach(async () => {
    await client.exec(
      'TRUNCATE work_access_grants, work_identity_claims, release_artists, artists, discog_releases, creator_profiles, users CASCADE'
    );
  });
}

export const SPOTIFY_OWNER = '0wnerSpotifyArtist000';
export const SPOTIFY_ERICA = 'EricaSpotifyArtist000';
export const UPC = '00602445123456';
export const ALBUM = 'TakeMeOverAlbum0001';
export const IDS: WorkIdentity[] = [
  { kind: 'upc', value: UPC },
  { kind: 'spotify_album', value: ALBUM },
];

let seq = 0;
export async function seedProfile(
  options: { verifiedSpotifyId?: string; proofMethod?: string | null } = {}
) {
  seq += 1;
  const user = firstRow(
    await database
      .insert(users)
      .values({
        clerkId: `shared-${seq}`,
        email: `shared-${seq}@example.test`,
        userStatus: 'active',
      } as never)
      .returning({ id: users.id })
  );
  const settings = options.verifiedSpotifyId
    ? {
        claimVerification: {
          schema: 'jovie-claim-verification/v1',
          status: 'verified',
          spotifyArtistId: options.verifiedSpotifyId,
          artistName: 'Verified',
          reach: { signal: 'spotify_followers', value: 1, threshold: 50000 },
          requestedAt: '2026-12-01T00:00:00.000Z',
          paidAt: null,
          ...(options.proofMethod === null
            ? {}
            : { proofMethod: options.proofMethod ?? 'instagram_oauth' }),
        },
      }
    : {};
  const profile = firstRow(
    await database
      .insert(creatorProfiles)
      .values({
        userId: user.id,
        creatorType: 'artist',
        username: `shared${seq}`,
        usernameNormalized: `shared${seq}`,
        displayName: `Artist ${seq}`,
        settings,
      } as never)
      .returning({ id: creatorProfiles.id })
  );
  return { userId: user.id, profileId: profile.id };
}

export async function seedArtist(
  name: string,
  spotifyId: string,
  profileId: string | null
) {
  const row = firstRow(
    await database
      .insert(artists)
      .values({
        name,
        nameNormalized: name.toLowerCase(),
        spotifyId,
        creatorProfileId: profileId,
      } as never)
      .returning({ id: artists.id })
  );
  return row.id;
}

/** The owner's import: reserve, create release with credits, bind. */
export async function ownerImports(
  ownerProfileId: string,
  credits: { artistId: string; role: string }[],
  slug = 'take-me-over'
) {
  const outcome = await resolveIngestOwnership(db(), {
    profileId: ownerProfileId,
    identities: IDS,
  });
  expect(outcome.kind).toBe('create');
  const release = firstRow(
    await database
      .insert(discogReleases)
      .values({
        creatorProfileId: ownerProfileId,
        title: 'Take Me Over',
        slug,
        upc: UPC,
        metadata: { spotifyId: ALBUM },
      } as never)
      .returning({ id: discogReleases.id })
  );
  await database.insert(releaseArtists).values(
    credits.map((credit, position) => ({
      releaseId: release.id,
      artistId: credit.artistId,
      role: credit.role,
      position,
    })) as never
  );
  await bindWorkIdentities(db(), {
    ownerProfileId,
    releaseId: release.id,
    identities: IDS,
  });
  return release.id;
}

export async function releaseCount() {
  return (await database.select({ id: discogReleases.id }).from(discogReleases))
    .length;
}
