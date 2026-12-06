import { describe, expect, it } from 'vitest';
import {
  formatPerDay,
  perDay,
  shippingSnapshotCaption,
  toneAtLeast,
  toneAtMost,
  weekCount,
} from './shipping-pulse-format';

describe('shipping pulse tone thresholds', () => {
  it.each([
    [2, 'good'],
    [3, 'warn'],
    [4, 'warn'],
    [5, 'bad'],
  ])('rates an at-most metric of %s as %s', (value, tone) => {
    expect(toneAtMost(value, 2, 4)).toBe(tone);
  });

  it.each([
    [8, 'good'],
    [7, 'warn'],
    [4, 'warn'],
    [3, 'bad'],
  ])('rates an at-least metric of %s as %s', (value, tone) => {
    expect(toneAtLeast(value, 8)).toBe(tone);
  });
});

describe('shipping pulse counts', () => {
  it('preserves an unavailable measurement', () => {
    const measurement = { state: 'not-measured', value: null } as const;

    expect(weekCount(measurement)).toBeNull();
    expect(perDay(measurement)).toBeNull();
  });

  it('preserves an observed zero', () => {
    const measurement = { state: 'measured-zero', value: 0 } as const;

    expect(weekCount(measurement)).toBe(0);
    expect(perDay(measurement)).toBe(0);
    expect(formatPerDay(0)).toBe('0');
  });

  it('keeps sparse weekly activity fractional until display', () => {
    const measurement = { state: 'measured-nonzero', value: 2 } as const;

    expect(weekCount(measurement)).toBe(2);
    expect(perDay(measurement)).toBe(2 / 7);
    expect(formatPerDay(2 / 7)).toBe('0.3');
    expect(formatPerDay(14 / 7)).toBe('2');
  });
});

describe('shippingSnapshotCaption', () => {
  it('converts the snapshot time to UTC at minute precision', () => {
    expect(shippingSnapshotCaption('2026-11-22T23:45:59-05:00')).toBe(
      'Snapshot 2026-11-23 04:45 UTC'
    );
  });

  it.each([null, undefined, '', 'invalid timestamp'])(
    'reports an unknown snapshot time for %s',
    value => {
      expect(shippingSnapshotCaption(value)).toBe('Snapshot time unknown');
    }
  );
});
