import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  getSessionContext,
  captureCreatorIdea,
  listCreatorDocuments,
  loadFirstLibraryDocumentPage,
  requireCreatorDocumentAccess,
} = vi.hoisted(() => ({
  getSessionContext: vi.fn(),
  captureCreatorIdea: vi.fn(),
  listCreatorDocuments: vi.fn(),
  loadFirstLibraryDocumentPage: vi.fn(),
  requireCreatorDocumentAccess: vi.fn(),
}));

vi.mock('@/lib/auth/session', () => ({
  getSessionContext,
  isUnauthorizedSessionError: (error: unknown) =>
    error instanceof Error && error.message === 'Unauthorized',
}));
vi.mock('@/lib/db/creator-documents/store', () => ({
  captureCreatorIdea,
  listCreatorDocuments,
}));
vi.mock('@/lib/db/creator-documents/library-page', () => ({
  loadFirstLibraryDocumentPage,
}));
vi.mock('@/lib/creator-documents/access', () => ({
  requireCreatorDocumentAccess,
}));
vi.mock('@/lib/error-tracking', () => ({ captureError: vi.fn() }));

import { GET, POST } from './route';

describe('/api/library/documents privacy boundary', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('scopes idea capture to the authenticated creator profile', async () => {
    getSessionContext.mockResolvedValueOnce({
      profile: { id: '22222222-2222-4222-8222-222222222222' },
      user: { id: 'user_1' },
    });
    captureCreatorIdea.mockResolvedValueOnce({
      documentId: '11111111-1111-4111-8111-111111111111',
      deduplicated: false,
    });

    const response = await POST(
      new Request('https://jov.ie/api/library/documents', {
        method: 'POST',
        body: JSON.stringify({
          title: 'Private idea',
          body: 'Creator-only body',
          idempotencyKey: 'capture-key-123',
          creatorProfileId: 'attacker-controlled-profile',
        }),
      })
    );

    expect(response.status).toBe(201);
    expect(captureCreatorIdea).toHaveBeenCalledWith({
      creatorProfileId: '22222222-2222-4222-8222-222222222222',
      userId: 'user_1',
      title: 'Private idea',
      body: 'Creator-only body',
      idempotencyKey: 'capture-key-123',
    });
    expect(requireCreatorDocumentAccess).toHaveBeenCalledWith({
      userId: 'user_1',
      profileId: '22222222-2222-4222-8222-222222222222',
    });
  });

  it('does not list private documents without a session', async () => {
    getSessionContext.mockRejectedValueOnce(new Error('Unauthorized'));
    const response = await GET(
      new Request('https://jov.ie/api/library/documents')
    );
    expect(response.status).toBe(401);
    expect(listCreatorDocuments).not.toHaveBeenCalled();
    expect(loadFirstLibraryDocumentPage).not.toHaveBeenCalled();
  });

  it('returns 401 when the session has no creator profile', async () => {
    getSessionContext.mockResolvedValueOnce({
      profile: null,
      user: { id: 'user_1' },
    });

    const response = await GET(
      new Request('https://jov.ie/api/library/documents')
    );

    expect(response.status).toBe(401);
    expect(requireCreatorDocumentAccess).not.toHaveBeenCalled();
    expect(loadFirstLibraryDocumentPage).not.toHaveBeenCalled();
  });

  it('loads the pinned first page after authorizing the active profile', async () => {
    const profileId = '22222222-2222-4222-8222-222222222222';
    getSessionContext.mockResolvedValueOnce({
      profile: { id: profileId },
      user: { id: 'user_1' },
    });
    loadFirstLibraryDocumentPage.mockResolvedValueOnce({
      documents: [{ isVoiceAndBrand: true }],
      nextCursor: null,
    });

    const response = await GET(
      new Request('https://jov.ie/api/library/documents')
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      documents: [{ isVoiceAndBrand: true }],
    });
    expect(loadFirstLibraryDocumentPage).toHaveBeenCalledWith(
      profileId,
      'user_1'
    );
    expect(
      requireCreatorDocumentAccess.mock.invocationCallOrder[0]
    ).toBeLessThan(loadFirstLibraryDocumentPage.mock.invocationCallOrder[0]!);
  });

  it('passes the pagination cursor through the private listing boundary', async () => {
    getSessionContext.mockResolvedValueOnce({
      profile: { id: '22222222-2222-4222-8222-222222222222' },
      user: { id: 'user_1' },
    });
    listCreatorDocuments.mockResolvedValueOnce({
      documents: [],
      nextCursor: null,
    });

    const response = await GET(
      new Request('https://jov.ie/api/library/documents?cursor=next-page')
    );

    expect(response.status).toBe(200);
    expect(listCreatorDocuments).toHaveBeenCalledWith(
      '22222222-2222-4222-8222-222222222222',
      { cursor: 'next-page' }
    );
  });

  it('returns 200 when an identical private capture is deduplicated', async () => {
    getSessionContext.mockResolvedValueOnce({
      profile: { id: '22222222-2222-4222-8222-222222222222' },
      user: { id: '33333333-3333-4333-8333-333333333333' },
    });
    captureCreatorIdea.mockResolvedValueOnce({
      documentId: '11111111-1111-4111-8111-111111111111',
      deduplicated: true,
    });

    const response = await POST(
      new Request('https://jov.ie/api/library/documents', {
        method: 'POST',
        body: JSON.stringify({
          title: 'Private idea',
          body: 'Creator-only body',
          idempotencyKey: 'capture-key-123',
        }),
      })
    );

    expect(response.status).toBe(200);
  });
});
