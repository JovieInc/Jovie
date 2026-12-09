// @vitest-environment node
import { expect, it } from 'vitest';
import { discogReleases } from '@/lib/db/schema/content';
import { workIdentityClaims } from '@/lib/db/schema/work-access';
import {
  database,
  registerSharedWorksPglite,
  seedProfile,
} from '@/tests/helpers/shared-works-pglite';
import { unambiguousWorkClaimsStatement } from './unambiguous-work-claims';

registerSharedWorksPglite();

async function runBackfill(apply: boolean, profileId: string | null = null) {
  const statement = unambiguousWorkClaimsStatement(apply, profileId);
  const result = await database.$client.query(statement.sql, statement.params);
  return result.rows[0];
}

it('reports and binds missing identities idempotently without merging equal titles', async () => {
  const first = await seedProfile();
  const second = await seedProfile();
  const [release, other] = await database
    .insert(discogReleases)
    .values([
      {
        creatorProfileId: first.profileId,
        title: 'Same title',
        slug: 'same-title',
        upc: '00-602445123456',
        metadata: { spotifyId: ' Album1 ', appleMusicAlbumId: '12345' },
      },
      {
        creatorProfileId: second.profileId,
        title: 'Same title',
        slug: 'same-title',
        metadata: { spotifyId: 'Album2' },
      },
      {
        creatorProfileId: second.profileId,
        title: 'Deleted',
        slug: 'deleted',
        upc: '602445123456',
        deletedAt: new Date('2026-01-01T00:00:00.000Z'),
      },
    ])
    .returning({ id: discogReleases.id });

  await database.$client.exec('BEGIN READ ONLY');
  try {
    expect(await runBackfill(false, first.profileId)).toMatchObject({
      releases_to_claim: 1,
      claims_to_insert: 3,
      claims_inserted: 0,
      duplicate_releases_skipped: 0,
      sample: [
        { release_id: release.id, kind: 'apple_music_album', value: '12345' },
        { release_id: release.id, kind: 'spotify_album', value: 'Album1' },
        { release_id: release.id, kind: 'upc', value: '602445123456' },
      ],
    });
  } finally {
    await database.$client.exec('ROLLBACK');
  }
  expect(await database.select().from(workIdentityClaims)).toEqual([]);

  expect(await runBackfill(true)).toMatchObject({
    releases_to_claim: 2,
    claims_to_insert: 4,
    claims_inserted: 4,
  });
  expect(await database.select().from(workIdentityClaims)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        releaseId: release.id,
        ownerProfileId: first.profileId,
        boundAt: expect.any(Date),
      }),
      expect.objectContaining({
        releaseId: other.id,
        ownerProfileId: second.profileId,
        boundAt: expect.any(Date),
      }),
    ])
  );
  expect(await runBackfill(true)).toMatchObject({
    claims_to_insert: 0,
    claims_inserted: 0,
  });
});

it('leaves duplicate aliases and active reservations untouched even when scoped to one profile', async () => {
  const first = await seedProfile();
  const second = await seedProfile();
  await database.insert(discogReleases).values([
    {
      creatorProfileId: first.profileId,
      title: 'First copy',
      slug: 'first',
      upc: '602445123456',
      metadata: { spotifyId: 'Alias' },
    },
    {
      creatorProfileId: second.profileId,
      title: 'Other copy',
      slug: 'other',
      upc: '00602445123456',
    },
    {
      creatorProfileId: first.profileId,
      title: 'Reserved',
      slug: 'reserved',
      metadata: { spotifyId: 'Reserved', appleMusicAlbumId: '45678' },
    },
  ]);
  await database.insert(workIdentityClaims).values({
    kind: 'spotify_album',
    value: 'Reserved',
    ownerProfileId: second.profileId,
  });

  expect(await runBackfill(true, first.profileId)).toMatchObject({
    duplicate_releases_skipped: 1,
    releases_with_claim_conflicts: 1,
    claims_inserted: 0,
    sample: [],
  });
  expect(await database.select().from(workIdentityClaims)).toEqual([
    expect.objectContaining({ value: 'Reserved', releaseId: null }),
  ]);
  expect(await database.select().from(discogReleases)).toEqual(
    Array.from({ length: 3 }, () =>
      expect.objectContaining({ deletedAt: null })
    )
  );
});
