import { describe, expect, it } from 'vitest';
import {
  ARTIST_VISIBILITY_OFFER,
  PLAN_PRICES,
  toCents,
} from '@/lib/config/plan-prices';

describe('toCents', () => {
  it('converts whole dollars to cents', () => {
    expect(toCents(20)).toBe(2000);
    expect(toCents(200)).toBe(20000);
    expect(toCents(192)).toBe(19200);
    expect(toCents(1920)).toBe(192000);
  });

  it('handles zero', () => {
    expect(toCents(0)).toBe(0);
  });

  it('rounds correctly for fractional dollars (float safety)', () => {
    expect(toCents(19.99)).toBe(1999);
    expect(toCents(9.99)).toBe(999);
    expect(toCents(0.01)).toBe(1);
  });
});

describe('PLAN_PRICES', () => {
  it('lists only the monthly Artist Presence offer', () => {
    expect(PLAN_PRICES).toEqual({ pro: { monthly: 12 } });
    expect(PLAN_PRICES.pro.monthly).toBe(
      ARTIST_VISIBILITY_OFFER.pro.monthlyUsd
    );
  });
});
