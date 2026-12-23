import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  getSessionContext: vi.fn(),
  requireKitAccess: vi.fn(),
  captureError: vi.fn(),
  importKitElement: vi.fn(),
  verifyFileBlob: vi.fn(),
  serverFetch: vi.fn(),
}));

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
  importKitElement: h.importKitElement,
}));
vi.mock('@/lib/kits/kit-blob.server', () => ({ writeKitManifest: vi.fn() }));
vi.mock('@/lib/http/server-fetch', () => ({ serverFetch: h.serverFetch }));
vi.mock('@/lib/media/file-blob-verifier', () => ({
  FileBlobVerificationError: class extends Error {
    constructor(readonly code: string) {
      super(code);
    }
  },
  verifyFileBlob: h.verifyFileBlob,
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

import { createHash } from 'node:crypto';
import { FileBlobVerificationError } from '@/lib/media/file-blob-verifier';
import { POST } from './route';

const KIT = '77777777-7777-4777-8777-777777777777';
const BODY = {
  kitId: KIT,
  name: 'Denim jacket',
  fileName: 'denim_jacket.png',
  fileMimeType: 'image/png',
  blobPathname: 'jovie/files/chat/clerk_1/denim.png',
};

describe('POST /api/kits/elements', () => {
  it('verifies the upload, hashes its bytes and imports it into the kit', async () => {
    signedIn();
    h.verifyFileBlob.mockResolvedValue({
      url: 'https://blob.example.test/denim.png',
      canonicalMimeType: 'image/png',
    });
    const bytes = new Uint8Array([1, 2, 3]);
    h.serverFetch.mockResolvedValue(new Response(bytes));
    h.importKitElement.mockResolvedValue({
      elementId: 'e1',
      versionId: 'v1',
      purpose: 'outfit',
    });
    const response = await post(POST, '/api/kits/elements', BODY);
    expect(response.status).toBe(201);
    expect(h.verifyFileBlob).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'clerk_1', surface: 'chat' })
    );
    expect(h.importKitElement.mock.calls[0]?.[0]).toMatchObject({
      kitId: KIT,
      fileName: 'denim_jacket.png',
      ref: {
        url: 'https://blob.example.test/denim.png',
        view: 'front',
        sha256: createHash('sha256').update(bytes).digest('hex'),
      },
      source: 'imported',
    });
  });

  it('refuses non-images and unverifiable uploads', async () => {
    signedIn();
    h.verifyFileBlob.mockResolvedValueOnce({
      url: 'https://blob.example.test/a.pdf',
      canonicalMimeType: 'application/pdf',
    });
    expect((await post(POST, '/api/kits/elements', BODY)).status).toBe(400);
    h.verifyFileBlob.mockRejectedValueOnce(
      new FileBlobVerificationError('file.blob_bytes', 'magic-bytes')
    );
    expect((await post(POST, '/api/kits/elements', BODY)).status).toBe(400);
    expect(h.importKitElement).not.toHaveBeenCalled();
  });
});
