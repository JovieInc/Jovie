import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { mockIsPrivateHostname } = vi.hoisted(() => ({
  mockIsPrivateHostname: vi.fn(),
}));

vi.mock('@/lib/env-public', () => ({
  publicEnv: { NEXT_PUBLIC_PROFILE_URL: 'https://jov.ie' },
}));

vi.mock('@/lib/ingestion/avatar/network-safety', () => ({
  isPrivateHostname: mockIsPrivateHostname,
}));

vi.mock('@/lib/utils/logger', () => ({
  logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
}));

import { checkLink } from './link-check';

const mockFetch = vi.fn();

describe('checkLink', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFetch.mockReset();
    mockIsPrivateHostname.mockResolvedValue(false);
    vi.stubGlobal('fetch', mockFetch);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    [200, 'working'],
    [404, 'broken'],
    [410, 'broken'],
    [403, 'unknown'],
    [429, 'unknown'],
    [500, 'unknown'],
    [503, 'unknown'],
  ])('reads HTTP %i as %s', async (status, expected) => {
    mockFetch.mockResolvedValue(new Response('page', { status }));

    expect(await checkLink('https://jov.ie/tim/neon-sky')).toBe(expected);
  });

  it('asks once more after a server error', async () => {
    mockFetch
      .mockResolvedValueOnce(new Response('busy', { status: 503 }))
      .mockResolvedValueOnce(new Response('page', { status: 200 }));

    expect(await checkLink('https://jov.ie/tim/neon-sky')).toBe('working');
  });

  it('follows a redirect to the page it lands on', async () => {
    mockFetch
      .mockResolvedValueOnce(
        new Response(null, { status: 307, headers: { location: '/tim/gone' } })
      )
      .mockResolvedValueOnce(new Response('missing', { status: 404 }));

    expect(await checkLink('https://jov.ie/tim/old')).toBe('broken');
    expect(String(mockFetch.mock.calls[1]?.[0])).toBe(
      'https://jov.ie/tim/gone'
    );
  });

  it('gives up on a redirect loop without calling the page broken', async () => {
    mockFetch.mockImplementation(
      async () =>
        new Response(null, { status: 302, headers: { location: '/tim' } })
    );

    expect(await checkLink('https://jov.ie/tim')).toBe('unknown');
    expect(mockFetch).toHaveBeenCalledTimes(4);
  });

  it('reports no answer as unknown', async () => {
    mockFetch.mockRejectedValue(new Error('timeout'));

    expect(await checkLink('https://jov.ie/tim')).toBe('unknown');
  });

  it('calls an unusable address broken', async () => {
    expect(await checkLink('not a link')).toBe('broken');
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it.each(['http://169.254.169.254/latest', 'http://open.spotify.com/album/1'])(
    'never requests %s',
    async url => {
      expect(await checkLink(url)).toBe('unknown');
      expect(mockFetch).not.toHaveBeenCalled();
    }
  );

  it('never requests an address that carries a login', async () => {
    const url = new URL('https://jov.ie/tim');
    url.username = 'someone';

    expect(await checkLink(url.toString())).toBe('unknown');
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('never follows a redirect to a private host', async () => {
    mockIsPrivateHostname.mockImplementation(
      async (host: string) => host === 'inside.example.com'
    );
    mockFetch.mockResolvedValue(
      new Response(null, {
        status: 302,
        headers: { location: 'https://inside.example.com/' },
      })
    );

    expect(await checkLink('https://open.spotify.com/album/1')).toBe('unknown');
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });
});
