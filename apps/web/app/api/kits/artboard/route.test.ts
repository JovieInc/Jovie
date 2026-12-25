import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  getSessionContext,
  requireKitAccess,
  openKitArtboard,
  editKitArtboard,
  readKitCollection,
  captureError,
} = vi.hoisted(() => ({
  getSessionContext: vi.fn(),
  requireKitAccess: vi.fn(),
  openKitArtboard: vi.fn(),
  editKitArtboard: vi.fn(),
  readKitCollection: vi.fn(),
  captureError: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/auth/session', () => ({
  getSessionContext,
  isUnauthorizedSessionError: (error: unknown) =>
    error instanceof Error && error.message === 'Unauthorized',
}));
vi.mock('@/lib/kits/kit-library.server', async () => {
  class KitLibraryError extends Error {
    constructor(
      readonly code: string,
      message: string
    ) {
      super(message);
    }
  }
  return { KitLibraryError, readKitCollection, requireKitAccess };
});
vi.mock('@/lib/kits/kit-artboard.server', async () => {
  class KitArtboardEditError extends Error {
    constructor(readonly reason: string) {
      super(reason);
    }
  }
  return { KitArtboardEditError, editKitArtboard, openKitArtboard };
});
vi.mock('@/lib/error-tracking', () => ({ captureError }));

import { KitArtboardEditError } from '@/lib/kits/kit-artboard.server';
import { KitLibraryError } from '@/lib/kits/kit-library.server';
import { GET, POST } from './route';

const PROFILE = '22222222-2222-4222-8222-222222222222';
const USER = '33333333-3333-4333-8333-333333333333';
const KIT = '44444444-4444-4444-8444-444444444444';

function signedIn() {
  getSessionContext.mockResolvedValue({
    profile: { id: PROFILE },
    user: { id: USER },
    clerkUserId: 'clerk_1',
  });
}

function post(body: unknown) {
  return POST(
    new NextRequest('https://jov.ie/api/kits/artboard', {
      method: 'POST',
      body: JSON.stringify(body),
    })
  );
}

beforeEach(() => vi.clearAllMocks());

describe('/api/kits/artboard', () => {
  it('refuses signed-out callers', async () => {
    getSessionContext.mockRejectedValue(new Error('Unauthorized'));
    const response = await GET(
      new NextRequest(`https://jov.ie/api/kits/artboard?kitId=${KIT}`)
    );
    expect(response.status).toBe(401);
    expect(openKitArtboard).not.toHaveBeenCalled();
  });

  it('opens the board for the active profile only', async () => {
    signedIn();
    openKitArtboard.mockResolvedValue({ artboardId: 'b', kitId: KIT });
    readKitCollection.mockResolvedValue({
      kit: { id: KIT, name: 'Kit' },
      elements: [],
      keptShots: [],
    });
    const response = await GET(
      new NextRequest(`https://jov.ie/api/kits/artboard?kitId=${KIT}`)
    );
    expect(response.status).toBe(200);
    expect(requireKitAccess).toHaveBeenCalledWith({
      userId: USER,
      profileId: PROFILE,
    });
    expect(openKitArtboard).toHaveBeenCalledWith({
      profileId: PROFILE,
      actorUserId: USER,
      kitId: KIT,
    });
    expect(readKitCollection).toHaveBeenCalledWith(PROFILE, KIT);
  });

  it('maps a missing kit to 404 and a stale edit to 409', async () => {
    signedIn();
    openKitArtboard.mockRejectedValue(
      new KitLibraryError('kit_not_found', 'Kit not found')
    );
    readKitCollection.mockResolvedValue({});
    expect(
      (
        await GET(
          new NextRequest(`https://jov.ie/api/kits/artboard?kitId=${KIT}`)
        )
      ).status
    ).toBe(404);

    editKitArtboard.mockRejectedValue(
      new KitArtboardEditError('stale-revision')
    );
    const response = await post({
      kitId: KIT,
      edit: {
        expectedRevision: 1,
        operation: { type: 'decide', frameId: 'a', decision: 'kept' },
      },
    });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: 'stale-revision' });
  });

  it('rejects a body without a kit id before touching the board', async () => {
    signedIn();
    const response = await post({ edit: {} });
    expect(response.status).toBe(400);
    expect(editKitArtboard).not.toHaveBeenCalled();
  });
});
