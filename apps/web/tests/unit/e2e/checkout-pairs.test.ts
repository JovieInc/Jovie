import { describe, expect, it } from 'vitest';
import {
  checkoutViewport,
  validateCheckoutPairs,
} from '../../e2e/helpers/checkout-pairs';

const phone = { width: 390, height: 844 };
const desktop = { width: 1440, height: 900 };

function observations() {
  return [1, 2, 3].flatMap(round =>
    [phone, desktop].flatMap((size, device) =>
      ['paid', 'controls'].map((track, index) => ({
        receipt: {
          schema: 'jovie.staging-checkout-evidence/v1',
          appSha: 'a'.repeat(40),
          deploymentId: 'dpl_A1',
          origin: 'https://jovie-abc123-jovie.vercel.app',
          harnessSha: 'b'.repeat(40),
          track,
          runId: '123',
          producerIntegrity: 'success',
        },
        runAttempt: '1',
        round,
        journeyId: `00000000-0000-4000-8000-000000000${round}${device}${index}`,
        stripeMode: 'test',
        retryIndex: 0,
        status: 'passed',
        reset: 'passed',
        home: size,
        checkout: size,
        result:
          track === 'paid'
            ? { freshSignIn: size, paidTasksPersisted: true }
            : { cancelTasksLocked: true, declineTasksLocked: true },
      }))
    )
  );
}

describe('Checkout viewport assignment', () => {
  it('leaves unassigned projects alone and rejects unknown sizes', () => {
    expect(checkoutViewport(undefined)).toBeUndefined();
    expect(checkoutViewport('390x844')).toEqual(phone);
    expect(checkoutViewport('1440x900')).toEqual(desktop);
    expect(() => checkoutViewport('')).toThrow();
    expect(() => checkoutViewport('1280x720')).toThrow();
  });
});

describe('same-build Checkout pairs', () => {
  it('requires three rounds, not a sorted or filtered subset', () => {
    const rows = observations();
    expect(validateCheckoutPairs(rows)).toEqual({ pairs: 3, journeys: 12 });
    for (const invalid of [
      [],
      rows.slice(1),
      [...rows, rows[0]],
      rows.map(row => row.receipt),
      rows.toReversed(),
      rows.with(3, rows[4]).with(4, rows[3]),
      rows.with(8, rows[0]),
    ]) {
      expect(() => validateCheckoutPairs(invalid)).toThrow();
    }
  });

  it.each([
    { appSha: 'c'.repeat(40) },
    { harnessSha: 'c'.repeat(40) },
    { origin: 'https://jovie-other-jovie.vercel.app' },
    { deploymentId: 'dpl_other' },
    { runId: '124' },
    { track: 'controls' },
    { producerIntegrity: 'failure' },
  ])('rejects an inconsistent seal: %j', override => {
    const rows = observations();
    Object.assign(rows[8].receipt, override);
    expect(() => validateCheckoutPairs(rows)).toThrow();
  });

  it.each([
    { status: 'skipped' },
    { status: 'failed' },
    { status: undefined },
    { reset: 'failed' },
    { stripeMode: 'live' },
    { retryIndex: 1 },
    { runAttempt: '2' },
    { round: 4 },
    { home: desktop },
    { checkout: { width: 390, height: 900 } },
    { result: { freshSignIn: desktop, paidTasksPersisted: true } },
    { result: { cancelTasksLocked: true, declineTasksLocked: true } },
  ])('rejects incomplete or mismatched observations: %j', override => {
    const rows = observations();
    Object.assign(rows[8], override);
    expect(() => validateCheckoutPairs(rows)).toThrow();
  });

  it('rejects reuse of a journey or slot even with a fresh label', () => {
    const rows = observations();
    expect(() =>
      validateCheckoutPairs(rows.with(4, { ...rows[0], round: 2 }))
    ).toThrow();
    expect(() =>
      validateCheckoutPairs(
        rows.with(2, { ...rows[0], journeyId: rows[2].journeyId })
      )
    ).toThrow();
  });

  it('requires both negative controls and a pinned Preview even when unanimous', () => {
    const rows = observations();
    for (const key of ['cancelTasksLocked', 'declineTasksLocked']) {
      const copy = structuredClone(rows);
      Object.assign(copy[1].result, { [key]: false });
      expect(() => validateCheckoutPairs(copy)).toThrow();
    }
    for (const origin of [
      'https://jov.ie',
      'https://jovie-git-main-jovie.vercel.app',
    ]) {
      for (const row of rows) row.receipt.origin = origin;
      expect(() => validateCheckoutPairs(rows)).toThrow();
    }
  });
});
