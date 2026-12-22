import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  drop: {} as Record<string, unknown>,
  assetReads: vi.fn(),
  limit: vi.fn(),
  cookie: undefined as string | undefined,
}));

const SECRET_ASSET = {
  itemId: 'item-1',
  releaseId: 'release-1',
  title: 'Private title',
  artistName: 'Artist',
  slug: 'private-title',
  releaseType: 'single',
  releaseDate: null,
  previewUrl: 'https://cdn.example.test/private.mp3',
  recordingLyrics: 'private lyrics',
  includeLyrics: true,
};

vi.mock('@/lib/db', () => ({
  db: {
    select: () => {
      const chain = {
        from: () => chain,
        innerJoin: () => chain,
        leftJoin: () => chain,
        where: () => chain,
        limit: async () => [
          { drop: h.drop, artistName: 'Artist', artistHandle: 'artist' },
        ],
        orderBy: async () => {
          h.assetReads();
          return [SECRET_ASSET];
        },
      };
      return chain;
    },
  },
}));

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: () => (h.cookie === undefined ? undefined : { value: h.cookie }),
  }),
}));

vi.mock('@/lib/rate-limit/public-anonymous-limiters', () => ({
  libraryDropUnlockLimiter: { limit: h.limit },
}));

import { NextRequest } from 'next/server';
import { POST } from '@/app/api/library/share-drops/[token]/unlock/route';
import { hasLibraryShareDropAccess } from '@/lib/library-share/access';
import { LIBRARY_SHARE_DROP_COOKIE } from '@/lib/library-share/constants';
import { hashLibrarySharePassphrase } from '@/lib/library-share/passphrase';
import { buildLibraryShareDropPublicView } from '@/lib/library-share/service';

const TOKEN = 'drop-token';

const unlock = (passphrase: string, token = TOKEN) =>
  POST(
    new NextRequest(`https://jov.ie/api/library/share-drops/${token}/unlock`, {
      method: 'POST',
      body: JSON.stringify({ passphrase }),
    }),
    { params: Promise.resolve({ token }) }
  );

describe('a passphrase drop stays closed until the server has checked it', () => {
  beforeEach(() => {
    h.cookie = undefined;
    h.assetReads.mockClear();
    h.limit.mockReset().mockResolvedValue({
      success: true,
      limit: 10,
      remaining: 9,
      reset: new Date(Date.now() + 60_000),
    });
    h.drop = {
      id: 'drop-1',
      token: TOKEN,
      title: 'Listening session',
      message: 'private message',
      isActive: true,
      expiresAt: null,
      passphraseHash: hashLibrarySharePassphrase('open sesame'),
    };
  });

  it.each([
    ['no cookie', undefined],
    ['the token from the link itself', TOKEN],
    ['a made-up signature', `${'0'.repeat(64)}.${Date.now() + 1e6}`],
  ])('sends no contents with %s', async (_name, cookie) => {
    h.cookie = cookie;
    const view = await buildLibraryShareDropPublicView(TOKEN);

    expect(view).toMatchObject({ assets: [], message: null });
    await expect(hasLibraryShareDropAccess(TOKEN)).resolves.toBe(false);
    expect(JSON.stringify(view)).not.toMatch(/private/i);
    expect(h.assetReads).not.toHaveBeenCalled();
  });

  it('sends the contents after the right passphrase, for that drop only', async () => {
    const response = await unlock('open sesame');
    const cookie = response.cookies.get(LIBRARY_SHARE_DROP_COOKIE)?.value;

    expect(response.status).toBe(200);
    expect(cookie).not.toContain(TOKEN);
    h.cookie = cookie;
    await expect(hasLibraryShareDropAccess(TOKEN)).resolves.toBe(true);
    await expect(buildLibraryShareDropPublicView(TOKEN)).resolves.toMatchObject(
      {
        message: 'private message',
        assets: [{ title: 'Private title' }],
      }
    );

    h.drop.passphraseHash = hashLibrarySharePassphrase('changed');
    await expect(buildLibraryShareDropPublicView(TOKEN)).resolves.toMatchObject(
      { assets: [] }
    );
  });

  it('sets no cookie for a wrong passphrase or once tries run out', async () => {
    const wrong = await unlock('wrong');
    expect(wrong.status).toBe(401);
    expect(wrong.cookies.get(LIBRARY_SHARE_DROP_COOKIE)).toBeUndefined();

    h.limit.mockResolvedValue({
      success: false,
      limit: 10,
      remaining: 0,
      reset: new Date(Date.now() + 60_000),
    });
    const limited = await unlock('open sesame');
    expect(limited.status).toBe(429);
    expect(limited.cookies.get(LIBRARY_SHARE_DROP_COOKIE)).toBeUndefined();
  });

  it('opens a drop that has no passphrase', async () => {
    h.drop.passphraseHash = null;
    await expect(buildLibraryShareDropPublicView(TOKEN)).resolves.toMatchObject(
      { assets: [{ title: 'Private title' }] }
    );
  });
});
