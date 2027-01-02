/**
 * Client components that gate side effects on an SSR `isSignedIn` boolean must
 * also subscribe to live client auth (useAuthSafe) so same-document sign-in
 * flips apply without router.refresh().
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

const SSR_AUTH_SIDE_EFFECT_FILES = [
  'components/features/referrals/ReferralStartApply.tsx',
] as const;

describe('client SSR auth prop guard', () => {
  for (const rel of SSR_AUTH_SIDE_EFFECT_FILES) {
    it(`${rel} combines SSR isSignedIn with useAuthSafe()`, () => {
      const source = readFileSync(resolve(webRoot, rel), 'utf8');
      expect(source).toMatch(/useAuthSafe/);
      expect(source).toMatch(/ssrSignedIn|isSignedIn:\s*ssrSignedIn/);
      expect(source).toMatch(
        /ssrSignedIn\s*\|\|\s*\(\s*auth\.isLoaded\s*&&\s*auth\.isSignedIn/
      );
    });
  }
});
