import { createRequire } from 'node:module';
import { describe, expect, it, vi } from 'vitest';
import fixture from '../lib/synthetic/crawl-content-fixture.json';

const require = createRequire(import.meta.url);
interface SurfaceOptions {
  publicProfileHandle?: string;
  linkedReleaseHandle?: string;
  requiredReleasePath?: string;
}
const { publicSurfaceOptionsFromEnvironment } =
  require('./vercel-public-surface-config.cjs') as {
    publicSurfaceOptionsFromEnvironment: (
      env: Record<string, string | undefined>,
      buildInfo: { environment: string }
    ) => SurfaceOptions;
  };
const { verifyPublicDeploymentSurfaces } =
  require('./vercel-protected-origin.cjs') as {
    verifyPublicDeploymentSurfaces: (
      url: string,
      options: SurfaceOptions & {
        cookieHeader: string;
        fetchImpl: ReturnType<typeof vi.fn>;
        attempts: number;
      }
    ) => Promise<void>;
  };
const target = 'https://jovie-5sy8pmjja-jovie.vercel.app/';
const profilePath = `/${fixture.handle}`;
const releasePath = `${profilePath}/${fixture.release.slug}`;
const filler = 'healthy '.repeat(200);
const html = (body: string, title = 'Healthy page') =>
  `<html><head><title>${title}</title></head><body>${body}${filler}</body></html>`;
const stagingOptions = () =>
  publicSurfaceOptionsFromEnvironment(
    { VERCEL_VERIFY_STAGING_FIXTURE: 'true' },
    { environment: 'preview' }
  );

function deployment(
  overrides: Record<string, { status?: number; body?: string }> = {}
) {
  return vi.fn(async (rawUrl: URL) => {
    const url = new URL(rawUrl);
    const health = url.pathname === '/api/health/deploy';
    const body = health
      ? JSON.stringify({
          status: 'healthy',
          checks: { environment: { ok: true }, database: { ok: true } },
        })
      : url.pathname === profilePath
        ? html(
            `<h1>${fixture.displayName}</h1><a href="${releasePath}">${fixture.release.title}</a>`
          )
        : html(`<h1>${fixture.release.title}</h1>`);
    return {
      status: overrides[url.pathname]?.status ?? 200,
      url: url.href,
      headers: new Headers({
        'content-type': health ? 'application/json' : 'text/html',
      }),
      text: async () => overrides[url.pathname]?.body ?? body,
    };
  });
}

const verify = (
  fetchImpl: ReturnType<typeof deployment>,
  options = stagingOptions()
) =>
  verifyPublicDeploymentSurfaces(target, {
    ...options,
    cookieHeader: '__vercel_live_token=opaque-cookie',
    attempts: 1,
    fetchImpl,
  });

describe('isolated staging profile and released-work canary', () => {
  it('walks the reserved profile and exact released work without requiring real artist data', async () => {
    const fetchImpl = deployment({ '/tim': { status: 404 } });
    await expect(verify(fetchImpl)).resolves.toBeUndefined();
    const paths = fetchImpl.mock.calls.map(([url]) => new URL(url).pathname);
    expect(paths).toContain(profilePath);
    expect(paths).toContain(releasePath);
    expect(paths).not.toContain('/tim');
  });

  it.each([
    { [profilePath]: { status: 404 } },
    { [releasePath]: { status: 404 } },
    {
      [releasePath]: { body: html('<h1>Get alerts first</h1>', 'Coming soon') },
    },
    { [releasePath]: { body: html('<h1>Content not found</h1>') } },
    { [releasePath]: { body: html('<h1></h1>') } },
    { [profilePath]: { body: html('<h1>Artist without released work</h1>') } },
    {
      [profilePath]: {
        body: html(`<a href="${profilePath}/other-release">Other</a>`),
      },
    },
  ])(
    'keeps missing and invalid profile/release semantics blocking',
    async overrides => {
      await expect(verify(deployment(overrides))).rejects.toThrow();
    }
  );

  it('keeps the default production profile check on /tim', async () => {
    const options = publicSurfaceOptionsFromEnvironment(
      {},
      { environment: 'production' }
    );
    await expect(
      verify(deployment({ '/tim': { status: 404 } }), options)
    ).rejects.toThrow('Public profile returned HTTP 404');
  });

  it('rejects staging-fixture mode on production builds and owner overrides', () => {
    expect(() =>
      publicSurfaceOptionsFromEnvironment(
        { VERCEL_VERIFY_STAGING_FIXTURE: 'true' },
        { environment: 'production' }
      )
    ).toThrow('verified Preview build');
    expect(() =>
      publicSurfaceOptionsFromEnvironment(
        {
          VERCEL_VERIFY_STAGING_FIXTURE: 'true',
          VERCEL_VERIFY_LINKED_RELEASES: 'tim',
        },
        { environment: 'preview' }
      )
    ).toThrow('cannot change the release owner');
  });
});
