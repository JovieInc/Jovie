import { describe, expect, it } from 'vitest';
import { buildShaFromResponse } from './build-response';

const ORIGIN = 'https://jov.ie';
const SHA = '0123456789abcdef0123456789abcdef01234567';

describe('buildShaFromResponse', () => {
  it('accepts a successful same-origin response with the deployed build header', () => {
    const response = new Response(null, {
      headers: { 'x-jovie-build': SHA },
    });

    expect(
      buildShaFromResponse('/api/dashboard/activity', response, ORIGIN)
    ).toBe(SHA);
  });

  it('ignores a successful response without headers', () => {
    const response = { ok: true } as unknown as Response;

    expect(
      buildShaFromResponse('/api/dashboard/activity', response, ORIGIN)
    ).toBeNull();
  });

  it('ignores unsuccessful, external, missing, and malformed response identities', () => {
    expect(
      buildShaFromResponse(
        '/api/dashboard/activity',
        new Response(null, {
          status: 503,
          headers: { 'x-jovie-build': SHA },
        }),
        ORIGIN
      )
    ).toBeNull();
    expect(
      buildShaFromResponse(
        'https://other.example/api',
        new Response(null, { headers: { 'x-jovie-build': SHA } }),
        ORIGIN
      )
    ).toBeNull();
    expect(
      buildShaFromResponse(
        '/api/dashboard/activity',
        new Response(null, { headers: { 'x-jovie-build': 'not-a-sha' } }),
        ORIGIN
      )
    ).toBeNull();
  });
});
