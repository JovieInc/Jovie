/**
 * Every OAuth connector's redirect URI must land on a real callback route.
 *
 * A redirect path that no route file serves sends the user to a 404 after they
 * approve access, and the provider rejects the exchange. Nothing else ties the
 * path an OAuth module builds to the route files under app/api (seeded break
 * s10a: the youtube path changed from '/callback' to '/oauth-callback' and
 * every other test stayed green).
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/env-server', () => ({ env: {} }));

import { CONNECTOR_REGISTRY } from './registry';
import { spotifyOAuthRedirectUri } from './spotify/oauth';
import { CONNECTOR_PROVIDER_IDS } from './types';
import { youtubeOAuthRedirectUri } from './youtube/oauth';

const REDIRECT_BUILDERS: Record<
  string,
  ((origin: string) => string) | undefined
> = {
  spotify: spotifyOAuthRedirectUri,
  youtube: youtubeOAuthRedirectUri,
};

const WEB_ROOT = resolve(__dirname, '../..');
const ORIGIN = 'https://redirect-check.example.test';

const routeFileFor = (pathname: string) =>
  ['ts', 'tsx', 'js']
    .map(ext => resolve(WEB_ROOT, `app${pathname}/route.${ext}`))
    .find(file => existsSync(file));

/** The redirect URI path an OAuth bundle builds. */
async function redirectPath(bundle: string): Promise<string> {
  // youtube and spotify build it in lib/connectors/<bundle>/oauth.ts.
  const build = REDIRECT_BUILDERS[bundle];
  if (build) {
    const uri = new URL(build(ORIGIN));
    expect(uri.origin).toBe(ORIGIN);
    return uri.pathname;
  }
  // google builds it inline in its authorize route.
  const authorize = resolve(
    WEB_ROOT,
    `app/api/connectors/${bundle}/authorize/route.ts`
  );
  expect(
    existsSync(authorize),
    `${bundle} has neither lib/connectors/${bundle}/oauth.ts nor an authorize route`
  ).toBe(true);
  const match = readFileSync(authorize, 'utf8').match(
    /const redirectUri = `\$\{[^}]*origin \+ '([^']+)'\}([^`]*)`/
  );
  expect(
    match,
    `${bundle} authorize route builds redirectUri in a known shape`
  ).not.toBeNull();
  return `${match?.[1]}${match?.[2]}`;
}

const oauthProviders = CONNECTOR_PROVIDER_IDS.map(id => ({
  id,
  bundle: String(CONNECTOR_REGISTRY[id].oauthBundle),
}));

describe('connector OAuth redirect URIs', () => {
  it('covers every OAuth connector in the registry', () => {
    expect(oauthProviders.length).toBeGreaterThan(0);
    for (const { bundle } of oauthProviders)
      expect(bundle).not.toBe('undefined');
  });

  it.each(oauthProviders)(
    '$id ($bundle) redirects to a callback route file under app/api',
    async ({ bundle }) => {
      const pathname = await redirectPath(bundle);
      expect(pathname).toMatch(/^\/api\/connectors\/[a-z_-]+\/callback$/);
      expect(
        routeFileFor(pathname),
        `no route file serves ${pathname} (expected app${pathname}/route.ts)`
      ).toBeDefined();
    }
  );
});
