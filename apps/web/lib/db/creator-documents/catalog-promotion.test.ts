// @vitest-environment node
import { readFile } from 'node:fs/promises';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ideaContent } from '@/lib/creator-documents/domain';

vi.mock('server-only', () => ({}));

const database = vi.hoisted(() => ({ open: null as PGlite | null }));
vi.mock('@/lib/db', async () => {
  const { PGlite } = await import('@electric-sql/pglite');
  const { drizzle } = await import('drizzle-orm/pglite');
  database.open = new PGlite({ initialMemory: 128 * 1024 * 1024 });
  return { db: drizzle(database.open) };
});

import { selectedPromotionWork } from './catalog-promotion';
import {
  listCreatorDocumentHistory,
  restoreCreatorDocumentRevision,
} from './history';
import {
  captureCreatorIdea,
  listCreatorDocuments,
  listReleaseDocuments,
  saveCreatorDocumentRevision,
  setCreatorDocumentRelease,
} from './store';

const owner = '10000000-0000-4000-8000-000000000001';
const other = '10000000-0000-4000-8000-000000000002';
const work = '20000000-0000-4000-8000-000000000001';
const namesake = '20000000-0000-4000-8000-000000000002';
const alternateRecording = '20000000-0000-4000-8000-000000000003';

describe('private promotion capture with an isolated PostgreSQL catalog', () => {
  beforeAll(async () => {
    await database.open!.exec(`
      create table discog_releases (id uuid primary key, creator_profile_id uuid, title text, slug text, deleted_at timestamp, status text, release_date timestamp);
      create table creator_documents (id uuid primary key default gen_random_uuid(), creator_profile_id uuid, title text, kind text,
        stage text default 'private_draft', current_revision int default 1, capture_idempotency_key text,
        created_at timestamptz default now(), updated_at timestamptz default now());
      create unique index capture_key on creator_documents(creator_profile_id,capture_idempotency_key) where capture_idempotency_key is not null;
      create table creator_document_revisions (document_id uuid, revision int, title text, kind text, content jsonb, plain_text text,
        schema_version int, content_hash text, created_by_user_id text, created_at timestamptz default now(), primary key(document_id,revision));
      create table library_relationships (creator_profile_id uuid, kind text, subject_type text, subject_id text, object_type text,
        object_id text, status text, evidence jsonb);
    `);
    // Apply both migrations to exercise PostgreSQL's release foreign key and revision authorship.
    for (const migration of [
      '0197_creator_document_release.sql',
      '0198_creator_document_revision_authorship.sql',
    ]) {
      await database.open!.exec(
        await readFile(
          new URL(`../../../drizzle/migrations/${migration}`, import.meta.url),
          'utf8'
        )
      );
    }
    await database.open!.query(
      "insert into discog_releases (id, creator_profile_id,title,slug,deleted_at,status) values ($1,$2,'Same title','one',null,'released'),($3,$4,'Same title','two',null,'released'),($5,$2,'Same title','alternate',null,'released')",
      [work, owner, namesake, other, alternateRecording]
    );
  }, 20_000);
  afterAll(async () => {
    await database.open?.close();
  });

  it('sets, moves, and clears the release while preserving the private revision', async () => {
    const capture = {
      creatorProfileId: owner,
      userId: 'fixture',
      title: 'Release notes',
      body: 'A draft from this release',
      idempotencyKey: 'release-document',
      releaseId: work,
    };
    await expect(
      captureCreatorIdea({ ...capture, releaseId: namesake })
    ).rejects.toThrow('Release is unavailable');
    const { documentId } = await captureCreatorIdea(capture);
    const attachment = { creatorProfileId: owner, documentId };
    const summary = {
      id: documentId,
      title: capture.title,
      kind: 'idea',
      stage: 'private_draft',
    };
    expect(await listReleaseDocuments(owner, work)).toContainEqual(summary);
    expect(await listReleaseDocuments(other, work)).toEqual([]);
    expect(
      await setCreatorDocumentRelease({ ...attachment, releaseId: namesake })
    ).toBe(false);
    expect(
      await setCreatorDocumentRelease({
        ...attachment,
        creatorProfileId: other,
        releaseId: namesake,
      })
    ).toBe(false);

    expect(
      await setCreatorDocumentRelease({
        ...attachment,
        releaseId: alternateRecording,
      })
    ).toBe(true);
    expect(await listReleaseDocuments(owner, work)).not.toContainEqual(summary);
    expect(await listReleaseDocuments(owner, alternateRecording)).toEqual([
      summary,
    ]);
    expect(await captureCreatorIdea(capture)).toEqual({
      documentId,
      deduplicated: true,
    });
    expect(await listReleaseDocuments(owner, alternateRecording)).toEqual([
      summary,
    ]);
    await database.open!.query('delete from discog_releases where id = $1', [
      alternateRecording,
    ]);

    const { documents } = await listCreatorDocuments(owner, { documentId });
    expect(documents).toMatchObject([
      {
        id: documentId,
        releaseId: null,
        currentRevision: 1,
        plainText: capture.body,
      },
    ]);
    expect(
      await setCreatorDocumentRelease({ ...attachment, releaseId: work })
    ).toBe(true);
    expect(
      await setCreatorDocumentRelease({ ...attachment, releaseId: null })
    ).toBe(true);
    expect(await listReleaseDocuments(owner, work)).not.toContainEqual(summary);
    await database.open!.query('delete from creator_documents where id = $1', [
      documentId,
    ]);
    await database.open!.query(
      "insert into discog_releases (id, creator_profile_id,title,slug,deleted_at,status) values ($1,$2,'Same title','alternate',null,'released')",
      [alternateRecording, owner]
    );
  });

  it('captures only the selected release, deduplicates, then reloads the edited private revision', async () => {
    const capture = {
      creatorProfileId: owner,
      userId: 'fixture',
      title: 'Private caption',
      body: 'A first pass',
      idempotencyKey: 'retry-key',
      catalogSelection: { profileId: owner, releaseId: work },
    };
    expect(await selectedPromotionWork(owner, namesake)).toEqual([]);
    await expect(
      captureCreatorIdea({
        ...capture,
        catalogSelection: { profileId: owner, releaseId: namesake },
      })
    ).rejects.toThrow();
    await expect(
      captureCreatorIdea({ ...capture, creatorProfileId: other })
    ).rejects.toThrow();
    expect(
      await selectedPromotionWork(owner, alternateRecording)
    ).toMatchObject([{ id: alternateRecording, slug: 'alternate' }]);
    const saved = await captureCreatorIdea(capture);
    expect((await captureCreatorIdea(capture)).documentId).toBe(
      saved.documentId
    );
    await saveCreatorDocumentRevision({
      creatorProfileId: owner,
      userId: 'fixture',
      documentId: saved.documentId,
      expectedRevision: 1,
      title: capture.title,
      kind: 'idea',
      content: ideaContent('Revised caption'),
      plainText: 'Revised caption',
    });
    const page = await listCreatorDocuments(owner);
    expect(page.documents).toHaveLength(1);
    expect(page.documents[0]).toMatchObject({
      id: saved.documentId,
      releaseId: work,
      currentRevision: 2,
      plainText: 'Revised caption',
      stage: 'private_draft',
    });
    expect((await listCreatorDocuments(other)).documents).toEqual([]);
    await database.open!.query(
      'update discog_releases set deleted_at = now() where id = $1',
      [work]
    );
    expect(await captureCreatorIdea(capture)).toEqual({
      documentId: saved.documentId,
      deduplicated: true,
    });
    await expect(
      captureCreatorIdea({ ...capture, idempotencyKey: 'different-key' })
    ).rejects.toThrow();
    const relationships = await database.open!.query(
      'select subject_id, object_id from library_relationships'
    );
    expect(relationships.rows).toEqual([
      { subject_id: saved.documentId, object_id: work },
    ]);
  });

  it('reads attributed revisions and appends a restore in PostgreSQL', async () => {
    const { documentId } = await captureCreatorIdea({
      creatorProfileId: other,
      userId: 'fixture',
      title: 'Original release notes',
      body: 'Original copy',
      idempotencyKey: 'history-fixture-key',
    });
    const scope = { creatorProfileId: other, documentId };
    await saveCreatorDocumentRevision({
      ...scope,
      userId: 'fixture',
      expectedRevision: 1,
      authorKind: 'jovie',
      title: 'New release notes',
      kind: 'idea',
      content: ideaContent('Edited copy'),
      plainText: 'Edited copy',
    });
    const older = await listCreatorDocumentHistory({
      ...scope,
      beforeRevision: 2,
    });
    expect(older.revisions).toMatchObject([
      { revision: 1, authorKind: 'creator' },
    ]);
    expect(
      (await listCreatorDocumentHistory({ ...scope, creatorProfileId: owner }))
        .revisions
    ).toEqual([]);

    await expect(
      restoreCreatorDocumentRevision({
        ...scope,
        userId: 'fixture',
        expectedRevision: 2,
        restoreRevision: 1,
      })
    ).resolves.toMatchObject({ revision: 3, plainText: 'Original copy' });
    expect((await listCreatorDocumentHistory(scope)).revisions).toMatchObject([
      { revision: 3, title: 'Original release notes', authorKind: 'creator' },
      { revision: 2, title: 'New release notes', authorKind: 'jovie' },
      { revision: 1, title: 'Original release notes', authorKind: 'creator' },
    ]);
  });
});
