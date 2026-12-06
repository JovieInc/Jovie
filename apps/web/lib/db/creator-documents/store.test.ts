import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PgDialect } from 'drizzle-orm/pg-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { execute, select } = vi.hoisted(() => ({
  execute: vi.fn(),
  select: vi.fn(),
}));

vi.mock('@/lib/db', () => ({
  db: {
    execute,
    select,
  },
}));

import { restoreCreatorDocumentRevision } from './history';
import {
  addCreatorRevisionClaim,
  approveCreatorRevisionForCapture,
  captureCreatorIdea,
  completeCreatorEvidenceReview,
  listCreatorDocuments,
  saveCreatorDocumentRevision,
} from './store';

describe('creator document persistence boundaries', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const documentScope = {
    creatorProfileId: '22222222-2222-4222-8222-222222222222',
    documentId: '11111111-1111-4111-8111-111111111111',
    userId: 'user_1',
    expectedRevision: 4,
  };
  const snapshot = {
    title: 'Earlier title',
    kind: 'idea' as const,
    content: { type: 'doc' as const, content: [] },
    plainText: '',
  };

  it.each(['creator', 'jovie', 'automation'] as const)(
    'appends an attributed %s revision and returns to private draft',
    async authorKind => {
      execute.mockResolvedValueOnce({ rows: [{ revision: 5 }] });
      await expect(
        saveCreatorDocumentRevision({
          ...documentScope,
          ...snapshot,
          authorKind,
        })
      ).resolves.toBe(5);
      const statement = new PgDialect().sqlToQuery(execute.mock.calls[0][0]);
      expect(statement.sql).toContain('"author_kind"');
      expect(statement.sql).toContain(`"stage" = 'private_draft'`);
      expect(statement.params.slice(-2)).toEqual([authorKind, 'user_1']);
    }
  );

  function restoreQuery(rows: (typeof snapshot)[]) {
    const query = {
      from: vi.fn().mockReturnThis(),
      innerJoin: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue(rows),
    };
    select.mockReturnValueOnce(query);
    return query;
  }

  it('restores a scoped snapshot as a new creator revision', async () => {
    const query = restoreQuery([snapshot]);
    execute.mockResolvedValueOnce({ rows: [{ revision: 5 }] });
    await expect(
      restoreCreatorDocumentRevision({ ...documentScope, restoreRevision: 2 })
    ).resolves.toEqual({ ...snapshot, revision: 5 });
    const dialect = new PgDialect();
    expect(dialect.sqlToQuery(query.where.mock.calls[0][0]).params).toEqual([
      documentScope.creatorProfileId,
      documentScope.documentId,
      2,
    ]);
    const statement = dialect.sqlToQuery(execute.mock.calls[0][0]);
    expect(statement.params).toContain(snapshot.title);
    expect(statement.params).toContain(documentScope.expectedRevision);
    expect(statement.params.slice(-2)).toEqual(['creator', 'user_1']);
    expect(statement.sql).not.toMatch(/delete from/i);
  });

  it('does not write for an inaccessible revision and rejects a stale restore', async () => {
    restoreQuery([]);
    await expect(
      restoreCreatorDocumentRevision({ ...documentScope, restoreRevision: 2 })
    ).resolves.toBeNull();
    expect(execute).not.toHaveBeenCalled();

    restoreQuery([snapshot]);
    execute.mockResolvedValueOnce({ rows: [] });
    await expect(
      restoreCreatorDocumentRevision({ ...documentScope, restoreRevision: 2 })
    ).rejects.toMatchObject({ code: 'revision_conflict' });
  });

  it('deduplicates capture while repairing a missing first revision', async () => {
    execute.mockResolvedValueOnce({
      rows: [
        {
          documentId: '11111111-1111-4111-8111-111111111111',
          created: false,
        },
      ],
    });

    await expect(
      captureCreatorIdea({
        creatorProfileId: '22222222-2222-4222-8222-222222222222',
        userId: 'user_1',
        title: 'Same idea',
        body: 'Captured twice',
        idempotencyKey: 'capture-key-123',
      })
    ).resolves.toEqual({
      documentId: '11111111-1111-4111-8111-111111111111',
      deduplicated: true,
    });
    expect(execute).toHaveBeenCalledOnce();
    const source = await readFile(
      join(process.cwd(), 'lib/db/creator-documents/store.ts'),
      'utf8'
    );
    const capture = source.slice(
      source.indexOf('export async function captureCreatorIdea'),
      source.indexOf('export async function saveCreatorDocumentRevision')
    );
    expect(capture).toContain('inserted_document');
    expect(capture).toContain('inserted_revision');
    expect(capture).toContain('do update set');
    expect(capture).toContain('(xmax = 0) as created');
    expect(capture.match(/await db\.execute/g)).toHaveLength(1);
  });

  it('fails closed when an exact evidence-backed script is not eligible', async () => {
    execute.mockResolvedValueOnce({ rows: [] });
    await expect(
      approveCreatorRevisionForCapture({
        creatorProfileId: '22222222-2222-4222-8222-222222222222',
        userId: 'user_1',
        documentId: '11111111-1111-4111-8111-111111111111',
        revision: 3,
      })
    ).rejects.toThrow('current evidence-backed script');
  });

  it('locks the current document before approval side effects', async () => {
    const source = await readFile(
      join(process.cwd(), 'lib/db/creator-documents/store.ts'),
      'utf8'
    );
    const approval = source.slice(
      source.indexOf('export async function approveCreatorRevisionForCapture'),
      source.indexOf('export async function completeCreatorEvidenceReview')
    );

    expect(approval).toContain('with locked_document as');
    expect(approval).toContain('for update');
    expect(approval.match(/and claim\.kind = 'fact'/g)).toHaveLength(1);
  });

  it('allows evidence review when a script has no factual claims', async () => {
    execute.mockResolvedValueOnce({ rows: [{ outcome: 'updated' }] });
    await expect(
      completeCreatorEvidenceReview({
        creatorProfileId: '22222222-2222-4222-8222-222222222222',
        documentId: '11111111-1111-4111-8111-111111111111',
        revision: 3,
      })
    ).resolves.toBeUndefined();

    const migration = await readFile(
      join(process.cwd(), 'drizzle/migrations/0095_neat_hannibal_king.sql'),
      'utf8'
    );
    const reviewFunction = migration.slice(
      migration.indexOf(
        'CREATE OR REPLACE FUNCTION complete_creator_evidence_review'
      ),
      migration.indexOf(
        'CREATE OR REPLACE FUNCTION enforce_creator_approval_integrity'
      )
    );
    expect(reviewFunction).toContain('FOR UPDATE');
    expect(reviewFunction.match(/claim\.kind = 'fact'/g)).toHaveLength(1);
    expect(reviewFunction).toContain("RETURN 'evidence_incomplete'");
  });

  it('uses stable cursor pagination instead of truncating the library', async () => {
    const source = await readFile(
      join(process.cwd(), 'lib/db/creator-documents/document-queries.ts'),
      'utf8'
    );
    const listing = source.slice(
      source.indexOf('export async function listCreatorDocuments'),
      source.indexOf('export function listCreatorDocumentReleases')
    );

    expect(listing).toContain('CREATOR_DOCUMENT_PAGE_SIZE + 1');
    expect(listing).toContain('nextCursor');
    expect(listing).toContain('desc(creatorDocuments.id)');
    expect(listing).toContain('createdAtCursor');
    expect(listing).toContain('creatorDocuments.createdAt');
    expect(listing).toContain('::text');
    expect(listing).toContain('::timestamptz');
    expect(listing).not.toContain('.limit(100)');
  });

  it('rejects malformed UUID cursor ids before querying PostgreSQL', async () => {
    const malformedCursor = Buffer.from(
      JSON.stringify({
        createdAt: '2026-08-18T00:00:00.000Z',
        id: '------------------------------------',
      })
    ).toString('base64url');
    await expect(
      listCreatorDocuments('22222222-2222-4222-8222-222222222222', {
        cursor: malformedCursor,
      })
    ).rejects.toThrow('Invalid creator document cursor');

    expect(execute).not.toHaveBeenCalled();
  });

  it('creates only a handoff boundary after exact-revision approval', async () => {
    execute.mockResolvedValueOnce({
      rows: [{ id: '11111111-1111-4111-8111-111111111111' }],
    });
    await expect(
      approveCreatorRevisionForCapture({
        creatorProfileId: '22222222-2222-4222-8222-222222222222',
        userId: 'user_1',
        documentId: '11111111-1111-4111-8111-111111111111',
        revision: 3,
      })
    ).resolves.toBeUndefined();

    const source = await readFile(
      join(process.cwd(), 'lib/db/creator-documents/store.ts'),
      'utf8'
    );
    const approval = source.slice(
      source.indexOf('export async function approveCreatorRevisionForCapture'),
      source.indexOf('export async function completeCreatorEvidenceReview')
    );
    expect(approval).toContain('on conflict (document_id, revision_id)');
    expect(approval).toContain('do nothing');
    expect(approval).not.toContain('approved_by_user_id = excluded');
    expect(approval).toContain('completed_retry');
    expect(approval).toContain("locked_document.stage = 'capture_ready'");
  });

  it('fails closed when factual evidence review is incomplete', async () => {
    execute.mockResolvedValueOnce({
      rows: [{ outcome: 'evidence_incomplete' }],
    });
    await expect(
      completeCreatorEvidenceReview({
        creatorProfileId: '22222222-2222-4222-8222-222222222222',
        documentId: '11111111-1111-4111-8111-111111111111',
        revision: 3,
      })
    ).rejects.toThrow('Every factual script claim needs supporting evidence');
  });

  it('reports a stale evidence-review request as a revision conflict', async () => {
    execute.mockResolvedValueOnce({
      rows: [{ outcome: 'revision_conflict' }],
    });
    await expect(
      completeCreatorEvidenceReview({
        creatorProfileId: '22222222-2222-4222-8222-222222222222',
        documentId: '11111111-1111-4111-8111-111111111111',
        revision: 3,
      })
    ).rejects.toThrow('Document changed in another session');
  });

  it('rejects claim mutation after the ledger is frozen', async () => {
    execute.mockResolvedValueOnce({
      rows: [
        {
          id: null,
          currentRevision: 3,
          stage: 'evidence_review',
          revisionExists: true,
          sourceAccessible: true,
        },
      ],
    });
    await expect(
      addCreatorRevisionClaim({
        creatorProfileId: '22222222-2222-4222-8222-222222222222',
        userId: '33333333-3333-4333-8333-333333333333',
        documentId: '11111111-1111-4111-8111-111111111111',
        revision: 3,
        idempotencyKey: '55555555-5555-4555-8555-555555555555',
        claimText: 'A frozen claim',
        kind: 'fact',
        evidenceState: 'supported',
        sourceRecordId: '44444444-4444-4444-8444-444444444444',
      })
    ).rejects.toThrow('Claim ledger is frozen for review');
  });

  it('resolves an exact claim retry before checking the current ledger stage', async () => {
    const source = await readFile(
      join(process.cwd(), 'lib/db/creator-documents/store.ts'),
      'utf8'
    );
    const claimWrite = source.slice(
      source.indexOf('export async function addCreatorRevisionClaim'),
      source.length
    );
    expect(claimWrite).toContain('), existing as (');
    expect(claimWrite).toContain('claim.idempotency_key');
    expect(claimWrite).toContain('(select id from existing)');
    expect(claimWrite.indexOf('), existing as (')).toBeLessThan(
      claimWrite.indexOf('), inserted as (')
    );
  });

  it('distinguishes an inaccessible claim source from a stale revision', async () => {
    execute.mockResolvedValueOnce({
      rows: [
        {
          id: null,
          currentRevision: 3,
          stage: 'private_draft',
          revisionExists: true,
          sourceAccessible: false,
        },
      ],
    });
    await expect(
      addCreatorRevisionClaim({
        creatorProfileId: '22222222-2222-4222-8222-222222222222',
        userId: '33333333-3333-4333-8333-333333333333',
        documentId: '11111111-1111-4111-8111-111111111111',
        revision: 3,
        idempotencyKey: '55555555-5555-4555-8555-555555555555',
        claimText: 'A sourced claim',
        kind: 'fact',
        evidenceState: 'supported',
        sourceRecordId: '44444444-4444-4444-8444-444444444444',
      })
    ).rejects.toMatchObject({
      code: 'claim_source_inaccessible',
      message: 'Evidence source is inaccessible',
    });
  });

  it('rejects a claim when the document row is missing', async () => {
    execute.mockResolvedValueOnce({ rows: [] });
    await expect(
      addCreatorRevisionClaim({
        creatorProfileId: '22222222-2222-4222-8222-222222222222',
        userId: '33333333-3333-4333-8333-333333333333',
        documentId: '11111111-1111-4111-8111-111111111111',
        revision: 3,
        idempotencyKey: '55555555-5555-4555-8555-555555555555',
        claimText: 'A claim without a document',
        kind: 'fact',
        evidenceState: 'supported',
        sourceRecordId: '44444444-4444-4444-8444-444444444444',
      })
    ).rejects.toMatchObject({
      code: 'claim_ineligible',
      message: 'Claim does not belong to the current document revision',
    });
  });

  it('rejects an optimistic revision conflict', async () => {
    execute.mockResolvedValueOnce({ rows: [{ revision: 9 }] });
    await expect(
      saveCreatorDocumentRevision({
        creatorProfileId: '22222222-2222-4222-8222-222222222222',
        userId: '33333333-3333-4333-8333-333333333333',
        documentId: '11111111-1111-4111-8111-111111111111',
        expectedRevision: 3,
        title: 'Conflicting revision',
        kind: 'script',
        content: { type: 'doc', content: [{ type: 'paragraph' }] },
        plainText: 'Conflicting revision',
      })
    ).rejects.toThrow('Document changed in another session');
  });

  it('uses the same canonical content hash contract for every revision', async () => {
    const source = await readFile(
      join(process.cwd(), 'lib/db/creator-documents/store.ts'),
      'utf8'
    );
    const save = source.slice(
      source.indexOf('export async function saveCreatorDocumentRevision'),
      source.indexOf('export async function approveCreatorRevisionForCapture')
    );

    expect(save).toContain('hashRevision({');
    expect(save).toContain('title: input.title');
    expect(save).toContain('kind: input.kind');
    expect(save).toContain('content: input.content');
    expect(save).not.toContain('hashRevision(input)');
  });
});
