import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  getSessionContext: vi.fn(),
  requireKitAccess: vi.fn(),
  captureError: vi.fn(),
  setKitElementPurpose: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/auth/session', () => ({
  getSessionContext: h.getSessionContext,
  isUnauthorizedSessionError: (error: unknown) =>
    error instanceof Error && error.message === 'Unauthorized',
}));
vi.mock('@/lib/error-tracking', () => ({ captureError: h.captureError }));
vi.mock('@/lib/kits/kit-artboard.server', () => ({
  KitArtboardEditError: class extends Error {
    constructor(readonly reason: string) {
      super(reason);
    }
  },
}));
vi.mock('@/lib/kits/kit-library.server', () => ({
  KitLibraryError: class extends Error {
    constructor(
      readonly code: string,
      message: string
    ) {
      super(message);
    }
  },
  requireKitAccess: h.requireKitAccess,
}));
vi.mock('@/lib/kits/kit-elements.server', () => ({
  setKitElementPurpose: h.setKitElementPurpose,
}));

const PROFILE = '22222222-2222-4222-8222-222222222222';
const USER = '33333333-3333-4333-8333-333333333333';

function signedIn() {
  h.getSessionContext.mockResolvedValue({
    profile: { id: PROFILE },
    user: { id: USER },
    clerkUserId: 'clerk_1',
  });
}

function post(
  handler: (request: NextRequest) => Promise<Response>,
  url: string,
  body: unknown
) {
  return handler(
    new NextRequest(`https://jov.ie${url}`, {
      method: 'POST',
      body: JSON.stringify(body),
    })
  );
}

beforeEach(() => vi.clearAllMocks());

import { KitLibraryError } from '@/lib/kits/kit-library.server';
import { POST } from './route';

const ELEMENT = '44444444-4444-4444-8444-444444444444';

describe('POST /api/kits/elements/purpose', () => {
  it('retags one element for the active profile', async () => {
    signedIn();
    h.setKitElementPurpose.mockResolvedValue({
      elementId: ELEMENT,
      purpose: 'avoid',
      elementType: 'style',
    });
    const response = await post(POST, '/api/kits/elements/purpose', {
      elementId: ELEMENT,
      purpose: 'avoid',
    });
    expect(response.status).toBe(200);
    expect(h.setKitElementPurpose).toHaveBeenCalledWith({
      profileId: PROFILE,
      actorUserId: USER,
      elementId: ELEMENT,
      purpose: 'avoid',
    });
  });

  it('rejects unknown tags and maps a missing element to 404', async () => {
    signedIn();
    expect(
      (
        await post(POST, '/api/kits/elements/purpose', {
          elementId: ELEMENT,
          purpose: 'layer',
        })
      ).status
    ).toBe(400);
    h.setKitElementPurpose.mockRejectedValue(
      new KitLibraryError('element_not_found', 'Missing')
    );
    expect(
      (
        await post(POST, '/api/kits/elements/purpose', {
          elementId: ELEMENT,
          purpose: 'prop',
        })
      ).status
    ).toBe(404);
  });
});
