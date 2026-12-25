import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  getSessionContext: vi.fn(),
  requireKitAccess: vi.fn(),
  captureError: vi.fn(),
  createKit: vi.fn(),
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
  createKit: h.createKit,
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

import { POST } from './route';

describe('POST /api/kits', () => {
  it('creates a kit for the active profile', async () => {
    signedIn();
    h.createKit.mockResolvedValue({ id: 'kit-1', name: 'Spring' });
    const response = await post(POST, '/api/kits', { name: ' Spring ' });
    expect(response.status).toBe(201);
    expect(h.createKit).toHaveBeenCalledWith({
      profileId: PROFILE,
      actorUserId: USER,
      name: 'Spring',
    });
  });

  it('rejects an empty name and signed-out callers', async () => {
    signedIn();
    expect((await post(POST, '/api/kits', { name: '' })).status).toBe(400);
    h.getSessionContext.mockRejectedValue(new Error('Unauthorized'));
    expect((await post(POST, '/api/kits', { name: 'Spring' })).status).toBe(
      401
    );
    expect(h.createKit).not.toHaveBeenCalled();
  });
});
