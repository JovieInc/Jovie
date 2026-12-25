import { afterEach, describe, expect, it, vi } from 'vitest';
import { isCountedOrigin } from './counted-origin';

const at = (host: string | null) => ({
  headers: new Headers(host ? { host } : {}),
  url: `https://${host ?? 'jov.ie'}/api/profile/view`,
});

describe('isCountedOrigin', () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each(['jov.ie', 'www.jov.ie', 'JOV.IE', 'jov.ie:443'])(
    'counts the production site at %s',
    host => {
      vi.stubEnv('VERCEL', '1');
      expect(isCountedOrigin(at(host))).toBe(true);
    }
  );

  it.each([
    'staging.jov.ie',
    'main.jov.ie',
    'jovie-abc123-jovie.vercel.app',
    'jov.ie.example.com',
    'notjov.ie',
  ])('leaves out %s', host => {
    vi.stubEnv('VERCEL', '1');
    expect(isCountedOrigin(at(host))).toBe(false);
  });

  it('falls back to the request URL without a host header', () => {
    vi.stubEnv('VERCEL', '1');
    expect(isCountedOrigin(at(null))).toBe(true);
  });

  it('counts runs outside Vercel', () => {
    vi.stubEnv('VERCEL', '');
    expect(isCountedOrigin(at('localhost:3000'))).toBe(true);
  });
});
