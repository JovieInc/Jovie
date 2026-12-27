import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/env-public', () => ({
  publicEnv: { NEXT_PUBLIC_APP_URL: 'https://jov.ie' },
}));

const { GET } = await import('./route');

describe('GET /api/stripe-connect/return', () => {
  it('opens payment settings without claiming a result', () => {
    const response = GET();

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe(
      'https://jov.ie/app/settings/payments'
    );
    expect(response.headers.get('cache-control')).toContain('no-store');
  });
});
