import { head } from '@vercel/blob';
import { afterEach, expect, it, vi } from 'vitest';
import { inspectOwnedBlob } from './blob-inspection';

vi.mock('@vercel/blob', () => ({ head: vi.fn() }));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('bounds the byte-range request to ten seconds', async () => {
  const pathname = 'uploads/owner/audio.wav';
  const url = 'https://example.com/audio.wav';
  vi.mocked(head).mockResolvedValue({
    pathname,
    url,
    downloadUrl: url,
    size: 2,
    contentType: 'audio/wav',
    contentDisposition: 'inline',
    cacheControl: '',
    etag: 'test-etag',
    uploadedAt: new Date('2026-12-01T00:00:00Z'),
  });
  const signal = new AbortController().signal;
  const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(signal);
  const fetch = vi.fn().mockResolvedValue(new Response(new Uint8Array([1, 2])));
  vi.stubGlobal('fetch', fetch);
  const reject = () => {
    throw new Error('Unexpected blob rejection');
  };

  const result = await inspectOwnedBlob({
    blobPathname: pathname,
    expectedPathPrefix: 'uploads/owner/',
    maxSizeBytes: 10,
    maxBytesToInspect: 2,
    onOwnershipError: reject,
    onInvalidSize: reject,
    onUnreadable: reject,
  });

  expect(timeout).toHaveBeenCalledExactlyOnceWith(10_000);
  expect(fetch).toHaveBeenCalledExactlyOnceWith(url, {
    signal,
    headers: { Range: 'bytes=0-1' },
  });
  expect(result.bytes).toEqual(new Uint8Array([1, 2]));
});
