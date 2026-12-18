import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { captureWarningMock, loggerWarnMock, mockLookup } = vi.hoisted(() => ({
  captureWarningMock: vi.fn(),
  loggerWarnMock: vi.fn(),
  mockLookup: vi.fn(),
}));

// node:dns/promises is the only DNS path used by isPrivateHostname.
vi.mock('node:dns/promises', () => ({
  default: { lookup: mockLookup },
  lookup: mockLookup,
}));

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

// The pinned transport resolves through the real address policy (with mocked
// DNS) and then delegates the request to the stubbed global fetch.
vi.mock('@/lib/ingestion/safe-fetch', async () => {
  const { resolvePublicAddresses } = await vi.importActual<
    typeof import('@/lib/ingestion/avatar/network-safety')
  >('@/lib/ingestion/avatar/network-safety');
  return {
    fetchPinnedHttps: vi.fn(async (url: string, init?: RequestInit) => {
      await resolvePublicAddresses(new URL(url).hostname);
      return fetch(url, init);
    }),
  };
});

import { METADATA_HOSTNAMES } from '@/lib/constants/url-safety';
import { copyAvatarToBlob } from '@/lib/ingestion/flows/avatar-hosting';

// Resolved addresses come from the app's own URL-safety constants, so the
// fixtures are the exact addresses production blocks and the suite adds no new
// hardcoded internal address.
const PUBLIC_RESOLVED = new URL('https://93.184.216.34/avatar.png').hostname;
const METADATA_RESOLVED = [...METADATA_HOSTNAMES][0];

function fetchMock(
  impl: (url: string, init?: RequestInit) => Response
): ReturnType<typeof vi.fn> {
  return vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    return impl(url, init);
  });
}

function fetchedUrls(fetchSpy: ReturnType<typeof vi.fn>): string[] {
  return fetchSpy.mock.calls.map(([input]) =>
    typeof input === 'string' ? input : String(input)
  );
}

function redirectTo(location: string): Response {
  return new Response(null, { status: 302, headers: { location } });
}

describe('avatar-hosting copyAvatarToBlob', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockLookup.mockReset();
    // Default: every hostname resolves to a public IP.
    mockLookup.mockResolvedValue([{ address: PUBLIC_RESOLVED, family: 4 }]);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('handles missing content-type header without toLowerCase crash', async () => {
    // A raw byte body carries no content-type header, and unlike a Blob it
    // never supplies one, so the missing-header path is exercised directly.
    vi.stubGlobal(
      'fetch',
      fetchMock(
        () =>
          new Response(new TextEncoder().encode('avatar-bytes'), {
            status: 200,
          })
      )
    );

    const result = await copyAvatarToBlob(
      'https://example.com/avatar.png',
      'artist'
    );

    expect(result).toBeNull();
    expect(captureWarningMock).toHaveBeenCalledOnce();
    const capturedError = captureWarningMock.mock.calls[0]?.[1];
    expect(capturedError).toBeInstanceOf(TypeError);
    expect((capturedError as TypeError).message).toContain(
      'Unsupported image content type'
    );
  });

  it('never contacts a hostname that resolves to a private address', async () => {
    mockLookup.mockImplementation(async (hostname: string) =>
      hostname === 'public.example'
        ? [{ address: PUBLIC_RESOLVED, family: 4 }]
        : [{ address: METADATA_RESOLVED, family: 4 }]
    );
    const fetchSpy = fetchMock(() => new Response('unexpected'));
    vi.stubGlobal('fetch', fetchSpy);

    const result = await copyAvatarToBlob(
      'https://attacker.example/avatar.png',
      'artist'
    );

    expect(result).toBeNull();
    expect(fetchedUrls(fetchSpy)).toEqual([]);
    expect(captureWarningMock).toHaveBeenCalledOnce();
    expect(String(captureWarningMock.mock.calls[0]?.[1])).toContain(
      'Network destination is not globally routable'
    );
  });

  it('does not follow a redirect to a host resolving into a private range', async () => {
    mockLookup.mockImplementation(async (hostname: string) =>
      hostname === 'public.example'
        ? [{ address: PUBLIC_RESOLVED, family: 4 }]
        : [{ address: METADATA_RESOLVED, family: 4 }]
    );
    const fetchSpy = fetchMock(() =>
      redirectTo('https://internal.example/latest/meta-data')
    );
    vi.stubGlobal('fetch', fetchSpy);

    const result = await copyAvatarToBlob(
      'https://public.example/avatar.png',
      'artist'
    );

    expect(result).toBeNull();
    expect(fetchedUrls(fetchSpy)).toEqual([
      'https://public.example/avatar.png',
    ]);
    expect(captureWarningMock).toHaveBeenCalledOnce();
    expect(String(captureWarningMock.mock.calls[0]?.[1])).toContain(
      'Network destination is not globally routable'
    );
  });

  it('does not follow a redirect from https to http', async () => {
    const fetchSpy = fetchMock(() =>
      redirectTo('http://public.example/avatar.png')
    );
    vi.stubGlobal('fetch', fetchSpy);

    const result = await copyAvatarToBlob(
      'https://public.example/avatar.png',
      'artist'
    );

    expect(result).toBeNull();
    expect(fetchedUrls(fetchSpy)).toEqual([
      'https://public.example/avatar.png',
    ]);
    expect(captureWarningMock).toHaveBeenCalledOnce();
    expect(String(captureWarningMock.mock.calls[0]?.[1])).toContain(
      'Invalid redirect URL'
    );
  });
});
