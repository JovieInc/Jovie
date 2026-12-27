// @vitest-environment node
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const database = vi.hoisted(() => ({ open: null as PGlite | null }));
vi.mock('@/lib/db', async () => {
  const { PGlite } = await import('@electric-sql/pglite');
  const { drizzle } = await import('drizzle-orm/pglite');
  database.open = new PGlite({ initialMemory: 128 * 1024 * 1024 });
  await database.open.waitReady;
  return { db: drizzle(database.open) };
});

import { ideaContent } from '@/lib/creator-documents/domain';
import { VOICE_AND_BRAND_KEY } from './document-queries';
import { loadLibraryDocuments } from './library-page';
import {
  deleteCreatorDocument,
  listCreatorDocuments,
  saveCreatorDocumentRevision,
} from './store';

const owner = '10000000-0000-4000-8000-000000000001';
const foreign = '10000000-0000-4000-8000-000000000002';
const userId = 'creator-user';
const releaseId = '40000000-0000-4000-8000-000000000001';
const target = '20000000-0000-4000-8000-000000000001';

beforeAll(async () => {
  await database.open!.exec(`
    create table discog_releases (id uuid primary key, creator_profile_id uuid);
    create table creator_documents (
      id uuid primary key default gen_random_uuid(), creator_profile_id uuid,
      title text, kind text, stage text default 'private_draft',
      current_revision int default 1, created_at timestamptz default now(),
      updated_at timestamptz default now(), capture_idempotency_key text, release_id uuid
    );
    create unique index creator_capture_key on creator_documents
      (creator_profile_id, capture_idempotency_key) where capture_idempotency_key is not null;
    create table creator_document_revisions (
      document_id uuid, revision int, content jsonb, plain_text text,
      title text, kind text, schema_version int, content_hash text,
      created_by_user_id text, primary key (document_id, revision)
    );
  `);
  await database.open!.query(
    "insert into creator_documents (id, creator_profile_id, title, kind, current_revision, created_at, release_id) values ($1,$2,'Target','idea',2,'2025-01-01',$3)",
    [target, owner, releaseId]
  );
  await database.open!.query(
    "insert into creator_documents (creator_profile_id, title, kind) select $1,'Other','idea' from generate_series(1,51)",
    [owner]
  );
  await database.open!.exec(
    "insert into creator_document_revisions (document_id, revision, content, plain_text) select id,current_revision,'{}'::jsonb,title from creator_documents"
  );
});
afterAll(async () => {
  await database.open?.close();
});

it('reopens the exact revision beyond 50 documents while preserving the list cursor and profile boundary', async () => {
  const first = await loadLibraryDocuments(owner, null, userId);
  expect(first.documents).toHaveLength(51);
  expect(first.documents.map(item => item.id)).not.toContain(target);
  const reopened = await loadLibraryDocuments(owner, target, userId);
  expect(reopened.nextCursor).toBe(first.nextCursor);
  expect(reopened.documents.at(-1)).toMatchObject({
    id: target,
    releaseId,
    currentRevision: 2,
    plainText: 'Target',
    stage: 'private_draft',
  });
  const otherPage = await loadLibraryDocuments(foreign, target, userId);
  expect(otherPage.documents).toHaveLength(1);
  expect(otherPage.documents[0]).toMatchObject({ isVoiceAndBrand: true });
  expect(otherPage.documents[0]?.id).not.toBe(first.documents[0]?.id);
  const missing = await loadLibraryDocuments(
    owner,
    '30000000-0000-4000-8000-000000000001',
    userId
  );
  expect(missing.documents).toHaveLength(51);
});

it('pins a single editable document on concurrent first use without changing pagination', async () => {
  const profileId = '10000000-0000-4000-8000-000000000003';
  const [first, concurrent] = await Promise.all([
    loadLibraryDocuments(profileId, null, userId),
    loadLibraryDocuments(profileId, null, userId),
  ]);

  expect(first.documents).toHaveLength(1);
  const [voice] = first.documents;
  expect(voice).toMatchObject({
    title: 'Voice and brand',
    isVoiceAndBrand: true,
    plainText: expect.stringContaining('What I never post'),
  });
  expect(concurrent.documents).toEqual(first.documents);

  const body = 'Never use exclamation marks';
  await saveCreatorDocumentRevision({
    creatorProfileId: profileId,
    userId,
    documentId: voice!.id,
    expectedRevision: 1,
    title: voice!.title,
    kind: voice!.kind,
    content: ideaContent(body),
    plainText: body,
  });
  const reloaded = await loadLibraryDocuments(profileId, null, userId);
  expect(reloaded.documents).toMatchObject([
    {
      id: voice!.id,
      currentRevision: 2,
      plainText: body,
      isVoiceAndBrand: true,
    },
  ]);

  const ordinaryPage = await listCreatorDocuments(owner);
  expect(ordinaryPage.nextCursor).not.toBeNull();
  const older = await listCreatorDocuments(owner, {
    cursor: ordinaryPage.nextCursor,
  });
  expect(older.documents).toHaveLength(2);
  expect(older.documents.every(document => !document.isVoiceAndBrand)).toBe(
    true
  );
});

it('deletes only a matching unpinned document and its restricted dependents', async () => {
  const profile = crypto.randomUUID();
  const db = database.open!;
  await db.exec(`
 CREATE TABLE creator_revision_approvals(id uuid primary key, document_id uuid references creator_documents(id) on delete restrict);
 CREATE TABLE creator_capture_handoffs(id uuid primary key, document_id uuid references creator_documents(id) on delete restrict, approval_id uuid references creator_revision_approvals(id) on delete restrict);
 `);
  const {
    rows: [{ id }],
  } = await db.query<{ id: string }>(
    "insert into creator_documents (creator_profile_id,title,kind,capture_idempotency_key) values ($1,'Notebook','idea',$2) returning id",
    [profile, VOICE_AND_BRAND_KEY]
  );
  await db.query('insert into creator_revision_approvals values ($1,$1)', [id]);
  await db.query('insert into creator_capture_handoffs values ($1,$1,$1)', [
    id,
  ]);
  expect(await deleteCreatorDocument(profile, id)).toBe(false);
  await db.query(
    'update creator_documents set capture_idempotency_key=null where id=$1',
    [id]
  );
  expect(await deleteCreatorDocument(foreign, id)).toBe(false);
  expect(await deleteCreatorDocument(profile, id)).toBe(true);
  expect(await deleteCreatorDocument(profile, id)).toBe(false);
});
