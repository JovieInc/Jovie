import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  getSessionContext,
  listCreatorDocumentRevisions,
  requireAccess,
  requireAuth,
} = vi.hoisted(() => ({
  getSessionContext: vi.fn(),
  listCreatorDocumentRevisions: vi.fn(),
  requireAccess: vi.fn(),
  requireAuth: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/auth/require-auth', () => ({ requireAuth }));
vi.mock('@/lib/auth/session', () => ({ getSessionContext }));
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
  beforeEach(() => {
    vi.clearAllMocks();
    requireAuth.mockResolvedValue({ userId: 'user_1', error: null });
  });

  it('scopes the revision list to the authenticated profile', async () => {
    getSessionContext.mockResolvedValueOnce({
      profile: { id: profileId },
      user: { id: 'user_1' },
    });
    listCreatorDocumentRevisions.mockResolvedValueOnce([
      { revision: 2, title: 'T', createdAt: '2026-12-05T00:00:00.000Z' },
    ]);
    const response = await GET(new Request('https://jov.ie/x') as never, {
      params: Promise.resolve({ id: documentId }),
    });
    expect(response.status).toBe(200);
    expect(listCreatorDocumentRevisions).toHaveBeenCalledWith(
      profileId,
      documentId
    );
    expect((await response.json()).revisions).toHaveLength(1);
  });

  it('returns 401 when the caller is not signed in', async () => {
    requireAuth.mockResolvedValueOnce({
      userId: null,
      error: Response.json({ error: 'Unauthorized' }, { status: 401 }),
    });
    const response = await GET(new Request('https://jov.ie/x') as never, {
      params: Promise.resolve({ id: documentId }),
    });
    expect(response.status).toBe(401);
    expect(listCreatorDocumentRevisions).not.toHaveBeenCalled();
  });
});
