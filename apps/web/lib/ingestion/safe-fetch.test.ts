import { Readable } from 'node:stream';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  lookup: vi.fn(),
  requestHttps: vi.fn(),
}));

vi.mock('node:dns/promises', () => ({
  lookup: mocks.lookup,
}));

vi.mock('node:https', () => ({
  request: mocks.requestHttps,
}));

const { fetchPinnedHttps } = await import('./safe-fetch');

describe('pinned HTTPS fetch', () => {
  beforeEach(() => {
    mocks.lookup.mockReset();
    mocks.requestHttps.mockReset();
  });

  it('connects to the validated address while preserving Host and SNI', async () => {
    mocks.lookup.mockResolvedValueOnce([
      { address: '93.184.216.34', family: 4 },
    ]);
    mocks.requestHttps.mockImplementationOnce(
      (
        _options: Record<string, unknown>,
        onResponse: (response: Readable) => void
      ) => {
        const response = Object.assign(Readable.from([Buffer.from('ok')]), {
          statusCode: 200,
          statusMessage: 'OK',
          headers: { 'content-type': 'text/plain' },
        });
        queueMicrotask(() => onResponse(response));
        return {
          once: vi.fn().mockReturnThis(),
          end: vi.fn(),
        };
      }
    );

    const response = await fetchPinnedHttps(
      'https://public.example:8443/path?q=1',
      { headers: { Accept: 'text/plain' } }
    );

    expect(mocks.requestHttps).toHaveBeenCalledWith(
      expect.objectContaining({
        hostname: '93.184.216.34',
        family: 4,
        servername: 'public.example',
        port: 8443,
        path: '/path?q=1',
        headers: {
          Host: 'public.example:8443',
          Accept: 'text/plain',
        },
        agent: false,
      }),
      expect.any(Function)
    );
    await expect(response.text()).resolves.toBe('ok');
  });

  it('rejects URL credentials before DNS or connection setup', async () => {
    const url = new URL('https://public.example/avatar.png');
    url.username = 'fixture';
    await expect(fetchPinnedHttps(url.href)).rejects.toThrow(
      'Invalid HTTPS URL'
    );
    expect(mocks.lookup).not.toHaveBeenCalled();
    expect(mocks.requestHttps).not.toHaveBeenCalled();
  });
});
