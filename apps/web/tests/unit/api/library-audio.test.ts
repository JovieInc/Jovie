import { beforeEach, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => {
  const selectLimitMock = vi.fn();
  const selectOrderByMock = vi.fn().mockReturnValue({ limit: selectLimitMock });
  const selectWhereMock = vi
    .fn()
    .mockReturnValue({ orderBy: selectOrderByMock });
  const selectInnerJoinSecondMock = vi
    .fn()
    .mockReturnValue({ where: selectWhereMock });
  const selectInnerJoinFirstMock = vi.fn().mockReturnValue({
    innerJoin: selectInnerJoinSecondMock,
  });
  const selectFromMock = vi.fn().mockReturnValue({
    innerJoin: selectInnerJoinFirstMock,
  });
  const selectMock = vi.fn().mockReturnValue({ from: selectFromMock });

  const updateReturningMock = vi.fn();
  const updateWhereMock = vi
    .fn()
    .mockReturnValue({ returning: updateReturningMock });
  const updateSetMock = vi.fn().mockReturnValue({ where: updateWhereMock });
  const updateMock = vi.fn().mockReturnValue({ set: updateSetMock });

  return {
    requireAuthMock: vi.fn(),
    getSessionContextMock: vi.fn(),
    handleUploadPresignedMock: vi.fn(),
    issueSignedTokenMock: vi.fn(),
    listReleaseRecordingsMock: vi.fn(),
    selectMock,
    selectLimitMock,
    updateMock,
    updateSetMock,
    updateReturningMock,
    revalidateTagMock: vi.fn(),
    captureErrorMock: vi.fn(),
  };
});

vi.mock('@vercel/blob/client', () => ({
  handleUploadPresigned: hoisted.handleUploadPresignedMock,
}));

vi.mock('@vercel/blob', () => ({
  issueSignedToken: hoisted.issueSignedTokenMock,
}));

vi.mock('next/cache', () => ({
  revalidateTag: hoisted.revalidateTagMock,
}));

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuth: hoisted.requireAuthMock,
}));

vi.mock('@/lib/auth/session', () => ({
  getSessionContext: hoisted.getSessionContextMock,
}));

vi.mock('@/lib/cache/tags', () => ({
  CACHE_TAGS: {
    PUBLIC_PROFILE: 'profiles-all',
    SITEMAP_CATALOG: 'sitemap-catalog',
  },
  createPublicReleasesTag: (profileId: string) =>
    `public-releases:${profileId}`,
  createReleasesTag: (userId: string, profileId: string) =>
    `releases:${userId}:${profileId}`,
  createSmartLinkContentTag: (profileId: string) =>
    `smart-link-content:${profileId}`,
}));

vi.mock('@/lib/audio/resolve-release-recording', () => ({
  listReleaseRecordings: hoisted.listReleaseRecordingsMock,
}));

vi.mock('@/lib/audio/blob-verifier', () => ({
  AudioBlobVerificationError: class AudioBlobVerificationError extends Error {},
  verifyAudioBlob: vi.fn().mockImplementation(({ fileName }) => {
    const wav = fileName.endsWith('.wav');
    return Promise.resolve({
      pathname: `jovie/audio/library/clerk_user_123/file.${wav ? 'wav' : 'mp3'}`,
      url: `https://cdn.example.com/take-me-over.${wav ? 'wav' : 'mp3'}`,
      sizeBytes: 1024,
      contentType: wav ? 'audio/wav' : 'audio/mpeg',
      formatId: wav ? 'wav' : 'mp3',
      canonicalMimeType: wav ? 'audio/wav' : 'audio/mpeg',
      bytesInspected: 1024,
      latencyMs: 1,
    });
  }),
}));

vi.mock('@/lib/db', () => ({
  db: {
    select: hoisted.selectMock,
    update: hoisted.updateMock,
  },
}));

vi.mock('@/lib/db/schema/content', () => ({
  discogReleases: {
    id: 'release.id',
    creatorProfileId: 'release.creatorProfileId',
  },
  discogReleaseTracks: {
    releaseId: 'releaseTrack.releaseId',
    recordingId: 'releaseTrack.recordingId',
    discNumber: 'releaseTrack.discNumber',
    trackNumber: 'releaseTrack.trackNumber',
  },
  discogRecordings: {
    id: 'recording.id',
    creatorProfileId: 'recording.creatorProfileId',
    previewUrl: 'recording.previewUrl',
    audioUrl: 'recording.audioUrl',
  },
}));

vi.mock('drizzle-orm', () => ({
  and: vi.fn(),
  eq: vi.fn(),
  isNull: vi.fn(),
}));

vi.mock('@/lib/error-tracking', () => ({
  captureError: hoisted.captureErrorMock,
}));

describe('library audio upload API', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.requireAuthMock.mockResolvedValue({
      userId: 'clerk_user_123',
      error: null,
    });
    hoisted.getSessionContextMock.mockResolvedValue({
      profile: { id: 'profile_123' },
    });
  });

  it('generates a Blob presigned upload URL for authenticated creators', async () => {
    hoisted.handleUploadPresignedMock.mockResolvedValue({
      type: 'blob.generate-presigned-url',
    });
    hoisted.issueSignedTokenMock.mockResolvedValue({
      delegationToken: 'delegation',
      clientSigningToken: 'signing',
      validUntil: Date.now() + 60_000,
    });

    const { POST } = await import('@/app/api/library/audio/upload-token/route');
    const response = await POST(
      new Request('http://localhost/api/library/audio/upload-token', {
        method: 'POST',
        body: JSON.stringify({ type: 'blob.generate-presigned-url' }),
      }) as never
    );

    expect(response.status).toBe(200);
    expect(hoisted.handleUploadPresignedMock).toHaveBeenCalledTimes(1);
    const options = hoisted.handleUploadPresignedMock.mock.calls[0][0];
    const { urlOptions } = await options.getSignedToken(
      'jovie/audio/library/clerk_user_123/take-me-over.mp3',
      null,
      false
    );
    expect(urlOptions.maximumSizeInBytes).toBe(150 * 1024 * 1024);
    expect(urlOptions.allowedContentTypes).toContain('audio/mpeg');
    expect(hoisted.issueSignedTokenMock).toHaveBeenCalledWith(
      expect.objectContaining({
        pathname: 'jovie/audio/library/clerk_user_123/take-me-over.mp3',
        operations: ['put'],
        maximumSizeInBytes: 150 * 1024 * 1024,
      })
    );
  });

  it('attaches uploaded audio to the recording matching the filename on an owned release', async () => {
    hoisted.listReleaseRecordingsMock.mockResolvedValue([
      {
        recordingId: 'opener',
        title: 'The Opener',
        previewUrl: null,
        audioUrl: null,
      },
      {
        recordingId: 'recording_123',
        previewUrl: null,
        audioUrl: null,
        durationMs: null,
        metadata: {},
        title: 'Take Me Over',
      },
    ]);
    hoisted.updateReturningMock.mockResolvedValue([{ id: 'recording_123' }]);

    const { POST } = await import('@/app/api/library/audio/confirm/route');
    const response = await POST(
      new Request('http://localhost/api/library/audio/confirm', {
        method: 'POST',
        body: JSON.stringify({
          releaseId: '00000000-0000-4000-8000-000000000001',
          blobUrl: 'https://cdn.example.com/take-me-over.mp3',
          blobPathname: 'library/audio/take-me-over.mp3',
          fileName: 'take-me-over.mp3',
          fileMimeType: 'audio/mpeg',
          fileSizeBytes: 1024,
        }),
      }) as never
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      recordingId: 'recording_123',
    });
    expect(hoisted.updateSetMock).toHaveBeenCalledWith(
      expect.objectContaining({
        previewUrl: 'https://cdn.example.com/take-me-over.mp3',
        audioUrl: 'https://cdn.example.com/take-me-over.mp3',
        audioFormat: 'audio/mpeg',
      })
    );
    expect(hoisted.revalidateTagMock).toHaveBeenCalledWith(
      'releases:clerk_user_123:profile_123',
      'max'
    );
    expect(hoisted.revalidateTagMock).toHaveBeenCalledWith(
      'smart-link-content:profile_123',
      'max'
    );
  });

  it('confirms a blank MIME upload using the canonical MIME from the file name', async () => {
    hoisted.listReleaseRecordingsMock.mockResolvedValue([
      {
        recordingId: 'recording_123',
        previewUrl: null,
        audioUrl: null,
        durationMs: null,
        metadata: {},
        title: 'Take Me Over',
      },
    ]);
    hoisted.updateReturningMock.mockResolvedValue([{ id: 'recording_123' }]);

    const { POST } = await import('@/app/api/library/audio/confirm/route');
    const response = await POST(
      new Request('http://localhost/api/library/audio/confirm', {
        method: 'POST',
        body: JSON.stringify({
          releaseId: '00000000-0000-4000-8000-000000000001',
          blobUrl: 'https://cdn.example.com/take-me-over.mp3',
          blobPathname: 'library/audio/take-me-over.mp3',
          fileName: 'take-me-over.mp3',
          fileMimeType: '',
          fileSizeBytes: 1024,
        }),
      }) as never
    );

    expect(response.status).toBe(200);
    expect(hoisted.updateSetMock).toHaveBeenCalledWith(
      expect.objectContaining({
        audioFormat: 'audio/mpeg',
      })
    );
  });

  it('confirms an octet-stream MIME upload using the canonical MIME', async () => {
    hoisted.listReleaseRecordingsMock.mockResolvedValue([
      {
        recordingId: 'recording_123',
        previewUrl: null,
        audioUrl: null,
        durationMs: null,
        metadata: {},
        title: 'Take Me Over',
      },
    ]);
    hoisted.updateReturningMock.mockResolvedValue([{ id: 'recording_123' }]);

    const { POST } = await import('@/app/api/library/audio/confirm/route');
    const response = await POST(
      new Request('http://localhost/api/library/audio/confirm', {
        method: 'POST',
        body: JSON.stringify({
          releaseId: '00000000-0000-4000-8000-000000000001',
          blobUrl: 'https://cdn.example.com/take-me-over.wav',
          blobPathname: 'library/audio/take-me-over.wav',
          fileName: 'take-me-over.wav',
          fileMimeType: 'application/octet-stream',
          fileSizeBytes: 1024,
        }),
      }) as never
    );

    expect(response.status).toBe(200);
    expect(hoisted.updateSetMock).toHaveBeenCalledWith(
      expect.objectContaining({
        audioFormat: 'audio/wav',
      })
    );
  });

  it('rejects a contradictory non-audio MIME even with a supported extension', async () => {
    const { POST } = await import('@/app/api/library/audio/confirm/route');
    const response = await POST(
      new Request('http://localhost/api/library/audio/confirm', {
        method: 'POST',
        body: JSON.stringify({
          releaseId: '00000000-0000-4000-8000-000000000001',
          blobUrl: 'https://cdn.example.com/take-me-over.mp3',
          blobPathname: 'library/audio/take-me-over.mp3',
          fileName: 'take-me-over.mp3',
          fileMimeType: 'text/plain',
          fileSizeBytes: 1024,
        }),
      }) as never
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: 'Unsupported audio file type',
    });
    expect(hoisted.listReleaseRecordingsMock).not.toHaveBeenCalled();
    expect(hoisted.updateMock).not.toHaveBeenCalled();
  });

  it('refuses to overwrite existing release audio', async () => {
    hoisted.listReleaseRecordingsMock.mockResolvedValue([
      {
        recordingId: 'recording_123',
        previewUrl: 'https://cdn.example.com/existing.mp3',
        audioUrl: 'https://cdn.example.com/existing.mp3',
        durationMs: 180_000,
        metadata: {},
        title: 'Take Me Over',
      },
    ]);

    const { POST } = await import('@/app/api/library/audio/confirm/route');
    const response = await POST(
      new Request('http://localhost/api/library/audio/confirm', {
        method: 'POST',
        body: JSON.stringify({
          releaseId: '00000000-0000-4000-8000-000000000001',
          blobUrl: 'https://cdn.example.com/take-me-over.mp3',
          blobPathname: 'library/audio/take-me-over.mp3',
          fileName: 'take-me-over.mp3',
          fileMimeType: 'audio/mpeg',
          fileSizeBytes: 1024,
        }),
      }) as never
    );

    expect(response.status).toBe(409);
    expect(hoisted.updateMock).not.toHaveBeenCalled();
  });

  it.each([
    { titles: ['Interlude', 'Interlude'], fileName: 'interlude.mp3' },
    { titles: ['Opener', 'Finale'], fileName: 'unknown.mp3' },
  ])(
    'leaves the release untouched when $fileName has no unique match',
    async ({ titles, fileName }) => {
      hoisted.listReleaseRecordingsMock.mockResolvedValue(
        titles.map((title, index) => ({
          recordingId: `recording_${index}`,
          title,
          previewUrl: null,
          audioUrl: null,
        }))
      );

      const { POST } = await import('@/app/api/library/audio/confirm/route');
      const response = await POST(
        new Request('http://localhost/api/library/audio/confirm', {
          method: 'POST',
          body: JSON.stringify({
            releaseId: '00000000-0000-4000-8000-000000000001',
            blobUrl: 'https://cdn.example.com/upload.mp3',
            blobPathname: 'library/audio/upload.mp3',
            fileName,
            fileMimeType: 'audio/mpeg',
          }),
        }) as never
      );

      expect(response.status).toBe(422);
      expect(hoisted.updateMock).not.toHaveBeenCalled();
      expect(hoisted.revalidateTagMock).not.toHaveBeenCalled();
    }
  );

  it('returns a conflict when another upload wins the conditional update', async () => {
    hoisted.listReleaseRecordingsMock.mockResolvedValue([
      {
        recordingId: 'recording_123',
        title: 'Take Me Over',
        previewUrl: null,
        audioUrl: null,
      },
    ]);
    hoisted.updateReturningMock.mockResolvedValue([]);

    const { POST } = await import('@/app/api/library/audio/confirm/route');
    const response = await POST(
      new Request('http://localhost/api/library/audio/confirm', {
        method: 'POST',
        body: JSON.stringify({
          releaseId: '00000000-0000-4000-8000-000000000001',
          blobUrl: 'https://cdn.example.com/take-me-over.mp3',
          blobPathname: 'library/audio/take-me-over.mp3',
          fileName: 'take-me-over.mp3',
          fileMimeType: 'audio/mpeg',
        }),
      }) as never
    );

    expect(response.status).toBe(409);
    expect(hoisted.revalidateTagMock).not.toHaveBeenCalled();
  });

  it('returns 403 without resolving or mutating a recording when the caller has no creator profile', async () => {
    hoisted.getSessionContextMock.mockResolvedValue({ profile: null });

    const { POST } = await import('@/app/api/library/audio/confirm/route');
    const response = await POST(
      new Request('http://localhost/api/library/audio/confirm', {
        method: 'POST',
        body: JSON.stringify({
          releaseId: '00000000-0000-4000-8000-000000000001',
          blobUrl: 'https://cdn.example.com/take-me-over.mp3',
          blobPathname: 'library/audio/take-me-over.mp3',
          fileName: 'take-me-over.mp3',
          fileMimeType: 'audio/mpeg',
          fileSizeBytes: 1024,
        }),
      }) as never
    );

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({
      error: 'Creator profile not found',
    });
    expect(hoisted.listReleaseRecordingsMock).not.toHaveBeenCalled();
    expect(hoisted.updateMock).not.toHaveBeenCalled();
  });

  it('returns 404 without mutating when the release is not owned by the requesting profile', async () => {
    // listReleaseRecordings scopes its join by creatorProfileId, so a
    // release owned by someone else resolves to no row — same as "not found".
    hoisted.listReleaseRecordingsMock.mockResolvedValue([]);

    const { POST } = await import('@/app/api/library/audio/confirm/route');
    const response = await POST(
      new Request('http://localhost/api/library/audio/confirm', {
        method: 'POST',
        body: JSON.stringify({
          releaseId: '00000000-0000-4000-8000-000000000002',
          blobUrl: 'https://cdn.example.com/take-me-over.mp3',
          blobPathname: 'library/audio/take-me-over.mp3',
          fileName: 'take-me-over.mp3',
          fileMimeType: 'audio/mpeg',
          fileSizeBytes: 1024,
        }),
      }) as never
    );

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({
      error: 'Release recording not found',
    });
    expect(hoisted.updateMock).not.toHaveBeenCalled();
    expect(hoisted.revalidateTagMock).not.toHaveBeenCalled();
  });
});
