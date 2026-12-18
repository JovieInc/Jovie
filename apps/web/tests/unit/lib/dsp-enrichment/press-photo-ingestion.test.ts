import { beforeEach, describe, expect, it, vi } from 'vitest';

const loggerWarnMock = vi.fn();

vi.mock('@/lib/utils/logger', () => ({
  logger: { warn: (...args: unknown[]) => loggerWarnMock(...args) },
}));

// DNS resolution and address pinning are not part of the hop policy under
// test; the pinned transport delegates each hop to the stubbed global fetch.
vi.mock('@/lib/ingestion/safe-fetch', () => ({
  fetchPinnedHttps: vi.fn((url: string, init?: RequestInit) =>
    fetch(url, init)
  ),
}));

import { downloadPressPhotoImage } from '@/lib/dsp-enrichment/jobs/press-photo-ingestion';

function redirect(location: string): Response {
  return new Response(null, { status: 302, headers: { location } });
}

function image(): Response {
  return new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), {
    status: 200,
    headers: { 'content-type': 'image/jpeg', 'content-length': '4' },
  });
}

describe('downloadPressPhotoImage redirect policy', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('refuses a chain whose second hop leaves the allowlist', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(redirect('https://attacker.example/photo.jpg'));
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      downloadPressPhotoImage('https://i.scdn.co/image/abc')
    ).resolves.toBeNull();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(loggerWarnMock).toHaveBeenCalledWith(
      '[press-photo-ingestion] Download error',
      expect.objectContaining({ error: 'Redirect host not allowed' })
    );
  });

  it('allows a legitimate two-hop CDN chain', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(redirect('https://mosaic.scdn.co/image/abc'))
      .mockResolvedValueOnce(image());
    vi.stubGlobal('fetch', fetchMock);

    const buffer = await downloadPressPhotoImage('https://i.scdn.co/image/abc');

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(buffer?.byteLength).toBe(4);
  });

  it('refuses a third hop that leaves the allowlist', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(redirect('https://mosaic.scdn.co/image/abc'))
      .mockResolvedValueOnce(redirect('http://127.0.0.1/photo.jpg'));
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      downloadPressPhotoImage('https://i.scdn.co/image/abc')
    ).resolves.toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('never fetches a URL outside the allowlist', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      downloadPressPhotoImage('https://attacker.example/photo.jpg')
    ).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses a non-image content type', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(
        new Response('<html></html>', {
          status: 200,
          headers: { 'content-type': 'text/html' },
        })
      )
    );

    await expect(
      downloadPressPhotoImage('https://i.scdn.co/image/abc')
    ).resolves.toBeNull();
  });
});
