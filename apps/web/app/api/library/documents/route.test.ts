import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  getSessionContext,
  captureCreatorIdea,
  setCreatorDocumentRelease,
  listCreatorDocumentReleases,
  listReleaseDocuments,
  listCreatorDocuments,
  loadFirstLibraryDocumentPage,
  requireCreatorDocumentAccess,
} = vi.hoisted(() => ({
  getSessionContext: vi.fn(),
  captureCreatorIdea: vi.fn(),
  setCreatorDocumentRelease: vi.fn(),
  listCreatorDocumentReleases: vi.fn(),
  listReleaseDocuments: vi.fn(),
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
  CreatorDocumentReleaseUnavailableError: class extends Error {},
  captureCreatorIdea,
  setCreatorDocumentRelease,
  listCreatorDocumentReleases,
  listReleaseDocuments,
  listCreatorDocuments,
}));
vi.mock('@/lib/db/creator-documents/library-page', () => ({
  loadFirstLibraryDocumentPage,
}));
vi.mock('@/lib/creator-documents/access', () => ({
  requireCreatorDocumentAccess,
}));
vi.mock('@/lib/error-tracking', () => ({ captureError: vi.fn() }));

import { GET as getReleases, PATCH as patchRelease } from './releases/route';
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

describe('release attachment authorization', () => {
  const profileId = '22222222-2222-4222-8222-222222222222';
  const documentId = '11111111-1111-4111-8111-111111111111';
  const releaseId = '33333333-3333-4333-8333-333333333333';
  function request() {
    return new NextRequest('https://jov.ie/api/library/documents/releases', {
      method: 'PATCH',
      body: JSON.stringify({
        documentId,
        releaseId,
        creatorProfileId: 'forged',
      }),
    });
  }

  beforeEach(() => {
    vi.clearAllMocks();
    getSessionContext.mockResolvedValue({
      profile: { id: profileId },
      user: { id: 'user_1' },
    });
  });

  it('lists only release options for the verified profile', async () => {
    const releases = [{ id: releaseId, title: 'Release' }];
    listCreatorDocumentReleases.mockResolvedValueOnce(releases);
    const response = await getReleases(
      new NextRequest(
        'https://jov.ie/api/library/documents/releases?profileId=forged'
      )
    );
    expect(await response.json()).toEqual({ releases });
    expect(listCreatorDocumentReleases).toHaveBeenCalledWith(profileId);
  });

  it('scopes the summaries to the requested release and verified profile', async () => {
    listReleaseDocuments.mockResolvedValueOnce([]);
    const response = await getReleases(
      new NextRequest(
        `https://jov.ie/api/library/documents/releases?releaseId=${releaseId}`
      )
    );
    expect(await response.json()).toEqual({ documents: [] });
    expect(listReleaseDocuments).toHaveBeenCalledWith(profileId, releaseId);
  });

  it('uses the verified profile for a move', async () => {
    setCreatorDocumentRelease.mockResolvedValueOnce(true);
    const response = await patchRelease(request());
    expect(response.status).toBe(200);
    expect(setCreatorDocumentRelease).toHaveBeenCalledWith({
      documentId,
      releaseId,
      creatorProfileId: profileId,
    });
  });

  it('does not update an attachment if profile access is denied', async () => {
    requireCreatorDocumentAccess.mockRejectedValueOnce(
      new Error('Unauthorized')
    );
    expect((await patchRelease(request())).status).toBe(401);
    expect(setCreatorDocumentRelease).not.toHaveBeenCalled();
  });
});
