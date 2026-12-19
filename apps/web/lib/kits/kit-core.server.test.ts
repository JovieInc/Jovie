// @vitest-environment node
/**
 * Core kit library against real Postgres (PGlite with every production
 * migration): kits, candidate shots in kept_shot stacks, keep, appended shot
 * revisions, owner scoping, the profile cascade and the 0205 rollback script.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({ db: null as unknown }));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/db', () => ({
  get db() {
    return hoisted.db;
  },
}));
vi.mock('@/lib/db/legacy-transaction', () => ({
  runAtomicDbOperation: (operation: (tx: unknown) => Promise<unknown>) =>
    (
      hoisted.db as {
        transaction: (
          op: (tx: unknown) => Promise<unknown>
        ) => Promise<unknown>;
      }
    ).transaction(operation),
}));
vi.mock('@/lib/auth/profile-access', () => ({
  getExactProfileAccess: vi.fn(),
}));
vi.mock('@/lib/auth/session', () => ({
  UnauthorizedSessionError: class extends Error {},
}));

const {
  readKitCollection,
  createKit,
  requireOwnedKit,
  requireOwnedElementVersions,
  KitLibraryError,
} = await import('./kit-library.server');
const { addCandidateShot, keepShotVersion, appendShotRevision } = await import(
  './kit-shots.server'
);

const MIGRATIONS = path.join(process.cwd(), 'drizzle', 'migrations');

async function migratedClient() {
  const client = new PGlite();
  const journal = JSON.parse(
    readFileSync(path.join(MIGRATIONS, 'meta', '_journal.json'), 'utf8')
  ) as {
    entries: { tag: string }[];
  };
  for (const { tag } of journal.entries) {
    await client.exec(
      readFileSync(path.join(MIGRATIONS, `${tag}.sql`), 'utf8').replaceAll(
        '--> statement-breakpoint',
        ''
      )
    );
  }
  return client;
}

async function seedProfile(client: PGlite, n: number) {
  const user = await client.query<{ id: string }>(
    `INSERT INTO users (clerk_id, email, user_status) VALUES ($1, $2, 'active') RETURNING id`,
    [`kit-${n}`, `kit-${n}@example.test`]
  );
  const userId = user.rows[0]?.id as string;
  const profile = await client.query<{ id: string }>(
    `INSERT INTO creator_profiles (user_id, creator_type, username, username_normalized, display_name)
     VALUES ($1, 'artist', $2, $2, $3) RETURNING id`,
    [userId, `kitartist${n}`, `Kit Artist ${n}`]
  );
  return { userId, profileId: profile.rows[0]?.id as string };
}

function storedImage(sha: string, n: number) {
  return {
    storageKey: `kits/test/shots/${n}.png`,
    storageUrl: `https://blob.example.test/shots/${n}.png`,
    checksumSha256: sha,
    fileName: `shot-${n}.png`,
    mimeType: 'image/png',
    sizeBytes: 1024,
  };
}

describe('core kit library on Postgres', () => {
  let client: PGlite;
  let owner: { userId: string; profileId: string };
  let other: { userId: string; profileId: string };
  let kitId: string;

  beforeAll(async () => {
    client = await migratedClient();
    hoisted.db = drizzle(client);
    owner = await seedProfile(client, 1);
    other = await seedProfile(client, 2);
    kitId = (
      await createKit({
        profileId: owner.profileId,
        actorUserId: owner.userId,
        name: '  Retargeting kit  ',
      })
    ).id;
  }, 240_000);

  afterAll(async () => client?.close());

  const ctx = () => ({ profileId: owner.profileId, actorUserId: owner.userId });

  it('creates an empty kit collection scoped to its owner', async () => {
    const collection = await readKitCollection(owner.profileId, kitId);
    expect(collection).toEqual({
      kit: { id: kitId, name: 'Retargeting kit' },
      elements: [],
      keptShots: [],
    });
    await expect(
      readKitCollection(other.profileId, kitId)
    ).rejects.toBeInstanceOf(KitLibraryError);
    await expect(
      requireOwnedKit(hoisted.db as never, other.profileId, kitId)
    ).rejects.toMatchObject({ code: 'kit_not_found' });
    expect(
      await requireOwnedElementVersions(
        hoisted.db as never,
        owner.profileId,
        []
      )
    ).toEqual([]);
    await expect(
      requireOwnedElementVersions(hoisted.db as never, owner.profileId, [
        '44444444-4444-4444-8444-444444444444',
      ])
    ).rejects.toMatchObject({ code: 'element_version_invalid' });
  });

  it('adds a candidate as v1 of a kept_shot stack, keeps it once and appends revisions', async () => {
    const shot = await addCandidateShot({
      ...ctx(),
      kitId,
      file: storedImage('c'.repeat(64), 1),
      provenance: { model: 'pinned-model' },
      elementVersionIds: [],
    });
    const stack = await client.query<{
      work_type: string;
      version_number: number;
    }>(
      `SELECT s.work_type, v.version_number FROM asset_versions v JOIN version_stacks s ON s.id = v.stack_id WHERE v.id = $1`,
      [shot.assetVersionId]
    );
    expect(stack.rows[0]).toEqual({
      work_type: 'kept_shot',
      version_number: 1,
    });

    const tx = hoisted.db as never;
    const kept = await keepShotVersion(tx, {
      ...ctx(),
      kitId,
      assetVersionId: shot.assetVersionId,
    });
    expect(kept.created).toBe(true);
    expect(
      await keepShotVersion(tx, {
        ...ctx(),
        kitId,
        assetVersionId: shot.assetVersionId,
      })
    ).toEqual({ keptShotId: kept.keptShotId, created: false });
    await expect(
      keepShotVersion(tx, {
        ...ctx(),
        kitId: '55555555-5555-4555-8555-555555555555',
        assetVersionId: (
          await addCandidateShot({
            ...ctx(),
            kitId,
            file: storedImage('d'.repeat(64), 2),
            provenance: {},
            elementVersionIds: [],
          })
        ).assetVersionId,
      })
    ).rejects.toMatchObject({ code: 'shot_not_found' });

    const revision = await appendShotRevision(tx, {
      ...ctx(),
      baseAssetVersionId: shot.assetVersionId,
      file: storedImage('e'.repeat(64), 3),
      evidence: { region: 'r1' },
    });
    expect(revision.stackId).toBe(shot.stackId);
    const v2 = await client.query<{
      version_number: number;
      consent_evidence: Record<string, unknown>;
    }>(
      'SELECT version_number, consent_evidence FROM asset_versions WHERE id = $1',
      [revision.assetVersionId]
    );
    expect(v2.rows[0]?.version_number).toBe(2);
    expect(v2.rows[0]?.consent_evidence).toMatchObject({
      kitId,
      region: 'r1',
      baseAssetVersionId: shot.assetVersionId,
    });
    await expect(
      appendShotRevision(tx, {
        profileId: other.profileId,
        actorUserId: other.userId,
        baseAssetVersionId: shot.assetVersionId,
        file: storedImage('f'.repeat(64), 4),
        evidence: {},
      })
    ).rejects.toMatchObject({ code: 'shot_not_found' });

    const collection = await readKitCollection(owner.profileId, kitId);
    expect(collection.keptShots).toEqual([
      expect.objectContaining({
        id: kept.keptShotId,
        assetVersionId: shot.assetVersionId,
        url: 'https://blob.example.test/shots/1.png',
      }),
    ]);
  });

  it('deleting the creator profile removes every kit row', async () => {
    await client.query('DELETE FROM creator_profiles WHERE id = $1', [
      owner.profileId,
    ]);
    for (const table of ['kits', 'kept_shots', 'kit_artboards']) {
      expect((await client.query(`SELECT 1 FROM ${table}`)).rows).toHaveLength(
        0
      );
    }
  });
});

describe('0205 rollback', () => {
  it('drops the kit tables and restores the version stack check', async () => {
    const client = await migratedClient();
    try {
      await client.exec(
        readFileSync(
          path.join(
            process.cwd(),
            'drizzle',
            'rollbacks',
            '0205_kit_library_artboards.down.sql'
          ),
          'utf8'
        )
      );
      const tables = await client.query<{ table_name: string }>(
        `SELECT table_name FROM information_schema.tables WHERE table_name LIKE 'kit%' OR table_name LIKE 'kept_shot%'`
      );
      expect(tables.rows).toEqual([]);
      const check = await client.query<{ def: string }>(
        `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname = 'version_stacks_work_type_check'`
      );
      expect(check.rows[0]?.def).not.toContain('kept_shot');
    } finally {
      await client.close();
    }
  }, 240_000);
});
