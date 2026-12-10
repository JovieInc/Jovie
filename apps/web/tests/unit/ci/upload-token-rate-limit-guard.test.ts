import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  UPLOAD_TOKEN_ISSUE_CONFIG,
  UPLOAD_TOKEN_ISSUE_OUTAGE_POLICY,
} from '@/lib/rate-limit/upload-token-limiter';

/**
 * Every presigned upload-token route mints an owner-scoped token that
 * authorizes one direct Blob upload. Without a shared limiter any signed-in
 * account can mint tokens and store bytes without bound (security.md
 * "No Unlimited Anything"). The per-route tests prove a denial returns 429;
 * this guard makes sure a new upload-token route cannot ship unlimited.
 *
 * The limiter lives in `lib/rate-limit/upload-token-limiter.ts` rather than
 * `RATE_LIMITERS` (Company Guard size-500 refuses growth of `config.ts` and
 * `limiters.ts`), so its outage contract is pinned here instead of by the
 * `RATE_LIMIT_OUTAGE_POLICY` census.
 */

const WEB_ROOT = resolve(__dirname, '../../..');
const API_ROOT = join(WEB_ROOT, 'app/api');
const SHARED_LIMITER =
  /await\s+enforceUploadTokenRateLimit\(|limiter:\s*uploadTokenIssueLimiter/;

function findUploadTokenRoutes(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return findUploadTokenRoutes(path);
    return entry.name === 'route.ts' && dir.endsWith('upload-token')
      ? [relative(WEB_ROOT, path).replaceAll('\\', '/')]
      : [];
  });
}

describe('presigned upload token rate-limit guard', () => {
  const routeFiles = findUploadTokenRoutes(API_ROOT).sort();

  it('finds every upload-token route', () => {
    expect(routeFiles.length).toBeGreaterThanOrEqual(6);
  });

  it('every upload-token route enforces the shared per-user limiter', () => {
    const offenders = routeFiles.filter(
      file => !SHARED_LIMITER.test(readFileSync(join(WEB_ROOT, file), 'utf8'))
    );
    expect(
      offenders,
      'These routes mint presigned upload tokens without the shared ' +
        '`uploadTokenIssue` limiter. Call `enforceUploadTokenRateLimit(userId)` ' +
        'from @/lib/blob-presigned-route, or declare ' +
        '`rateLimit: rateLimitBy({ limiter: uploadTokenIssueLimiter, ... })` on ' +
        'the defineRoute config.'
    ).toEqual([]);
  });

  it('pins the token budget and its fail-closed outage contract', () => {
    expect(UPLOAD_TOKEN_ISSUE_CONFIG).toMatchObject({
      limit: 30,
      window: '1 h',
      algorithm: 'fixed-window',
      trafficClass: 'authenticated',
      requireRedis: true,
    });
    expect(UPLOAD_TOKEN_ISSUE_OUTAGE_POLICY).toEqual({
      class: 'mandatory',
      callerOnUnavailable: 'deny',
      quotaContribution: 'fixed-window',
    });
  });
});
