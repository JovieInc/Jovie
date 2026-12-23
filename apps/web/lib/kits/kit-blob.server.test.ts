// @vitest-environment node
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  put: vi.fn(),
  serverFetch: vi.fn(),
  configured: false,
}));

vi.mock('server-only', () => ({}));
vi.mock('@vercel/blob', () => ({ put: h.put }));
vi.mock('@/lib/blob-config', () => ({
  isBlobStorageConfigured: () => h.configured,
  getBlobCommandOptions: () => ({}),
}));
vi.mock('@/lib/env-server', () => ({ env: { NODE_ENV: 'test' } }));
vi.mock('@/lib/http/server-fetch', () => ({ serverFetch: h.serverFetch }));

const { canonRefFromKeptShot, writeKitManifest } = await import(
  './kit-blob.server'
);

beforeEach(() => {
  vi.clearAllMocks();
  h.configured = false;
});

describe('kit blob storage', () => {
  it('writes manifests to a content-addressed, immutable, CDN-cached path', async () => {
    h.configured = true;
    h.put.mockResolvedValue({
      pathname: 'kits/p/elements/e/v2-abc.json',
      url: 'https://blob.example.test/v2.json',
    });
    const stored = await writeKitManifest({
      profileId: 'p',
      elementId: 'e',
      version: 2,
      sha256: 'abc',
      body: '{}',
    });
    expect(stored).toEqual({
      storageKey: 'kits/p/elements/e/v2-abc.json',
      storageUrl: 'https://blob.example.test/v2.json',
    });
    expect(h.put).toHaveBeenCalledWith(
      'kits/p/elements/e/v2-abc.json',
      '{}',
      expect.objectContaining({
        addRandomSuffix: false,
        allowOverwrite: false,
        cacheControlMaxAge: 31_536_000,
        contentType: 'application/json',
      })
    );
  });

  it('uses the kept shot itself when there is no crop', async () => {
    const ref = await canonRefFromKeptShot({
      profileId: 'p',
      keptShot: {
        storageUrl: 'https://blob.example.test/s.png',
        checksumSha256: 'a'.repeat(64),
      },
      crop: null,
    });
    expect(ref).toEqual({
      url: 'https://blob.example.test/s.png',
      view: 'kept',
      sha256: 'a'.repeat(64),
    });
    expect(h.serverFetch).not.toHaveBeenCalled();
  });

  it('cuts and stores the crop of the kept shot', async () => {
    h.configured = true;
    h.put.mockImplementation(async (pathname: string) => ({
      pathname,
      url: `https://blob.example.test/${pathname}`,
    }));
    const source = await sharp({
      create: {
        width: 10,
        height: 20,
        channels: 3,
        background: { r: 200, g: 10, b: 10 },
      },
    })
      .png()
      .toBuffer();
    h.serverFetch.mockResolvedValue(new Response(source));
    const ref = await canonRefFromKeptShot({
      profileId: 'p',
      keptShot: {
        storageUrl: 'https://blob.example.test/s.png',
        checksumSha256: 'a'.repeat(64),
      },
      crop: { x: 0.5, y: 0.5, w: 0.5, h: 0.5 },
    });
    const [pathname, body] = h.put.mock.calls[0] as [string, Buffer];
    expect(ref).toEqual({
      url: `https://blob.example.test/${pathname}`,
      view: 'crop',
      sha256: createHash('sha256').update(body).digest('hex'),
    });
    expect(pathname).toBe(`kits/p/canon/${ref.sha256}.png`);
    expect(await sharp(body).metadata()).toMatchObject({
      width: 5,
      height: 10,
    });
  });

  it('refuses an unavailable source image', async () => {
    h.serverFetch.mockResolvedValue(new Response('gone', { status: 404 }));
    await expect(
      canonRefFromKeptShot({
        profileId: 'p',
        keptShot: {
          storageUrl: 'https://blob.example.test/s.png',
          checksumSha256: 'a'.repeat(64),
        },
        crop: { x: 0, y: 0, w: 1, h: 1 },
      })
    ).rejects.toThrow(/unavailable/);
  });
});
