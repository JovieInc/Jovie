import { readFileSync } from 'node:fs';
import { and, eq, isNull } from 'drizzle-orm';
import { load as yamlLoad } from 'js-yaml';
import { describe, expect, it, vi } from 'vitest';
import { users } from '@/lib/db/schema/auth';
import { discogReleases, releaseArtists } from '@/lib/db/schema/content';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { workIdentityClaims } from '@/lib/db/schema/work-access';
import { SHARED_E2E_ARTIST_POOL } from '@/lib/synthetic/prodcert-artist-fixture';
import { resolveIngestOwnership } from '@/lib/works/shared-works.server';
import {
  type GoldenPathFixtureDb,
  prepareGoldenPathCatalogFixture,
  validateGoldenPathFixtureConnection,
} from './golden-path-catalog-fixture';
import {
  ALBUM,
  database,
  db,
  IDS,
  ownerImports,
  registerSharedWorksPglite,
  seedArtist,
  seedProfile,
  UPC,
} from './shared-works-pglite';

const NOW = new Date('2026-12-07T04:07:00Z');
const ARTIST = SHARED_E2E_ARTIST_POOL[0]!.spotifyId;
const env = {
  CI: 'true',
  NODE_ENV: 'test',
  GITHUB_RUN_ID: '47746880811',
  GITHUB_RUN_ATTEMPT: '1',
  GOLDEN_PATH_NEON_BRANCH_ID: 'br-owned-fixture',
  DATABASE_URL: 'postgresql://owned-pooler.invalid/neondb',
};
const connection = {
  branch_id: env.GOLDEN_PATH_NEON_BRANCH_ID,
  branch_name: `golden-path-${env.GITHUB_RUN_ID}-${env.GITHUB_RUN_ATTEMPT}`,
  db_url: 'postgresql://owned.invalid/neondb',
  db_url_pooled: 'postgresql://owned-pooler.invalid/neondb',
};

const fixtureDb: GoldenPathFixtureDb = {
  atomic: operation =>
    database.transaction(transaction => operation(transaction as never)),
};
const prepare = (adapter = fixtureDb) =>
  prepareGoldenPathCatalogFixture(adapter, env, connection, NOW);

registerSharedWorksPglite();

async function inheritedFixture(
  overrides: {
    email?: string;
    handle?: string;
    isPublic?: boolean;
    spotifyId?: string;
    selectedArtist?: string;
    releaseArtist?: string;
  } = {}
) {
  const owner = await seedProfile();
  await database
    .update(users)
    .set({
      email: overrides.email ?? 'legacy+clerk_test@example.test',
    })
    .where(eq(users.id, owner.userId));
  await database
    .update(creatorProfiles)
    .set({
      ...(overrides.handle
        ? { username: overrides.handle, usernameNormalized: overrides.handle }
        : {}),
      isPublic: overrides.isPublic ?? false,
      spotifyId: overrides.spotifyId ?? null,
      settings: {
        onboarding: {
          selectedSpotifyArtistId: overrides.selectedArtist ?? ARTIST,
        },
      },
    })
    .where(eq(creatorProfiles.id, owner.profileId));
  const [release] = await database
    .insert(discogReleases)
    .values({
      creatorProfileId: owner.profileId,
      title: 'Inherited fixture release',
      slug: 'inherited-fixture',
      upc: UPC,
      sourceType: 'ingested',
      metadata: {
        spotifyId: ALBUM,
        spotifyArtists: [{ id: overrides.releaseArtist ?? ARTIST }],
      },
    })
    .returning({ id: discogReleases.id });
  if (!release) throw new Error('fixture release missing');
  return { ...owner, releaseId: release.id };
}

async function readRelease(releaseId: string) {
  const [release] = await database
    .select()
    .from(discogReleases)
    .where(eq(discogReleases.id, releaseId));
  return release;
}

describe('Golden Path inherited catalog reset', () => {
  it('retires inherited test works so a fresh identity can import its own catalog', async () => {
    const legacy = await inheritedFixture();
    const claimant = await seedProfile({ verifiedSpotifyId: ARTIST });
    const creditedArtist = await seedArtist(
      'Fixture artist',
      ARTIST,
      legacy.profileId
    );
    await database.insert(releaseArtists).values({
      releaseId: legacy.releaseId,
      artistId: creditedArtist,
      role: 'main_artist',
    });

    // Reproduce main run 47746880811: no bound artist, but the old catalog is
    // canonical, so the genuine importer shares it instead of creating rows.
    expect(
      await resolveIngestOwnership(db(), {
        profileId: claimant.profileId,
        identities: IDS,
        now: NOW,
      })
    ).toMatchObject({ kind: 'shared', releaseId: legacy.releaseId });

    expect(await prepare()).toMatchObject({
      fixtureProfiles: 1,
      archivedReleases: 1,
      releasedIdentityClaims: 2,
      removedAccessGrants: 1,
    });
    expect((await readRelease(legacy.releaseId))?.deletedAt).toEqual(NOW);
    expect(
      await resolveIngestOwnership(db(), {
        profileId: claimant.profileId,
        identities: IDS,
        now: NOW,
      })
    ).toEqual({ kind: 'create' });
    const imported = await ownerImports(claimant.profileId, [
      { artistId: creditedArtist, role: 'main_artist' },
    ]);
    const live = await database
      .select({ id: discogReleases.id })
      .from(discogReleases)
      .where(
        and(
          eq(discogReleases.creatorProfileId, claimant.profileId),
          isNull(discogReleases.deletedAt)
        )
      );
    expect(live).toEqual([{ id: imported }]);
    expect(await prepare()).toMatchObject({
      archivedReleases: 0,
      releasedIdentityClaims: 0,
      removedAccessGrants: 0,
    });
  });

  it('also retires a legacy catalog before its first identity claim is created', async () => {
    const legacy = await inheritedFixture();
    expect(await prepare()).toMatchObject({
      archivedReleases: 1,
      releasedIdentityClaims: 0,
    });
    expect((await readRelease(legacy.releaseId))?.deletedAt).toEqual(NOW);
    const claimant = await seedProfile();
    expect(
      await resolveIngestOwnership(db(), {
        profileId: claimant.profileId,
        identities: IDS,
        now: NOW,
      })
    ).toEqual({ kind: 'create' });
  });

  it.each([
    { email: 'artist@label.example' },
    { handle: 'good-dropouts-canary' },
    { email: 'browse-ready+clerk_test@jov.ie' },
    { isPublic: true },
    { spotifyId: ARTIST },
    { selectedArtist: 'OutsideSharedArtistPool' },
    { releaseArtist: 'OutsideSharedArtistPool' },
  ])(
    'preserves real, protected, active and unrelated catalogs: %j',
    async overrides => {
      const legacy = await inheritedFixture(overrides);
      const claimant = await seedProfile();
      await resolveIngestOwnership(db(), {
        profileId: claimant.profileId,
        identities: IDS,
        now: NOW,
      });
      expect(await prepare()).toMatchObject({
        archivedReleases: 0,
        releasedIdentityClaims: 0,
      });
      expect((await readRelease(legacy.releaseId))?.deletedAt).toBeNull();
      expect(
        await resolveIngestOwnership(db(), {
          profileId: claimant.profileId,
          identities: IDS,
          now: NOW,
        })
      ).toMatchObject({ kind: 'shared', releaseId: legacy.releaseId });
    }
  );

  it('rolls back claims and catalog together when the transaction cannot commit', async () => {
    const legacy = await inheritedFixture();
    const claimant = await seedProfile();
    await resolveIngestOwnership(db(), {
      profileId: claimant.profileId,
      identities: IDS,
      now: NOW,
    });
    const failingDb: GoldenPathFixtureDb = {
      atomic: operation =>
        database.transaction(async transaction => {
          await operation(transaction as never);
          throw new Error('injected before commit');
        }),
    };
    await expect(prepare(failingDb)).rejects.toThrow('injected before commit');
    expect((await readRelease(legacy.releaseId))?.deletedAt).toBeNull();
    const claims = await database.select().from(workIdentityClaims);
    expect(claims).toHaveLength(2);
    expect(claims.every(claim => claim.releaseId === legacy.releaseId)).toBe(
      true
    );
  });
});

describe('Golden Path fixture branch provenance', () => {
  it('accepts only this attempt’s branch endpoint, allowing resolved credentials', () => {
    const resolved = new URL(env.DATABASE_URL);
    resolved.username = 'fixture';
    resolved.password = 'synthetic-credential';
    expect(
      validateGoldenPathFixtureConnection(
        { ...env, DATABASE_URL: resolved.toString() },
        connection
      )
    ).toEqual({
      branchId: connection.branch_id,
      branchName: connection.branch_name,
    });
  });

  it.each([
    { CI: 'false' },
    { NODE_ENV: 'production' },
    { VERCEL_ENV: 'production' },
    { GITHUB_RUN_ID: 'different' },
    { GITHUB_RUN_ATTEMPT: '2' },
    { GOLDEN_PATH_NEON_BRANCH_ID: 'br-parent' },
    { DATABASE_URL: 'postgresql://parent.invalid/neondb' },
    {
      DATABASE_URL: 'postgresql://owned-pooler.invalid/otherdb',
    },
  ])(
    'refuses unowned targets before opening a transaction: %j',
    async override => {
      const atomic = vi.fn();
      await expect(
        prepareGoldenPathCatalogFixture(
          { atomic },
          { ...env, ...override },
          connection,
          NOW
        )
      ).rejects.toThrow();
      expect(atomic).not.toHaveBeenCalled();
    }
  );

  it.each(['main', 'production', 'golden-path-47746880811-2'])(
    'refuses a connection receipt for %s',
    branch_name => {
      expect(() =>
        validateGoldenPathFixtureConnection(env, { ...connection, branch_name })
      ).toThrow();
    }
  );
});

describe('Golden Path fixture workflow', () => {
  it('resets only the created database after migrations and before seeding or the journey', () => {
    const workflow = yamlLoad(
      readFileSync(
        new URL(
          '../../../../.github/workflows/golden-path.yml',
          import.meta.url
        ),
        'utf8'
      )
    ) as {
      jobs: {
        'ci-golden-path': {
          steps: {
            name?: string;
            id?: string;
            run?: string;
            env?: Record<string, string>;
          }[];
        };
      };
    };
    const steps = workflow.jobs['ci-golden-path'].steps;
    const reset = steps.findIndex(step =>
      step.run?.includes('prepare-golden-path-catalog-fixture.ts')
    );
    expect(reset).toBeGreaterThan(
      steps.findIndex(step => step.name === 'Run migrations (ephemeral Neon)')
    );
    expect(reset).toBeLessThan(
      steps.findIndex(
        step => step.name === 'Seed required premade profile claim fixture'
      )
    );
    expect(reset).toBeLessThan(
      steps.findIndex(step => step.id === 'canonical_journey')
    );
    expect(steps[reset]?.env).toMatchObject({
      NODE_ENV: 'test',
      DATABASE_URL: '${{ env.DATABASE_URL }}',
      GOLDEN_PATH_NEON_BRANCH_ID: '${{ steps.neon-branch.outputs.branch_id }}',
      GOLDEN_PATH_NEON_CONNECTION_FILE:
        '${{ steps.neon-branch.outputs.connection_file }}',
    });
  });
});
