import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import {
  CLAIM_ALIAS_REDIRECT_STATUS,
  resolveClaimAliasRedirect,
} from './claim-alias-redirect';

const require = createRequire(import.meta.url);
const { claimAliasRedirects } = require('./claim-alias-redirects.js') as {
  readonly claimAliasRedirects: ReadonlyArray<{
    readonly source: string;
    readonly destination: string;
    readonly permanent: boolean;
  }>;
};

describe('claim alias redirects (JOV-17949)', () => {
  it('uses a temporary hop so browsers forget it when the new page ships', () => {
    expect(CLAIM_ALIAS_REDIRECT_STATUS).toBe(307);
  });

  it.each(['/you', '/u', '/YOU', '/U', '/You', '/you/', '/U/'])(
    'sends %s to /claim',
    pathname => {
      expect(resolveClaimAliasRedirect(pathname)).toBe('/claim');
    }
  );

  it.each(['/x', '/a', '/tim', '/claim', '/youngartist', '/you/music', '/'])(
    'leaves %s unchanged',
    pathname => {
      expect(resolveClaimAliasRedirect(pathname)).toBeNull();
    }
  );

  it('lists every capitalisation as a temporary next.config hop to /claim', () => {
    const sources = claimAliasRedirects.map(redirect => redirect.source).sort();
    expect(sources).toEqual(
      [
        '/U',
        '/YOU',
        '/You',
        '/YoU',
        '/YOu',
        '/u',
        '/yOU',
        '/yOu',
        '/yoU',
        '/you',
      ].sort()
    );
    for (const redirect of claimAliasRedirects) {
      expect(redirect).toMatchObject({
        destination: '/claim',
        permanent: false,
      });
    }
  });
});
