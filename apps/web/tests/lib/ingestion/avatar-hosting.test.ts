import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchPinnedHttps } from '@/lib/ingestion/safe-fetch';

const captureWarningMock = vi.fn();
const loggerWarnMock = vi.fn();

vi.mock('@/lib/env-server', () => ({
  env: { BLOB_READ_WRITE_TOKEN: 'test-token' },
}));

vi.mock('@/lib/error-tracking', () => ({
  captureWarning: (...args: unknown[]) => captureWarningMock(...args),
}));

vi.mock('@/lib/utils/logger', () => ({
  logger: { warn: (...args: unknown[]) => loggerWarnMock(...args) },
}));

vi.mock('@vercel/blob', () => ({
  put: vi.fn(),
}));

vi.mock('@/lib/ingestion/magic-profile-avatar', () => ({
  maybeCopyIngestionAvatarFromLinks: vi.fn().mockResolvedValue(null),
}));

vi.mock('@/lib/ingestion/safe-fetch', () => ({
  fetchPinnedHttps: vi.fn(),
}));

import { copyAvatarToBlob } from '@/lib/ingestion/flows/avatar-hosting';

describe('avatar-hosting copyAvatarToBlob', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('handles missing content-type header without toLowerCase crash', async () => {
    // A raw byte body carries no content-type header, and unlike a Blob it
    // never supplies one, so the missing-header path is exercised directly.
    vi.mocked(fetchPinnedHttps).mockResolvedValueOnce(
      new Response(new TextEncoder().encode('avatar-bytes'), { status: 200 })
    );

    const result = await copyAvatarToBlob(
      'https://example.com/avatar.png',
      'artist'
    );

    expect(result).toBeNull();
    expect(captureWarningMock).toHaveBeenCalledOnce();
    const capturedError = captureWarningMock.mock.calls[0]?.[1];
    expect(capturedError).toBeInstanceOf(TypeError);
    expect(capturedError).toHaveProperty(
      'message',
      'Unsupported image content type'
    );
  });
});
