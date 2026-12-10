import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockFetchPinnedHttps } = vi.hoisted(() => ({
  mockFetchPinnedHttps: vi.fn(),
}));

vi.mock('@/lib/ingestion/safe-fetch', () => ({
  fetchPinnedHttps: mockFetchPinnedHttps,
}));

vi.mock('@/lib/images/validate-magic-bytes', () => ({
  validateMagicBytes: vi.fn(() => true),
}));

const { downloadImage: downloadAvatar, readResponseBytesWithLimit } =
  await import('./http-client');

describe('bounded avatar downloads', () => {
  beforeEach(() => {
    mockFetchPinnedHttps.mockReset();
  });

  it('routes every redirect hop through the pinned HTTPS client', async () => {
    mockFetchPinnedHttps
      .mockResolvedValueOnce(
        new Response(null, {
          status: 302,
          headers: { location: 'https://cdn.example/avatar.png' },
        })
      )
      .mockResolvedValueOnce(
        new Response(new Uint8Array([1, 2, 3]), {
          status: 200,
          headers: { 'content-type': 'image/png' },
        })
      );

    await expect(
      downloadAvatar('https://images.example/avatar.png')
    ).resolves.toMatchObject({
      contentType: 'image/png',
      filename: 'avatar.png',
    });
    expect(mockFetchPinnedHttps).toHaveBeenNthCalledWith(
      1,
      'https://images.example/avatar.png',
      expect.objectContaining({ signal: expect.any(AbortSignal) })
    );
    expect(mockFetchPinnedHttps).toHaveBeenNthCalledWith(
      2,
      'https://cdn.example/avatar.png',
      expect.objectContaining({ signal: expect.any(AbortSignal) })
    );
  });

  it('cancels a chunked body before buffering beyond the byte cap', async () => {
    const cancel = vi.fn();
    const response = new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array([1, 2]));
          controller.enqueue(new Uint8Array([3, 4]));
        },
        cancel,
      })
    );

    await expect(readResponseBytesWithLimit(response, 3)).rejects.toThrow(
      'Response too large'
    );
    expect(cancel).toHaveBeenCalledTimes(1);
  });
});
