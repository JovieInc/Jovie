import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const API_REFERENCE_RELATIVE_PATH =
  'apps/docs/app/docs/developers/api-reference/page.mdx';
const API_REFERENCE_PATH = [
  resolve(process.cwd(), API_REFERENCE_RELATIVE_PATH),
  resolve(process.cwd(), '..', '..', API_REFERENCE_RELATIVE_PATH),
  resolve(process.cwd(), '..', API_REFERENCE_RELATIVE_PATH),
].find(existsSync);

if (!API_REFERENCE_PATH) {
  throw new Error(`Unable to locate ${API_REFERENCE_RELATIVE_PATH}`);
}

const apiReference = readFileSync(API_REFERENCE_PATH, 'utf8');

describe('docs API reference contract', () => {
  it('documents the live anonymous read-only API origin and discovery surfaces', () => {
    expect(apiReference).toContain('GET https://jov.ie/api/v1');
    expect(apiReference).toContain('GET https://jov.ie/api/v1/{username}');
    expect(apiReference).toContain('https://jov.ie/api/v1/openapi.json');
    expect(apiReference).toContain('https://jov.ie/openapi.json');
    expect(apiReference).toContain('No API key, OAuth token');
    expect(apiReference).toContain('curl -i https://jov.ie/api/v1/tim');
  });

  it('does not reintroduce invented authentication, base, or write claims', () => {
    expect(apiReference).not.toContain('api.jov.ie');
    expect(apiReference).not.toContain('All endpoints require authentication');
    expect(apiReference).not.toContain('Authorization: Bearer');
    expect(apiReference).not.toContain('Planned sections');
    expect(apiReference).not.toContain('Read and update artist profile');
    expect(apiReference).not.toContain('Manage releases');
  });

  it('documents the enforced profile quota and active v1 lifecycle policy', () => {
    expect(apiReference).toMatch(/100 requests per client IP/);
    expect(apiReference).toContain('# Jovie API Reference');
    expect(apiReference).toContain('POST /api/v1/music/resolve');
    expect(apiReference).toContain(
      'RateLimit-Policy: "public-artist";q=100;w=60'
    );
    expect(apiReference).toContain('RateLimit: "public-artist";a=99;w=57');
    expect(apiReference).toContain('draft-ietf-httpapi-ratelimit-headers-12');
    expect(apiReference).toContain('versioning` object');
    expect(apiReference).toContain('Retry-After: 30');
    expect(apiReference).toMatch(
      /does\s+not emit `RateLimit` or `X-RateLimit-\*` remaining\/reset fields/
    );
    expect(apiReference).toContain('Cache-Control: private, no-store');
    expect(apiReference).toContain('The `v1` public artist API is active');
    expect(apiReference).toContain(
      'Link: <https://jov.ie/api-versioning>; rel="deprecation"'
    );
    expect(apiReference).toContain(
      'canonical versioning and deprecation policy](https://jov.ie/api-versioning)'
    );
    expect(apiReference).toContain('`x-jovie-versioning` extension');
    expect(apiReference).toMatch(
      /Jovie sends `Deprecation` under RFC 9745 when it deprecates a\s+version and publishes migration guidance/
    );
    expect(apiReference).toMatch(
      /Jovie sends `Sunset` under\s+RFC 8594 when it announces a dated retirement/
    );
    expect(apiReference).toContain('RFC 9745');
    expect(apiReference).toContain('RFC 8594');
  });
});
