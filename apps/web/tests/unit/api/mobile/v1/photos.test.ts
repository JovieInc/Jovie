// @vitest-environment node

import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { sql as drizzleSql, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { NextRequest } from 'next/server';
import sharp from 'sharp';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => ({
  metadata: vi.fn(async () => ({
    status: 200,
    json: () => ({
      store: { id: 'store_dedicated', type: 'blob', access: 'private' },
    }),
  })),
  put: vi.fn(),
  del: vi.fn(),
  get: vi.fn(),
  session: vi.fn(),
  webAuth: vi.fn(async () => ({ userId: null as string | null })),
  ovie: vi.fn(),
  atomic: vi.fn(),
}));
vi.mock('@/lib/api-client/server', () => ({
  createWebApiClient: () => ({ request: fake.metadata }),
}));
vi.mock('@vercel/blob', () => ({
  put: fake.put,
  del: fake.del,
  get: fake.get,
}));
vi.mock('@/lib/env-server', () => ({
  env: {
    PRIVATE_BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_dedicated_fixture',
    VERCEL_API_TOKEN: 'fixture',
    URL_ENCRYPTION_KEY: 'fixture-signing-key',
  },
}));
vi.mock('@/lib/auth/cached', () => ({
  getCachedAuth: fake.webAuth,
}));
vi.mock('@/lib/auth/session', () => ({
  getSessionContext: async ({ clerkUserId }: { clerkUserId: string }) => ({
    profile: { id: clerkUserId },
  }),
}));
vi.mock('@/lib/ovie/mcp/principal', () => ({
  resolveOviePrincipal: fake.ovie,
}));
vi.mock('@/lib/mobile/session-auth', () => ({
  requireMobileProfileSession: fake.session,
}));
vi.mock('@/lib/db/legacy-transaction', () => ({
  runAtomicDbOperation: fake.atomic,
}));

import {
  POST as approve,
  GET as approved,
} from '@/app/api/mobile/v1/photos/approved/route';
import { POST as verdicts } from '@/app/api/mobile/v1/photos/verdicts/route';
import { GET as media } from '@/app/api/mobile/v1/photos/versions/[versionId]/route';
import { libraryAssetApprovalStatuses } from '@/lib/db/schema/library';
import {
  libraryPhotos,
  libraryPhotoVerdicts,
} from '@/lib/db/schema/library-photos';
import {
  assetVersions,
  versionStacks,
} from '@/lib/db/schema/library-version-stacks';
import { PHOTO_MAX_BODY_BYTES } from '@/lib/mobile/photos/contract';
import {
  listApprovedPhotos,
  revokeApprovedPhoto,
} from '@/lib/mobile/photos/store';

const owner = 'fbe964fa-cc01-4f8d-a5f4-e6d62e93e9f1';
const other = '2280b81d-23db-41af-8d72-9a685ccbbaf5';
const origin = 'https://jov.ie';
const photoPath = '/api/mobile/v1/photos';
const hash = (data: Uint8Array) =>
  createHash('sha256').update(data).digest('hex');
const timestamp = '2026-12-05T09:00:00Z';
const edit = {
  engine: 'coreimage-auto/v1',
  filters: [{ name: 'CIExposureAdjust', params: { inputEV: 0.1 } }],
};
const cull = {
  rankerVersion: '1',
  rank: 1,
  aestheticsOverall: 0.7,
  isUtility: false,
  faceCount: 0,
  faceCaptureQuality: null,
};
const client = new PGlite();
const db = drizzle(client);
const storage = new Map<string, Buffer>();
let jpeg: Buffer<ArrayBuffer>;
let editedJpeg: Buffer<ArrayBuffer>;

beforeAll(async () => {
  // Stub unrelated prerequisite tables and identity functions. Run both real
  // version-stack and photo migrations, including their checks and policies.
  await client.exec(`
    CREATE TABLE users (id uuid PRIMARY KEY);
    CREATE TABLE creator_profiles (id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id));
    CREATE TABLE discog_releases (id uuid PRIMARY KEY, status text);
    CREATE TYPE library_entity_type AS ENUM ('release', 'recording', 'provider_placement');
    CREATE TABLE library_asset_approval_statuses (
      id uuid DEFAULT gen_random_uuid(), creator_profile_id uuid,
      asset_id text, item_kind text, approval_status text, profile_visibility text,
      created_at timestamp DEFAULT now(), updated_at timestamp DEFAULT now()
    );
    CREATE ROLE mobile_photo_test;
    CREATE FUNCTION current_app_user_uuid() RETURNS uuid LANGUAGE sql AS
      $$ SELECT nullif(current_setting('app.fixture_user', true), '')::uuid $$;
    CREATE FUNCTION can_manage_private_creator_profile(uuid) RETURNS boolean LANGUAGE sql AS
      $$ SELECT $1 = current_app_user_uuid() $$;
    CREATE FUNCTION is_system_rls_session() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
    CREATE FUNCTION is_rls_session_unset() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
    CREATE FUNCTION is_rls_table_owner(text) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
    INSERT INTO users VALUES ('${owner}'), ('${other}');
    INSERT INTO creator_profiles VALUES ('${owner}', '${owner}'), ('${other}', '${other}');
  `);
  for (const migration of [
    '0188_work_version_stacks',
    '0193_mobile_library_photos',
  ]) {
    await client.exec(
      await readFile(`drizzle/migrations/${migration}.sql`, 'utf8')
    );
  }
  await client.exec(
    'GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO mobile_photo_test'
  );

  fake.atomic.mockImplementation((operation, { actorId }) =>
    db.transaction(async tx => {
      await tx.execute(drizzleSql`SET LOCAL ROLE mobile_photo_test`);
      await tx.execute(
        drizzleSql`SELECT set_config('app.fixture_user', ${actorId}, true)`
      );
      return operation(tx);
    })
  );
  fake.session.mockImplementation((request: Request) => {
    const identity =
      request.headers.get('authorization') === 'Bearer owner' ? owner : other;
    return { userId: identity, profile: { id: identity } };
  });
  fake.put.mockImplementation((pathname: string, bytes: Buffer) => {
    storage.set(pathname, bytes);
    return Promise.resolve({
      pathname,
      url: `https://fixtures.private.blob.vercel-storage.com/${pathname}`,
    });
  });
  fake.del.mockImplementation((keys: string[]) => {
    for (const key of keys) storage.delete(key);
    return Promise.resolve();
  });
  fake.get.mockImplementation((key: string) => ({
    statusCode: 200,
    stream: new Blob([new Uint8Array(storage.get(key) ?? [])]).stream(),
  }));
  jpeg = await sharp({
    create: { width: 3, height: 2, channels: 3, background: 'red' },
  })
    .jpeg()
    .toBuffer();
  editedJpeg = await sharp(jpeg).negate().jpeg().toBuffer();
}, 30_000);

afterAll(async () => client.close());

function upload(overrides = {}, original = jpeg, edited = editedJpeg) {
  const boundary = 'synthetic-photo-upload';
  const meta = JSON.stringify({
    clientAssetKey: 'a'.repeat(64),
    originalSha256: hash(original),
    editedSha256: hash(edited),
    capturedAt: timestamp,
    decidedAt: timestamp,
    pixelWidth: 3,
    pixelHeight: 2,
    cull,
    edit,
    ...overrides,
  });
  const jpegHeader = (name: string) =>
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="${name}"; filename="${name}.jpg"\r\nContent-Type: image/jpeg\r\n\r\n`
    );
  const body = Buffer.concat([
    jpegHeader('original'),
    original,
    Buffer.from('\r\n'),
    jpegHeader('edited'),
    edited,
    Buffer.from(
      `\r\n--${boundary}\r\nContent-Disposition: form-data; name="meta"\r\n\r\n${meta}\r\n--${boundary}--\r\n`
    ),
  ]);
  return new NextRequest(`${origin}${photoPath}/approved`, {
    method: 'POST',
    body,
    headers: {
      authorization: 'Bearer owner',
      'content-type': `multipart/form-data; boundary=${boundary}`,
    },
  });
}

it('refuses before issuing credentials or writing when storage is unavailable', async () => {
  fake.metadata.mockResolvedValueOnce({
    status: 200,
    json: () => ({
      store: { id: 'store_dedicated', type: 'blob', access: 'public' },
    }),
  });
  const response = await approve(upload());
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({
    error: 'Private uploads are unavailable. Please try again later.',
  });
  expect(fake.put).not.toHaveBeenCalled();
});

it('replays approvals, links private versions and restricts expiring reads to the owner', async () => {
  const responses = await Promise.all([approve(upload()), approve(upload())]);
  expect(responses.map(response => response.status)).toEqual([200, 200]);
  const results = await Promise.all(responses.map(response => response.json()));
  const initial = results.find(result => !result.duplicate);
  expect(initial).toMatchObject({
    approvalStatus: 'approved',
    duplicate: false,
  });
  expect(results).toContainEqual({ ...initial, duplicate: true });
  expect(await (await approve(upload())).json()).toEqual({
    ...initial,
    duplicate: true,
  });
  expect(await db.select().from(libraryPhotos)).toHaveLength(1);
  expect(await db.select().from(versionStacks)).toMatchObject([
    { id: initial.assetId, workType: 'photo' },
  ]);
  expect(await db.select().from(libraryAssetApprovalStatuses)).toMatchObject([
    {
      assetId: initial.assetId,
      approvalStatus: 'approved',
      profileVisibility: 'hidden',
    },
  ]);
  const versions = await db
    .select()
    .from(assetVersions)
    .orderBy(assetVersions.versionNumber);
  expect(versions).toMatchObject([
    { versionNumber: 1, checksumSha256: hash(jpeg) },
    {
      versionNumber: 2,
      checksumSha256: hash(editedJpeg),
      id: initial.versionId,
      parentVersionId: versions[0]?.id,
    },
  ]);
  expect(storage.size).toBe(2);
  for (const [key, , options] of fake.put.mock.calls) {
    expect(key).toMatch(new RegExp(`^library/photos/${owner}/`));
    expect(options).toMatchObject({
      access: 'private',
      token: 'vercel_blob_rw_dedicated_fixture',
    });
  }

  const context = { params: Promise.resolve({ versionId: initial.versionId }) };
  const path = `${photoPath}/versions/${initial.versionId}`;
  const request = (url: string, token?: string) =>
    new NextRequest(origin + url, {
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    expect((await media(request(path), context)).status).toBe(401);
    expect((await media(request(path, 'other'), context)).status).toBe(404);
    const issued = await media(request(path, 'owner'), context);
    expect(issued.status).toBe(200);
    const link = await issued.json();
    expect(Date.parse(link.expiresAt) - Date.now()).toBe(600_000);
    expect((await media(request(link.url), context)).status).toBe(401);
    expect((await media(request(link.url, 'other'), context)).status).toBe(404);
    const read = await media(request(link.url, 'owner'), context);
    expect(read.headers.get('cache-control')).toBe('private, no-store');
    expect(Buffer.from(await read.arrayBuffer())).toEqual(editedJpeg);
    expect(fake.get).toHaveBeenCalledWith(
      versions[1]?.storageKey,
      expect.objectContaining({
        access: 'private',
        token: 'vercel_blob_rw_dedicated_fixture',
      })
    );
    vi.setSystemTime(Date.parse(link.expiresAt));
    expect((await media(request(link.url, 'owner'), context)).status).toBe(404);
  } finally {
    vi.useRealTimers();
  }
});

it('rejects invalid uploads and returns a retryable 503 on partial storage failure', async () => {
  const invalidLength = upload();
  invalidLength.headers.set('content-length', String(PHOTO_MAX_BODY_BYTES + 1));
  expect((await approve(invalidLength)).status).toBe(413);
  expect((await approve(upload({ editedSha256: 'e'.repeat(64) }))).status).toBe(
    400
  );
  const oversized = await sharp({
    create: { width: 4097, height: 1, channels: 3, background: 'red' },
  })
    .jpeg()
    .toBuffer();
  expect((await approve(upload({}, jpeg, oversized))).status).toBe(400);
  const originalWithExif = await sharp(jpeg)
    .withMetadata({ orientation: 1 })
    .jpeg()
    .toBuffer();
  expect((await approve(upload({}, originalWithExif))).status).toBe(400);

  const existingAssets = await db.select().from(libraryPhotos);
  const storedKeys = [...storage.keys()];
  fake.put.mockRejectedValueOnce(new Error('Blob unavailable'));
  const differentEdit = await sharp(jpeg).grayscale().jpeg().toBuffer();
  const failed = await approve(upload({}, jpeg, differentEdit));
  expect(failed.status).toBe(503);
  expect(failed.headers.get('retry-after')).toBe('10');
  expect(await db.select().from(libraryPhotos)).toEqual(existingAssets);
  expect([...storage.keys()]).toEqual(storedKeys);
  expect((await approve(upload({}, jpeg, differentEdit))).status).toBe(200);
});

it('replays a verdict batch without inserting extra events and rejects oversized batches', async () => {
  const item = {
    clientAssetKey: 'a'.repeat(64),
    verdict: 'pass',
    decidedAt: timestamp,
    cull,
    edit,
    viewedOriginal: false,
    dwellMs: 450,
  };
  const post = (items: unknown[], token = 'owner') =>
    verdicts(
      new NextRequest(`${origin}${photoPath}/verdicts`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ items }),
      })
    );
  expect(await (await post([item, item])).json()).toEqual({ inserted: 1 });
  expect(await (await post([item])).json()).toEqual({ inserted: 0 });
  expect(await (await post([item], 'other')).json()).toEqual({ inserted: 1 });
  expect((await post(Array.from({ length: 101 }, () => item))).status).toBe(
    400
  );
  expect(await db.select().from(libraryPhotoVerdicts)).toHaveLength(2);
});

it('rolls back all new rows and releases uploaded blobs if approval persistence fails', async () => {
  const assetsBefore = await db.select().from(libraryPhotos);
  const versionsBefore = await db.select().from(assetVersions);
  const stacksBefore = await db.select().from(versionStacks);
  const keysBefore = [...storage.keys()];
  const differentEdit = await sharp(jpeg)
    .blur(2)
    .jpeg({ quality: 61 })
    .toBuffer();

  await client.exec(
    'ALTER TABLE library_asset_approval_statuses ADD CONSTRAINT reject_fixture_approval CHECK (false) NOT VALID'
  );
  try {
    const response = await approve(upload({}, jpeg, differentEdit));
    expect(response.status).toBe(503);
    expect(await db.select().from(libraryPhotos)).toEqual(assetsBefore);
    expect(await db.select().from(assetVersions)).toEqual(versionsBefore);
    expect(await db.select().from(versionStacks)).toEqual(stacksBefore);
    expect([...storage.keys()]).toEqual(keysBefore);
  } finally {
    await client.exec(
      'ALTER TABLE library_asset_approval_statuses DROP CONSTRAINT reject_fixture_approval'
    );
  }
  expect((await approve(upload({}, jpeg, differentEdit))).status).toBe(200);
});

it('lists only owned approved photos and invalidates existing links on revoke', async () => {
  const list = (query = '', token?: string) =>
    approved(
      new NextRequest(`${origin}${photoPath}/approved${query}`, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      })
    );
  const edit = await sharp(jpeg)
    .modulate({ brightness: 0.6 })
    .jpeg()
    .toBuffer();
  const { assetId, versionId } = await (
    await approve(upload({}, jpeg, edit))
  ).json();
  const first = await (await list('', 'owner')).json();
  expect(first.photos[0]).toEqual({
    assetId,
    versionId,
    capturedAt: timestamp,
    editSummary: { engine: 'coreimage-auto/v1', filters: ['CIExposureAdjust'] },
  });
  expect(first.addedToday).toBe(first.photos.length);
  expect((await list()).status).toBe(401);
  expect((await list('?cursor=bad', 'owner')).status).toBe(400);
  expect(await (await list('', 'other')).json()).toMatchObject({ photos: [] });

  const own = { userId: owner, profileId: owner };
  const spoofed = { userId: other, profileId: owner };
  await revokeApprovedPhoto(spoofed, assetId);
  expect((await listApprovedPhotos(own)).photos[0]?.assetId).toBe(assetId);

  const linked = await (await list('?includeLinks=true', 'owner')).json();
  const { url } = linked.photos[0].link;
  const context = { params: Promise.resolve({ versionId }) };
  const getLinkedMedia = () =>
    media(
      new NextRequest(origin + url, {
        headers: { authorization: 'Bearer owner' },
      }),
      context
    );
  expect((await getLinkedMedia()).status).toBe(200);
  fake.webAuth.mockResolvedValueOnce({ userId: owner });
  expect((await media(new NextRequest(origin + url), context)).status).toBe(
    200
  );
  fake.webAuth.mockResolvedValueOnce({ userId: other });
  expect((await media(new NextRequest(origin + url), context)).status).toBe(
    404
  );

  const getAgentMedia = () => {
    fake.session.mockResolvedValueOnce({
      errorResponse: Response.json({ error: 'Unauthorized' }, { status: 401 }),
    });
    return media(
      new NextRequest(origin + url, {
        headers: { authorization: 'Bearer ovie' },
      }),
      context
    );
  };
  fake.ovie.mockResolvedValueOnce({
    authenticated: true,
    isAdmin: true,
    scopes: ['ovie:read'],
    subject: owner,
  });
  expect((await getAgentMedia()).status).toBe(200);
  fake.ovie.mockResolvedValueOnce({
    authenticated: true,
    isAdmin: true,
    scopes: ['ovie:write'],
    subject: owner,
  });
  expect((await getAgentMedia()).status).toBe(401);

  await revokeApprovedPhoto(own, assetId);
  expect((await getLinkedMedia()).status).toBe(404);
  expect((await (await list('', 'owner')).json()).photos).not.toEqual(
    expect.arrayContaining([expect.objectContaining({ assetId })])
  );
  expect((await listApprovedPhotos(own, assetId)).photos).toHaveLength(
    first.photos.length - 1
  );

  await db
    .update(libraryAssetApprovalStatuses)
    .set({ approvalStatus: 'draft' })
    .where(eq(libraryAssetApprovalStatuses.assetId, assetId));
  expect(
    (await listApprovedPhotos(own)).photos.some(
      photo => photo.assetId === assetId
    )
  ).toBe(false);
  expect((await getLinkedMedia()).status).toBe(404);
});
