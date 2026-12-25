import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  getSessionContext,
  requireWorkVersionAccess,
  listWorkVersions,
  createAssetVersion,
  verifyAudioBlob,
  captureError,
} = vi.hoisted(() => ({
  getSessionContext: vi.fn(),
  requireWorkVersionAccess: vi.fn(),
  listWorkVersions: vi.fn(),
  createAssetVersion: vi.fn(),
  verifyAudioBlob: vi.fn(),
  captureError: vi.fn(),
}));

vi.mock('@/lib/auth/session', () => ({
  getSessionContext,
  isUnauthorizedSessionError: (error: unknown) =>
    error instanceof Error && error.message === 'Unauthorized',
}));
vi.mock('@/lib/library/version-stacks.server', () => ({
  createAssetVersion,
  listWorkVersions,
  requireWorkVersionAccess,
}));
vi.mock('@/lib/audio/blob-verifier', async () => {
  class AudioBlobVerificationError extends Error {
    readonly code: string;
    readonly rule: string;
    readonly cta = { label: 'Choose another file', action: 'pick_another' };
    constructor(code: string, rule: string) {
      super('Audio upload could not be verified.');
      this.code = code;
      this.rule = rule;
    }
  }
  return { AudioBlobVerificationError, verifyAudioBlob };
});
vi.mock('@/lib/error-tracking', () => ({ captureError }));

import { AudioBlobVerificationError } from '@/lib/audio/blob-verifier';
import { WorkVersionError } from '@/lib/library/version-stacks';
import { GET, POST } from './route';

const PROFILE_ID = '22222222-2222-4222-8222-222222222222';
const USER_ID = '33333333-3333-4333-8333-333333333333';
const CLERK_ID = 'user_clerk_1';
const WORK_ID = '44444444-4444-4444-8444-444444444444';
const CHECKSUM = 'a'.repeat(64);

function session() {
  getSessionContext.mockResolvedValueOnce({
    profile: { id: PROFILE_ID },
    user: { id: USER_ID },
    clerkUserId: CLERK_ID,
  });
}

function postBody(overrides: Record<string, unknown> = {}) {
  return {
    workType: 'recording',
    workId: WORK_ID,
    role: 'mix',
    origin: 'recorded',
    checksumSha256: CHECKSUM,
    blobUrl: 'https://blob.example.com/jovie/audio/library/x/mix.wav',
    blobPathname: `jovie/audio/library/${CLERK_ID}/mix.wav`,
    fileName: 'mix.wav',
    fileMimeType: 'audio/wav',
    ...overrides,
  };
}

function post(body: unknown) {
  return POST(
    new NextRequest('https://jov.ie/api/library/versions', {
      method: 'POST',
      body: JSON.stringify(body),
    })
  );
}

function get(query: string) {
  return GET(new NextRequest(`https://jov.ie/api/library/versions?${query}`));
}

const VERIFIED_BLOB = {
  url: 'https://blob.example.com/verified/mix.wav',
  pathname: `jovie/audio/library/${CLERK_ID}/mix.wav`,
  canonicalMimeType: 'audio/wav',
  sizeBytes: 1234,
};

describe('/api/library/versions privacy boundary', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('denies access before a profile is selected', async () => {
    getSessionContext.mockResolvedValueOnce({
      user: { id: 'user-1' },
      profile: null,
    });
    const response = await get(`workType=recording&workId=${WORK_ID}`);
    expect(response.status).toBe(401);
    expect(getSessionContext).toHaveBeenCalledWith();
    expect(listWorkVersions).not.toHaveBeenCalled();
  });

  it('does not list versions without a session', async () => {
    getSessionContext.mockRejectedValueOnce(new Error('Unauthorized'));
    const response = await get(`workType=recording&workId=${WORK_ID}`);
    expect(response.status).toBe(401);
    expect(listWorkVersions).not.toHaveBeenCalled();
  });

  it('does not create versions without a session', async () => {
    getSessionContext.mockRejectedValueOnce(new Error('Unauthorized'));
    const response = await post(postBody());
    expect(response.status).toBe(401);
    expect(verifyAudioBlob).not.toHaveBeenCalled();
    expect(createAssetVersion).not.toHaveBeenCalled();
  });

  it('rejects a session whose profile access check fails', async () => {
    session();
    requireWorkVersionAccess.mockRejectedValueOnce(new Error('Unauthorized'));
    const response = await post(postBody());
    expect(response.status).toBe(401);
    expect(requireWorkVersionAccess).toHaveBeenCalledWith({
      userId: USER_ID,
      profileId: PROFILE_ID,
    });
    expect(createAssetVersion).not.toHaveBeenCalled();
  });

  it('lists versions for the session profile only', async () => {
    session();
    listWorkVersions.mockResolvedValueOnce({ source: 'legacy', versions: [] });
    const response = await get(
      `workType=release&workId=${WORK_ID}&profileId=attacker`
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toMatch(/no-store/);
    expect(listWorkVersions).toHaveBeenCalledWith(PROFILE_ID, {
      workType: 'release',
      workId: WORK_ID,
    });
  });

  it('rejects an invalid work reference', async () => {
    session();
    const response = await get('workType=playlist&workId=nope');
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: 'Choose a release or recording',
    });
    expect(listWorkVersions).not.toHaveBeenCalled();
  });

  it('verifies the blob as the session user and stores verified facts', async () => {
    session();
    verifyAudioBlob.mockResolvedValueOnce(VERIFIED_BLOB);
    createAssetVersion.mockResolvedValueOnce({
      created: true,
      version: { id: 'v1' },
    });
    const response = await post(
      postBody({
        creatorProfileId: 'attacker-profile',
        storageUrl: 'https://evil.example.com/x.wav',
        sizeBytes: 999_999_999,
      })
    );
    expect(response.status).toBe(201);
    expect(verifyAudioBlob).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: CLERK_ID,
        surface: 'library',
        blobPathname: `jovie/audio/library/${CLERK_ID}/mix.wav`,
      })
    );
    const input = createAssetVersion.mock.calls[0][0];
    expect(input).toMatchObject({
      profileId: PROFILE_ID,
      actorUserId: USER_ID,
      work: { workType: 'recording', workId: WORK_ID },
      storageKey: VERIFIED_BLOB.pathname,
      storageUrl: VERIFIED_BLOB.url,
      mimeType: 'audio/wav',
      sizeBytes: 1234,
      checksumSha256: CHECKSUM,
    });
    expect(JSON.stringify(input)).not.toContain('attacker-profile');
    expect(JSON.stringify(input)).not.toContain('evil.example.com');
  });

  it('answers 200 for an existing identical version', async () => {
    session();
    verifyAudioBlob.mockResolvedValueOnce(VERIFIED_BLOB);
    createAssetVersion.mockResolvedValueOnce({
      created: false,
      version: { id: 'v1' },
    });
    const response = await post(postBody());
    expect(response.status).toBe(200);
  });

  it('requires a checksum before touching the blob', async () => {
    session();
    const response = await post(postBody({ checksumSha256: undefined }));
    expect(response.status).toBe(400);
    expect(verifyAudioBlob).not.toHaveBeenCalled();
    expect(createAssetVersion).not.toHaveBeenCalled();
  });

  it('reports a blob that fails verification', async () => {
    session();
    verifyAudioBlob.mockRejectedValueOnce(
      new AudioBlobVerificationError('audio.blob_ownership', 'prefix')
    );
    const response = await post(postBody());
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: 'audio.blob_ownership',
    });
    expect(createAssetVersion).not.toHaveBeenCalled();
  });

  it.each([
    ['work_not_found', 404],
    ['parent_invalid', 400],
    ['stack_full', 409],
    ['storage_key_in_use', 409],
  ] as const)('maps %s to %i', async (code, status) => {
    session();
    verifyAudioBlob.mockResolvedValueOnce(VERIFIED_BLOB);
    createAssetVersion.mockRejectedValueOnce(
      new WorkVersionError(code, 'refused')
    );
    const response = await post(postBody());
    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({ code });
  });

  it('hides unexpected failures', async () => {
    session();
    listWorkVersions.mockRejectedValueOnce(new Error('db exploded'));
    const response = await get(`workType=recording&workId=${WORK_ID}`);
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: 'Unable to load versions',
    });
    expect(captureError).toHaveBeenCalled();
  });
});
