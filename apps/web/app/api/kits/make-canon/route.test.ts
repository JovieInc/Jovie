import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  getSessionContext: vi.fn(),
  requireKitAccess: vi.fn(),
  captureError: vi.fn(),
  makeCanon: vi.fn(),
  canonRefFromKeptShot: vi.fn(),
  rows: [] as unknown[],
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
vi.mock('@/lib/kits/kit-elements.server', () => ({ makeCanon: h.makeCanon }));
vi.mock('@/lib/kits/kit-blob.server', () => ({
  canonRefFromKeptShot: h.canonRefFromKeptShot,
  writeKitManifest: vi.fn(),
}));
vi.mock('@/lib/db', () => {
  const chain: Record<string, unknown> = {};
  for (const method of ['select', 'from', 'innerJoin', 'where'])
    chain[method] = () => chain;
  chain.limit = async () => h.rows;
  return { db: chain };
});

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

const SHOT = '55555555-5555-4555-8555-555555555555';
const ELEMENT = '66666666-6666-4666-8666-666666666666';
const REF = {
  url: 'https://blob.example.test/crop.png',
  view: 'crop',
  sha256: 'c'.repeat(64),
};

describe('POST /api/kits/make-canon', () => {
  it('locks the crop of an owned kept shot as the next element version', async () => {
    signedIn();
    h.rows = [
      {
        storageUrl: 'https://blob.example.test/shot.png',
        checksumSha256: 'a'.repeat(64),
      },
    ];
    h.canonRefFromKeptShot.mockResolvedValue(REF);
    h.makeCanon.mockResolvedValue({
      elementId: ELEMENT,
      versionId: 'v2',
      version: 2,
    });
    const crop = { x: 0.1, y: 0.1, w: 0.5, h: 0.5 };
    const response = await post(POST, '/api/kits/make-canon', {
      keptShotId: SHOT,
      elementId: ELEMENT,
      crop,
    });
    expect(response.status).toBe(201);
    expect(h.canonRefFromKeptShot).toHaveBeenCalledWith({
      profileId: PROFILE,
      keptShot: h.rows[0],
      crop,
    });
    expect(h.makeCanon.mock.calls[0]?.[0]).toMatchObject({
      profileId: PROFILE,
      keptShotId: SHOT,
      elementId: ELEMENT,
      ref: REF,
      crop,
    });
  });

  it('is a 404 for a kept shot the profile does not own', async () => {
    signedIn();
    h.rows = [];
    const response = await post(POST, '/api/kits/make-canon', {
      keptShotId: SHOT,
      elementId: ELEMENT,
    });
    expect(response.status).toBe(404);
    expect(h.makeCanon).not.toHaveBeenCalled();
  });
});
