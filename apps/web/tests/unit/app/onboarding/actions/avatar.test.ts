import { describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  buildThemeWithProfileAccent: vi.fn(),
  fetchPinnedHttps: vi.fn((url: string, init?: RequestInit) =>
    fetch(url, init)
  ),
  withDbSessionTx: vi.fn(),
}));

vi.mock('@sentry/nextjs', () => ({
  getClient: vi.fn(() => undefined),
  addBreadcrumb: vi.fn(),
  captureMessage: vi.fn(),
  captureException: vi.fn(),
}));

vi.mock('drizzle-orm', () => ({
  eq: vi.fn(),
}));

vi.mock('@/lib/auth/session', () => ({
  withDbSessionTx: mocks.withDbSessionTx,
}));

vi.mock('@/lib/db/schema/profiles', () => ({
  creatorProfiles: {},
  profilePhotos: {},
}));

vi.mock('@/lib/profile/profile-theme.server', () => ({
  buildThemeWithProfileAccent: mocks.buildThemeWithProfileAccent,
}));

// The pinned transport resolves hosts before connecting; no test may touch DNS
// or the network, so it delegates to the stubbed global fetch.
vi.mock('@/lib/ingestion/safe-fetch', () => ({
  fetchPinnedHttps: mocks.fetchPinnedHttps,
}));

describe('getSafeUploadUrl', () => {
  it('builds upload URL from NEXT_PUBLIC_APP_URL', async () => {
    vi.resetModules();
    vi.doMock('@/lib/env-public', () => ({
      publicEnv: {
        NEXT_PUBLIC_APP_URL: 'https://jov.ie',
        NEXT_PUBLIC_PROFILE_HOSTNAME: 'jov.ie',
      },
    }));

    const { getSafeUploadUrl } = await import(
      '../../../../../app/onboarding/actions/avatar'
    );

    expect(await getSafeUploadUrl()).toBe('https://jov.ie/api/images/upload');
  });

  it('throws for invalid NEXT_PUBLIC_APP_URL', async () => {
    vi.resetModules();
    vi.doMock('@/lib/env-public', () => ({
      publicEnv: {
        NEXT_PUBLIC_APP_URL: 'not-a-url',
        NEXT_PUBLIC_PROFILE_HOSTNAME: 'jov.ie',
      },
    }));

    const { getSafeUploadUrl } = await import(
      '../../../../../app/onboarding/actions/avatar'
    );

    await expect(getSafeUploadUrl()).rejects.toThrow(
      'Invalid base URL for avatar upload'
    );
  });
});

describe('remote avatar source policy in the action', () => {
  async function loadAction() {
    vi.resetModules();
    vi.doMock('@/lib/env-public', () => ({
      publicEnv: {
        NEXT_PUBLIC_APP_URL: 'https://jov.ie',
        NEXT_PUBLIC_PROFILE_HOSTNAME: 'jov.ie',
      },
    }));
    return import('../../../../../app/onboarding/actions/avatar');
  }

  it.each([
    ['plain HTTP', 'http://lh3.googleusercontent.com/a/avatar'],
    ['localhost over HTTP', 'http://localhost:3000/avatar.png'],
    ['localhost over HTTPS', 'https://localhost/avatar.png'],
    ['loopback over HTTPS', 'https://127.0.0.1/avatar.png'],
  ])('never contacts a production server for %s', async (_name, imageUrl) => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('NODE_ENV', 'production');

    try {
      const { uploadRemoteAvatar } = await loadAction();
      const result = await uploadRemoteAvatar({
        imageUrl,
        cookieHeader: null,
        maxRetries: 1,
      });

      expect(result).toBeNull();
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
    }
  });

  it('still accepts a local HTTP avatar outside production', async () => {
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        new Response(
          new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
          { status: 200, headers: { 'content-type': 'image/png' } }
        )
    );
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('NODE_ENV', 'development');

    try {
      const { uploadRemoteAvatar } = await loadAction();
      await uploadRemoteAvatar({
        imageUrl: 'http://localhost:3000/avatar.png',
        cookieHeader: null,
        maxRetries: 1,
      });

      expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
        'http://localhost:3000/avatar.png'
      );
      // Development keeps the plain fetch; the hardened transport is
      // HTTPS-only and would refuse this URL.
      expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({
        redirect: 'follow',
      });
    } finally {
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
    }
  });
});

describe('handleBackgroundAvatarUpload', () => {
  it('finishes download, upload, and accent extraction before transaction entry', async () => {
    vi.resetModules();
    vi.doMock('@/lib/env-public', () => ({
      publicEnv: {
        NEXT_PUBLIC_APP_URL: 'https://jov.ie',
        NEXT_PUBLIC_PROFILE_HOSTNAME: 'jov.ie',
      },
    }));

    const events: string[] = [];
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(async () => {
        events.push('download');
        return new Response(
          new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
          { status: 200, headers: { 'content-type': 'image/png' } }
        );
      })
      .mockImplementationOnce(async () => {
        events.push('upload');
        return Response.json({
          blobUrl: 'https://example.public.blob.vercel-storage.com/avatar.png',
          photoId: 'photo-1',
        });
      });
    vi.stubGlobal('fetch', fetchMock);

    const tx = {
      select: vi.fn(() => ({
        from: vi.fn(() => ({
          where: vi.fn(() => ({
            limit: vi
              .fn()
              .mockResolvedValue([
                { avatarUrl: null, avatarLockedByUser: false },
              ]),
          })),
        })),
      })),
      update: vi.fn(() => ({
        set: vi.fn(() => ({
          where: vi.fn().mockResolvedValue(undefined),
        })),
      })),
    };
    const precomputedTheme = {
      profileAccent: {
        version: 1 as const,
        primaryHex: '#123456',
        sourceUrl: 'https://example.public.blob.vercel-storage.com/avatar.png',
      },
    };
    mocks.buildThemeWithProfileAccent.mockImplementation(async () => {
      events.push('accent');
      return precomputedTheme;
    });
    mocks.withDbSessionTx.mockImplementation(
      async (callback: (transaction: typeof tx) => Promise<unknown>) => {
        events.push('transaction');
        return callback(tx);
      }
    );
    const { handleBackgroundAvatarUpload } = await import(
      '../../../../../app/onboarding/actions/avatar'
    );
    await handleBackgroundAvatarUpload(
      'profile-1',
      'https://i.scdn.co/image/avatar',
      'session=cookie'
    );

    expect(events).toEqual(['download', 'upload', 'accent', 'transaction']);
    // The download goes through the pinned transport, which resolves hosts
    // itself, connects only to validated addresses, and follows redirects one
    // hop at a time under the byte cap.
    expect(mocks.fetchPinnedHttps).toHaveBeenCalledTimes(1);
    expect(mocks.fetchPinnedHttps.mock.calls[0]?.[0]).toBe(
      'https://i.scdn.co/image/avatar'
    );
    expect(mocks.buildThemeWithProfileAccent).toHaveBeenCalledTimes(1);
    expect(tx.update).toHaveBeenCalledTimes(2);

    vi.unstubAllGlobals();
  });
});
