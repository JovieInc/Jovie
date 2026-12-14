import { describe, expect, it } from 'vitest';
import { isVercelToolbarEnabled } from '@/lib/security/vercel-toolbar';

describe('isVercelToolbarEnabled', () => {
  it('is off in production so CSP never ships unsafe-eval there', () => {
    expect(isVercelToolbarEnabled({ VERCEL_ENV: 'production' })).toBe(false);
  });

  it('is off when no Vercel environment is set (local dev default)', () => {
    expect(isVercelToolbarEnabled({})).toBe(false);
  });

  it('is on for Vercel preview deployments', () => {
    expect(isVercelToolbarEnabled({ VERCEL_ENV: 'preview' })).toBe(true);
  });

  it('is on only with the explicit local opt-in', () => {
    expect(
      isVercelToolbarEnabled({
        VERCEL_ENV: 'production',
        NEXT_ENABLE_TOOLBAR: '1',
      })
    ).toBe(true);
    expect(
      isVercelToolbarEnabled({
        VERCEL_ENV: 'production',
        NEXT_ENABLE_TOOLBAR: '0',
      })
    ).toBe(false);
  });
});
