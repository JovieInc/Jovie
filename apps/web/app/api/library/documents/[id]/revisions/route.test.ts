import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getSessionContext, listCreatorDocumentRevisions, requireAccess } =
  vi.hoisted(() => ({
    getSessionContext: vi.fn(),
    listCreatorDocumentRevisions: vi.fn(),
    requireAccess: vi.fn(),
  }));

vi.mock('@/lib/auth/session', () => ({
  getSessionContext,
  isUnauthorizedSessionError: (error: unknown) =>
    error instanceof Error && error.message === 'Unauthorized',
}));
vi.mock('@/lib/db/creator-documents/revisions', () => ({
  listCreatorDocumentRevisions,
}));
vi.mock('@/lib/creator-documents/access', () => ({
  requireCreatorDocumentAccess: requireAccess,
}));
vi.mock('@/lib/error-tracking', () => ({ captureError: vi.fn() }));

import { GET } from './route';

const documentId = '11111111-1111-4111-8111-111111111111';
const profileId = '22222222-2222-4222-8222-222222222222';

describe('/api/library/documents/[id]/revisions', () => {
  beforeEach(() => vi.clearAllMocks());

  it('scopes the revision list to the authenticated profile', async () => {
    getSessionContext.mockResolvedValueOnce({
      profile: { id: profileId },
      user: { id: 'user_1' },
    });
    listCreatorDocumentRevisions.mockResolvedValueOnce([
      { revision: 2, title: 'T', createdAt: '2026-12-05T00:00:00.000Z' },
    ]);
    const response = await GET(new Request('https://jov.ie/x'), {
      params: Promise.resolve({ id: documentId }),
    });
    expect(response.status).toBe(200);
    expect(listCreatorDocumentRevisions).toHaveBeenCalledWith(
      profileId,
      documentId
    );
    expect((await response.json()).revisions).toHaveLength(1);
  });

  it('returns 401 when unauthorized', async () => {
    getSessionContext.mockRejectedValueOnce(new Error('Unauthorized'));
    const response = await GET(new Request('https://jov.ie/x'), {
      params: Promise.resolve({ id: documentId }),
    });
    expect(response.status).toBe(401);
  });
});
