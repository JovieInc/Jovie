// @vitest-environment node
/**
 * Kit library against real Postgres (PGlite with every production migration):
 * auto purpose tags, locked element versions in version stacks, keep with
 * provenance, make-canon, region-only regeneration and restore.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import sharp from 'sharp';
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

const { importKitElement, setKitElementPurpose, makeCanon } = await import(
  './kit-elements.server'
);
const { addCandidateShot } = await import('./kit-shots.server');
const { readKitCollection, createKit } = await import('./kit-library.server');
const {
  openKitArtboard,
  editKitArtboard,
  freezeOutsideRegion,
  applyRegionRegeneration,
  KitArtboardEditError,
} = await import('./kit-artboard.server');
const { buildRegionRequest } = await import('@/lib/artboards/region-request');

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

let blobSeq = 0;
const writeManifest = async (input: {
  elementId: string;
  version: number;
  sha256: string;
}) => {
  blobSeq += 1;
  const key = `kits/test/${input.elementId}/v${input.version}-${input.sha256.slice(0, 8)}-${blobSeq}.json`;
  return { storageKey: key, storageUrl: `https://blob.example.test/${key}` };
};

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

const ref = (n: string) => ({
  url: `https://blob.example.test/refs/${n}.png`,
  view: 'front',
  sha256: n.repeat(64).slice(0, 64),
});

describe('kit library on Postgres', () => {
  let client: PGlite;
  let owner: { userId: string; profileId: string };
  let kitId: string;

  beforeAll(async () => {
    client = await migratedClient();
    hoisted.db = drizzle(client);
    owner = await seedProfile(client, 1);
    kitId = (
      await createKit({
        profileId: owner.profileId,
        actorUserId: owner.userId,
        name: 'Retargeting kit',
      })
    ).id;
  }, 240_000);

  afterAll(async () => client?.close());

  const ctx = () => ({ profileId: owner.profileId, actorUserId: owner.userId });

  it("auto-tags a drag-in, locks v1 in a version stack, and keeps the person's retag", async () => {
    const imported = await importKitElement(
      {
        ...ctx(),
        kitId,
        name: 'Denim jacket',
        fileName: 'denim_jacket.png',
        ref: ref('a'),
        source: 'imported',
      },
      writeManifest
    );
    expect(imported.purpose).toBe('outfit');
    const stack = await client.query<{
      work_type: string;
      role: string;
      version_number: number;
    }>(
      `SELECT s.work_type, v.role, v.version_number FROM asset_versions v JOIN version_stacks s ON s.id = v.stack_id WHERE v.id = $1`,
      [imported.versionId]
    );
    expect(stack.rows[0]).toEqual({
      work_type: 'kit_element',
      role: 'document',
      version_number: 1,
    });

    await setKitElementPurpose({
      ...ctx(),
      elementId: imported.elementId,
      purpose: 'prop',
    });
    const collection = await readKitCollection(owner.profileId, kitId);
    const element = collection.elements.find(e => e.id === imported.elementId);
    expect(element).toMatchObject({
      importPurpose: 'prop',
      purposeSource: 'person',
      elementType: 'prop',
      version: 1,
    });
  });

  it('keeps a shot from the artboard with provenance, passes another, and make-canon locks v2', async () => {
    const model = await importKitElement(
      {
        ...ctx(),
        kitId,
        name: 'C03',
        fileName: 'C03-headshot.jpg',
        ref: ref('b'),
        source: 'imported',
      },
      writeManifest
    );
    const a = await addCandidateShot({
      ...ctx(),
      kitId,
      file: storedImage('c'.repeat(64), 1),
      provenance: { model: 'pinned-model' },
      elementVersionIds: [model.versionId],
    });
    const b = await addCandidateShot({
      ...ctx(),
      kitId,
      file: storedImage('d'.repeat(64), 2),
      provenance: { model: 'pinned-model' },
      elementVersionIds: [model.versionId],
    });
    let board = await openKitArtboard({ ...ctx(), kitId });
    expect(board.head.revision).toBe(1);
    for (const [frameId, shot, n] of [
      ['a', a, 1],
      ['b', b, 2],
    ] as const) {
      board = await editKitArtboard({
        ...ctx(),
        kitId,
        edit: {
          expectedRevision: board.head.revision,
          operation: {
            type: 'add-frame',
            frameId,
            shot: {
              keptShotId: null,
              assetVersionId: shot.assetVersionId,
              url: `https://blob.example.test/shots/${n}.png`,
              width: 8,
              height: 8,
            },
          },
        },
      });
    }
    board = await editKitArtboard({
      ...ctx(),
      kitId,
      edit: {
        expectedRevision: board.head.revision,
        operation: { type: 'decide', frameId: 'a', decision: 'kept' },
      },
    });
    board = await editKitArtboard({
      ...ctx(),
      kitId,
      edit: {
        expectedRevision: board.head.revision,
        operation: { type: 'decide', frameId: 'b', decision: 'passed' },
      },
    });

    const keptShotId = board.head.state.frames.find(f => f.id === 'a')?.shot
      .keptShotId as string;
    expect(keptShotId).toBeTruthy();
    const used = await client.query<{ element_version_id: string }>(
      'SELECT element_version_id FROM kept_shot_kit_versions WHERE kept_shot_id = $1',
      [keptShotId]
    );
    expect(used.rows.map(r => r.element_version_id)).toEqual([model.versionId]);
    expect((await client.query('SELECT 1 FROM kept_shots')).rows).toHaveLength(
      1
    );

    await expect(
      editKitArtboard({
        ...ctx(),
        kitId,
        edit: {
          expectedRevision: 2,
          operation: { type: 'decide', frameId: 'b', decision: 'kept' },
        },
      })
    ).rejects.toBeInstanceOf(KitArtboardEditError);

    const canon = await makeCanon(
      {
        ...ctx(),
        keptShotId,
        elementId: model.elementId,
        ref: ref('e'),
        crop: { x: 0.2, y: 0.1, w: 0.4, h: 0.5 },
      },
      writeManifest
    );
    expect(canon.version).toBe(2);
    const collection = await readKitCollection(owner.profileId, kitId);
    expect(
      collection.elements.find(e => e.id === model.elementId)
    ).toMatchObject({ version: 2, pinnedVersionId: canon.versionId });
    expect(collection.keptShots.map(s => s.id)).toEqual([keptShotId]);

    await expect(
      client.query(
        `UPDATE kit_element_versions SET manifest = '{}'::jsonb WHERE asset_version_id = $1`,
        [model.versionId]
      )
    ).rejects.toThrow(/immutable/);
    await expect(
      client.query(
        `UPDATE kit_artboard_revisions SET state = '{}'::jsonb WHERE revision = 1`
      )
    ).rejects.toThrow(/append-only/);
  });

  it('regenerates only the marked region and restores the earlier shot', async () => {
    const shot = await addCandidateShot({
      ...ctx(),
      kitId,
      file: storedImage('f'.repeat(64), 3),
      provenance: {},
      elementVersionIds: [],
    });
    let board = await openKitArtboard({ ...ctx(), kitId });
    board = await editKitArtboard({
      ...ctx(),
      kitId,
      edit: {
        expectedRevision: board.head.revision,
        operation: {
          type: 'add-frame',
          frameId: 'c',
          shot: {
            keptShotId: null,
            assetVersionId: shot.assetVersionId,
            url: 'https://blob.example.test/shots/3.png',
            width: 8,
            height: 8,
          },
        },
      },
    });
    const beforeRegen = board.head.revision;
    const rect = { x: 0.25, y: 0.25, w: 0.5, h: 0.5 };
    board = await editKitArtboard({
      ...ctx(),
      kitId,
      edit: {
        expectedRevision: board.head.revision,
        operation: {
          type: 'mark-region',
          frameId: 'c',
          region: { id: 'r1', rect, note: 'Brighter jacket' },
        },
      },
    });
    const built = buildRegionRequest(
      {
        artboardId: board.artboardId,
        kitId,
        board: { head: board.head, history: [board.head] },
      },
      'c',
      'r1'
    );
    if (!built.ok) throw new Error(built.reason);

    const raw = (value: number) =>
      sharp({
        create: {
          width: 8,
          height: 8,
          channels: 4,
          background: { r: value, g: value, b: value, alpha: 1 },
        },
      })
        .png()
        .toBuffer();
    const frozen = await freezeOutsideRegion(
      await raw(20),
      await raw(220),
      built.request
    );
    expect(frozen.outsideRegionChangedPixels).toBe(0);

    board = await applyRegionRegeneration({
      ...ctx(),
      request: built.request,
      file: storedImage(frozen.sha256, 4),
      width: frozen.width,
      height: frozen.height,
      evidence: {},
    });
    const frame = board.head.state.frames.find(f => f.id === 'c');
    expect(frame?.shot.assetVersionId).not.toBe(shot.assetVersionId);
    expect(frame?.regions).toEqual([]);
    const versions = await client.query<{ version_number: number }>(
      'SELECT version_number FROM asset_versions WHERE stack_id = $1 ORDER BY version_number',
      [shot.stackId]
    );
    expect(versions.rows.map(r => r.version_number)).toEqual([1, 2]);

    board = await editKitArtboard({
      ...ctx(),
      kitId,
      edit: {
        expectedRevision: board.head.revision,
        operation: { type: 'restore', revision: beforeRegen },
      },
    });
    expect(board.head.restoredFrom).toBe(beforeRegen);
    expect(
      board.head.state.frames.find(f => f.id === 'c')?.shot.assetVersionId
    ).toBe(shot.assetVersionId);
  });

  it('deleting the creator profile removes every kit row', async () => {
    await client.query('DELETE FROM creator_profiles WHERE id = $1', [
      owner.profileId,
    ]);
    for (const table of [
      'kits',
      'kit_elements',
      'kit_element_versions',
      'kept_shots',
      'kept_shot_kit_versions',
      'kit_artboards',
      'kit_artboard_revisions',
    ]) {
      expect((await client.query(`SELECT 1 FROM ${table}`)).rows).toHaveLength(
        0
      );
    }
  });
});
