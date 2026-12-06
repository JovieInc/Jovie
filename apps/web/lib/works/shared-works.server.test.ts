// @vitest-environment node
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { discogReleases } from '@/lib/db/schema/content';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { workAccessGrants } from '@/lib/db/schema/work-access';
import {
  database,
  db,
  IDS,
  ownerImports,
  registerSharedWorksPglite,
  SPOTIFY_ERICA,
  SPOTIFY_OWNER,
  seedArtist,
  seedProfile,
} from '@/tests/helpers/shared-works-pglite';
import {
  decideWorkAccessRequest,
  listPendingAccessRequestsForOwner,
  listSharedWorksForProfile,
  requestWorkAccess,
  resolveIngestOwnership,
  resolveWorkAccessRole,
} from './shared-works.server';

/**
 * Evals: a second credited artist sees the work faded with "Request access?";
 * owner approval or verified proof grants access; access never leaks the
 * owner's other data (Tim, 2026-12-05).
 */
registerSharedWorksPglite();

describe('request and approve', () => {
  async function setup() {
    const owner = await seedProfile();
    const erica = await seedProfile();
    const stranger = await seedProfile();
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
      { artistId: ericaArtist, role: 'featured_artist' },
    ]);
    await resolveIngestOwnership(db(), {
      profileId: erica.profileId,
      identities: IDS,
    });
    return { owner, erica, stranger, releaseId };
  }

  it('request -> pending -> owner approves -> collaborator', async () => {
    const { owner, erica, releaseId } = await setup();
    const pending = await requestWorkAccess(db(), {
      granteeProfileId: erica.profileId,
      releaseId,
      requestedByUserId: erica.userId,
    });
    expect(pending?.status).toBe('pending');

    const inbox = await listPendingAccessRequestsForOwner(
      db(),
      owner.profileId
    );
    expect(inbox).toHaveLength(1);
    expect(inbox[0]).toMatchObject({
      releaseTitle: 'Take Me Over',
      creditedAs: 'Erica',
    });

    const approved = await decideWorkAccessRequest(db(), {
      grantId: pending!.id,
      ownerProfileId: owner.profileId,
      decidedByUserId: owner.userId,
      decision: 'approve',
    });
    expect(approved).toMatchObject({
      status: 'granted',
      source: 'owner_approved',
    });
    expect(
      await resolveWorkAccessRole(db(), {
        profileId: erica.profileId,
        releaseId,
      })
    ).toBe('collaborator');
    // Replay / double-click changes nothing.
    expect(
      await decideWorkAccessRequest(db(), {
        grantId: pending!.id,
        ownerProfileId: owner.profileId,
        decidedByUserId: owner.userId,
        decision: 'approve',
      })
    ).toBeNull();
  });

  it('only the owner can decide; the requester cannot approve themselves', async () => {
    const { erica, stranger, releaseId } = await setup();
    const pending = await requestWorkAccess(db(), {
      granteeProfileId: erica.profileId,
      releaseId,
      requestedByUserId: erica.userId,
    });
    for (const actor of [erica, stranger]) {
      expect(
        await decideWorkAccessRequest(db(), {
          grantId: pending!.id,
          ownerProfileId: actor.profileId,
          decidedByUserId: actor.userId,
          decision: 'approve',
        })
      ).toBeNull();
    }
    expect(
      await resolveWorkAccessRole(db(), {
        profileId: erica.profileId,
        releaseId,
      })
    ).toBeNull();
  });

  it('deny stands; a denied artist cannot re-request into pending', async () => {
    const { owner, erica, releaseId } = await setup();
    const pending = await requestWorkAccess(db(), {
      granteeProfileId: erica.profileId,
      releaseId,
      requestedByUserId: erica.userId,
    });
    await decideWorkAccessRequest(db(), {
      grantId: pending!.id,
      ownerProfileId: owner.profileId,
      decidedByUserId: owner.userId,
      decision: 'deny',
    });
    const again = await requestWorkAccess(db(), {
      granteeProfileId: erica.profileId,
      releaseId,
      requestedByUserId: erica.userId,
    });
    expect(again?.status).toBe('denied');
  });

  it('owner can revoke a grant', async () => {
    const { owner, erica, releaseId } = await setup();
    const pending = await requestWorkAccess(db(), {
      granteeProfileId: erica.profileId,
      releaseId,
      requestedByUserId: erica.userId,
    });
    const granted = await decideWorkAccessRequest(db(), {
      grantId: pending!.id,
      ownerProfileId: owner.profileId,
      decidedByUserId: owner.userId,
      decision: 'approve',
    });
    await decideWorkAccessRequest(db(), {
      grantId: granted!.id,
      ownerProfileId: owner.profileId,
      decidedByUserId: owner.userId,
      decision: 'revoke',
    });
    expect(
      await resolveWorkAccessRole(db(), {
        profileId: erica.profileId,
        releaseId,
      })
    ).toBeNull();
  });

  it('an uncredited profile cannot request access', async () => {
    const { stranger, releaseId } = await setup();
    expect(
      await requestWorkAccess(db(), {
        granteeProfileId: stranger.profileId,
        releaseId,
        requestedByUserId: stranger.userId,
      })
    ).toBeNull();
    const grants = await database
      .select()
      .from(workAccessGrants)
      .where(eq(workAccessGrants.granteeProfileId, stranger.profileId));
    expect(grants).toHaveLength(0);
  });
});

describe('verified auto-grant', () => {
  it('a verified credited artist gets access at import, no owner step', async () => {
    const owner = await seedProfile();
    // Erica proved her Spotify identity; her registry row is unbound.
    const erica = await seedProfile({ verifiedSpotifyId: SPOTIFY_ERICA });
    const ownerArtist = await seedArtist(
      'Owner',
      SPOTIFY_OWNER,
      owner.profileId
    );
    const ericaArtist = await seedArtist('Erica', SPOTIFY_ERICA, null);
    const releaseId = await ownerImports(owner.profileId, [
      { artistId: ownerArtist, role: 'main_artist' },
      { artistId: ericaArtist, role: 'main_artist' },
    ]);
    const outcome = await resolveIngestOwnership(db(), {
      profileId: erica.profileId,
      identities: IDS,
    });
    expect(outcome).toMatchObject({ kind: 'shared', decision: 'grant' });
    expect(outcome.kind === 'shared' && outcome.grant?.source).toBe(
      'verified_credit'
    );
    expect(
      await resolveWorkAccessRole(db(), {
        profileId: erica.profileId,
        releaseId,
      })
    ).toBe('collaborator');
  });

  it('a self-serve Spotify pick is not proof: request path only', async () => {
    const owner = await seedProfile();
    const impostor = await seedProfile();
    const ownerArtist = await seedArtist(
      'Owner',
      SPOTIFY_OWNER,
      owner.profileId
    );
    // Bound to the impostor's profile by a self-serve pick, no verification.
    const ericaArtist = await seedArtist(
      'Erica',
      SPOTIFY_ERICA,
      impostor.profileId
    );
    await ownerImports(owner.profileId, [
      { artistId: ownerArtist, role: 'main_artist' },
      { artistId: ericaArtist, role: 'main_artist' },
    ]);
    const outcome = await resolveIngestOwnership(db(), {
      profileId: impostor.profileId,
      identities: IDS,
    });
    expect(outcome).toMatchObject({ kind: 'shared', decision: 'available' });
  });

  it('grandfathered verification without proof does not auto-grant', async () => {
    const owner = await seedProfile();
    const legacy = await seedProfile({
      verifiedSpotifyId: SPOTIFY_ERICA,
      proofMethod: null,
    });
    const ownerArtist = await seedArtist(
      'Owner',
      SPOTIFY_OWNER,
      owner.profileId
    );
    const ericaArtist = await seedArtist('Erica', SPOTIFY_ERICA, null);
    await ownerImports(owner.profileId, [
      { artistId: ownerArtist, role: 'main_artist' },
      { artistId: ericaArtist, role: 'main_artist' },
    ]);
    const outcome = await resolveIngestOwnership(db(), {
      profileId: legacy.profileId,
      identities: IDS,
    });
    // Unbound credit + no real proof = not shown as theirs.
    expect(outcome).toMatchObject({ kind: 'shared', decision: 'not_credited' });
  });

  it('verification never overrides an owner denial', async () => {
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
    await resolveIngestOwnership(db(), {
      profileId: erica.profileId,
      identities: IDS,
    });
    const pending = await requestWorkAccess(db(), {
      granteeProfileId: erica.profileId,
      releaseId,
      requestedByUserId: erica.userId,
    });
    await decideWorkAccessRequest(db(), {
      grantId: pending!.id,
      ownerProfileId: owner.profileId,
      decidedByUserId: owner.userId,
      decision: 'deny',
    });
    await database
      .update(creatorProfiles)
      .set({
        settings: {
          claimVerification: {
            schema: 'jovie-claim-verification/v1',
            status: 'verified',
            spotifyArtistId: SPOTIFY_ERICA,
            artistName: 'Erica',
            reach: { signal: 'spotify_followers', value: 1, threshold: 50000 },
            requestedAt: '2026-12-01T00:00:00.000Z',
            paidAt: null,
            proofMethod: 'instagram_oauth',
          },
        },
      } as never)
      .where(eq(creatorProfiles.id, erica.profileId));
    await resolveIngestOwnership(db(), {
      profileId: erica.profileId,
      identities: IDS,
    });
    expect(
      await resolveWorkAccessRole(db(), {
        profileId: erica.profileId,
        releaseId,
      })
    ).toBeNull();
  });
});

describe('data scope: no leaks', () => {
  it('a grant covers that one work, never the owner’s other releases', async () => {
    const owner = await seedProfile({ verifiedSpotifyId: SPOTIFY_OWNER });
    const erica = await seedProfile({ verifiedSpotifyId: SPOTIFY_ERICA });
    const ownerArtist = await seedArtist(
      'Owner',
      SPOTIFY_OWNER,
      owner.profileId
    );
    const ericaArtist = await seedArtist('Erica', SPOTIFY_ERICA, null);
    const shared = await ownerImports(owner.profileId, [
      { artistId: ownerArtist, role: 'main_artist' },
      { artistId: ericaArtist, role: 'main_artist' },
    ]);
    const [solo] = await database
      .insert(discogReleases)
      .values({
        creatorProfileId: owner.profileId,
        title: 'Owner Solo',
        slug: 'owner-solo',
      } as never)
      .returning({ id: discogReleases.id });
    await resolveIngestOwnership(db(), {
      profileId: erica.profileId,
      identities: IDS,
    });

    expect(
      await resolveWorkAccessRole(db(), {
        profileId: erica.profileId,
        releaseId: shared,
      })
    ).toBe('collaborator');
    expect(
      await resolveWorkAccessRole(db(), {
        profileId: erica.profileId,
        releaseId: solo!.id,
      })
    ).toBeNull();

    const list = await listSharedWorksForProfile(db(), erica.profileId);
    expect(list.map(item => item.releaseId)).toEqual([shared]);
    // Only collaborator-readable columns leave the server.
    expect(Object.keys(list[0]!).sort()).toEqual(
      [
        'artworkUrl',
        'grantId',
        'ownerHandle',
        'releaseDate',
        'releaseId',
        'slug',
        'status',
        'title',
      ].sort()
    );
    // A collaborator never sees the owner's request inbox.
    expect(
      await listPendingAccessRequestsForOwner(db(), erica.profileId)
    ).toEqual([]);
  });

  it('a producer credit is not an artist on the work (this slice)', async () => {
    const owner = await seedProfile();
    const producer = await seedProfile({ verifiedSpotifyId: SPOTIFY_ERICA });
    const ownerArtist = await seedArtist(
      'Owner',
      SPOTIFY_OWNER,
      owner.profileId
    );
    const producerArtist = await seedArtist(
      'Prod',
      SPOTIFY_ERICA,
      producer.profileId
    );
    await ownerImports(owner.profileId, [
      { artistId: ownerArtist, role: 'main_artist' },
      { artistId: producerArtist, role: 'producer' },
    ]);
    const outcome = await resolveIngestOwnership(db(), {
      profileId: producer.profileId,
      identities: IDS,
    });
    expect(outcome).toMatchObject({ kind: 'shared', decision: 'not_credited' });
  });
});
