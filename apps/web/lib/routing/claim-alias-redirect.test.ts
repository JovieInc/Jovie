import { describe, expect, it } from 'vitest';
import {
  CLAIM_ALIAS_REDIRECT_STATUS,
  resolveClaimAliasRedirect,
} from './claim-alias-redirect';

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
});
