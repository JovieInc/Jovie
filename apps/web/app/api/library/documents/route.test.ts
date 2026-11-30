import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  getSessionContext,
  captureCreatorIdea,
  listCreatorDocuments,
  requireCreatorDocumentAccess,
  recordOnboardingPrivateDraftValue,
} = vi.hoisted(() => ({
  getSessionContext: vi.fn(),
  captureCreatorIdea: vi.fn(),
  listCreatorDocuments: vi.fn(),
  requireCreatorDocumentAccess: vi.fn(),
  recordOnboardingPrivateDraftValue: vi.fn(),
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
vi.mock('@/lib/creator-documents/access', () => ({
  requireCreatorDocumentAccess,
}));
vi.mock('@/lib/db/creator-documents/onboarding-first-value', () => ({
  recordOnboardingPrivateDraftValue,
}));
vi.mock('@/lib/error-tracking', () => ({ captureError: vi.fn() }));

import { CatalogSelectionUnavailable } from '@/lib/db/creator-documents/catalog-promotion';
import { GET, POST } from './route';

describe('/api/library/documents privacy boundary', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireCreatorDocumentAccess.mockResolvedValue(undefined);
    recordOnboardingPrivateDraftValue.mockResolvedValue(undefined);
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
    expect(recordOnboardingPrivateDraftValue).not.toHaveBeenCalled();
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
  const promotion = {
    title: 'Promotion for New Light',
    body: 'A reviewed caption about my work',
    idempotencyKey: 'accepted-preview-123',
    catalogSelection: {
      profileId: '22222222-2222-4222-8222-222222222222',
      releaseId: '44444444-4444-4444-8444-444444444444',
    },
  };
  const savePromotion = () =>
    POST(
      new Request('https://jov.ie/api/library/documents', {
        method: 'POST',
        body: JSON.stringify(promotion),
      })
    );
  const ownerSession = () =>
    getSessionContext.mockResolvedValue({
      profile: { id: promotion.catalogSelection.profileId },
      user: { id: 'owner', email: 'artist@example.org' },
    });

  it.each([false, true])(
    'measures only persisted source-backed preview acceptance, including retry=%s',
    async deduplicated => {
      ownerSession();
      captureCreatorIdea.mockResolvedValueOnce({
        documentId: 'saved-private-document',
        deduplicated,
      });
      const response = await savePromotion();
      expect(response.status).toBe(deduplicated ? 200 : 201);
      expect(requireCreatorDocumentAccess).toHaveBeenCalledWith({
        profileId: promotion.catalogSelection.profileId,
        userId: 'owner',
        ownerOnly: true,
      });
      expect(recordOnboardingPrivateDraftValue).toHaveBeenCalledWith({
        profileId: promotion.catalogSelection.profileId,
        userId: 'owner',
        documentId: 'saved-private-document',
        releaseId: promotion.catalogSelection.releaseId,
      });
      expect(captureCreatorIdea.mock.invocationCallOrder[0]).toBeLessThan(
        recordOnboardingPrivateDraftValue.mock.invocationCallOrder[0]
      );
    }
  );

  it('does not count a forged or foreign source that the durable capture rejects', async () => {
    ownerSession();
    captureCreatorIdea.mockRejectedValueOnce(new CatalogSelectionUnavailable());
    expect((await savePromotion()).status).toBe(404);
    expect(recordOnboardingPrivateDraftValue).not.toHaveBeenCalled();
  });

  it('does not save or count a manager using the owner-only promotion action', async () => {
    ownerSession();
    requireCreatorDocumentAccess
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('Unauthorized'));
    expect((await savePromotion()).status).toBe(401);
    expect(captureCreatorIdea).not.toHaveBeenCalled();
    expect(recordOnboardingPrivateDraftValue).not.toHaveBeenCalled();
  });

  it('does not count a save that failed to persist', async () => {
    ownerSession();
    captureCreatorIdea.mockRejectedValueOnce(new Error('save unavailable'));
    expect((await savePromotion()).status).toBe(500);
    expect(recordOnboardingPrivateDraftValue).not.toHaveBeenCalled();
  });
});
