import { describe, expect, it } from 'vitest';
import { discogReleases, releaseArtists } from '@/lib/db/schema/content';
import { workIdentityClaims } from '@/lib/db/schema/work-access';
import {
  database,
  db,
  IDS,
  ownerImports,
  registerSharedWorksPglite,
  releaseCount,
  SPOTIFY_ERICA,
  SPOTIFY_OWNER,
  seedArtist,
  seedProfile,
  UPC,
} from '@/tests/helpers/shared-works-pglite';
import {
  reserveWorkIdentities,
  resolveIngestOwnership,
  resolveWorkAccessRole,
  WORK_IDENTITY_RESERVATION_TTL_MS,
  type WorkIdentity,
} from './shared-works.server';

/**
 * Evals: a release exists on Jovie once, even when two credited artists
 * import it at the same moment (Tim, 2026-12-05).
 */
registerSharedWorksPglite();

describe('atomic ingest: a release exists once', () => {
  it.each<{ store: string; identities: WorkIdentity[] }>([
    { store: 'Spotify', identities: IDS },
    {
      store: 'Apple Music',
      identities: [
        { kind: 'upc', value: '602445123456' },
        { kind: 'apple_music_album', value: '1440000001' },
      ],
    },
  ])(
    'a second credited artist importing from $store shares the existing work',
    async ({ identities }) => {
      const owner = await seedProfile();
      const erica = await seedProfile();
      const ownerArtist = await seedArtist(
        'Owner',
        SPOTIFY_OWNER,
        owner.profileId
      );
      const ericaArtist = await seedArtist(
        'Erica',
        SPOTIFY_ERICA,
        erica.profileId
      );
      const releaseId = await ownerImports(owner.profileId, [
        { artistId: ownerArtist, role: 'main_artist' },
        { artistId: ericaArtist, role: 'main_artist' },
      ]);

      const outcome = await resolveIngestOwnership(db(), {
        profileId: erica.profileId,
        identities,
      });

      expect(outcome).toMatchObject({
        kind: 'shared',
        releaseId,
        decision: 'available',
      });
      expect(await releaseCount()).toBe(1);
      expect(
        await resolveWorkAccessRole(db(), {
          profileId: erica.profileId,
          releaseId,
        })
      ).toBeNull();
    }
  );

  it('two imports racing on the same work produce exactly one owner', async () => {
    const a = await seedProfile();
    const b = await seedProfile();
    const results = await Promise.all([
      reserveWorkIdentities(db(), {
        ownerProfileId: a.profileId,
        identities: IDS,
      }),
      reserveWorkIdentities(db(), {
        ownerProfileId: b.profileId,
        identities: IDS,
      }),
    ]);
    const winners = results.filter(r => r.status === 'ours');
    expect(winners).toHaveLength(1);
    const loser = results.find(r => r.status === 'owned_elsewhere');
    expect(loser).toMatchObject({ releaseId: null });
    const claims = await database.select().from(workIdentityClaims);
    expect(new Set(claims.map(c => c.ownerProfileId)).size).toBe(1);
  });

  it('the loser of a race sees in_flight until the winner binds, then shared', async () => {
    const owner = await seedProfile();
    const erica = await seedProfile();
    await reserveWorkIdentities(db(), {
      ownerProfileId: owner.profileId,
      identities: IDS,
    });
    expect(
      await resolveIngestOwnership(db(), {
        profileId: erica.profileId,
        identities: IDS,
      })
    ).toMatchObject({ kind: 'in_flight', ownerProfileId: owner.profileId });
    // The loser left no reservation behind that could block anyone.
    const claims = await database.select().from(workIdentityClaims);
    expect(claims.every(c => c.ownerProfileId === owner.profileId)).toBe(true);
  });

  it('an abandoned reservation is taken over after the TTL, not before', async () => {
    const crashed = await seedProfile();
    const next = await seedProfile();
    const t0 = new Date('2026-12-05T00:00:00Z');
    await reserveWorkIdentities(db(), {
      ownerProfileId: crashed.profileId,
      identities: IDS,
      now: t0,
    });
    const early = await reserveWorkIdentities(db(), {
      ownerProfileId: next.profileId,
      identities: IDS,
      now: new Date(t0.getTime() + 60_000),
    });
    expect(early.status).toBe('owned_elsewhere');
    const late = await reserveWorkIdentities(db(), {
      ownerProfileId: next.profileId,
      identities: IDS,
      now: new Date(t0.getTime() + WORK_IDENTITY_RESERVATION_TTL_MS + 1),
    });
    expect(late.status).toBe('ours');
  });

  it('a work already on Jovie from before claims existed is found by UPC', async () => {
    const owner = await seedProfile();
    const erica = await seedProfile();
    const ericaArtist = await seedArtist(
      'Erica',
      SPOTIFY_ERICA,
      erica.profileId
    );
    const [legacy] = await database
      .insert(discogReleases)
      .values({
        creatorProfileId: owner.profileId,
        title: 'Take Me Over',
        slug: 'take-me-over',
        upc: UPC,
      } as never)
      .returning({ id: discogReleases.id });
    await database.insert(releaseArtists).values({
      releaseId: legacy!.id,
      artistId: ericaArtist,
      role: 'featured_artist',
    } as never);

    const outcome = await resolveIngestOwnership(db(), {
      profileId: erica.profileId,
      identities: [{ kind: 'upc', value: UPC }],
    });
    expect(outcome).toMatchObject({
      kind: 'shared',
      releaseId: legacy!.id,
      decision: 'available',
    });
    expect(await releaseCount()).toBe(1);
  });

  it('re-import by the owner stays create (idempotent)', async () => {
    const owner = await seedProfile();
    const ownerArtist = await seedArtist(
      'Owner',
      SPOTIFY_OWNER,
      owner.profileId
    );
    await ownerImports(owner.profileId, [
      { artistId: ownerArtist, role: 'main_artist' },
    ]);
    expect(
      await resolveIngestOwnership(db(), {
        profileId: owner.profileId,
        identities: IDS,
      })
    ).toEqual({ kind: 'create' });
  });
});
