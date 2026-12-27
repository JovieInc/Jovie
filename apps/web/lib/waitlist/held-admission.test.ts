import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  placesOpenAt: vi.fn(),
  entry: vi.fn(),
}));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/db', () => {
  const chain = {
    from: () => chain,
    innerJoin: () => chain,
    where: () => chain,
    limit: async () => mocks.entry(),
  };
  return { db: { select: () => chain } };
});
vi.mock('@/lib/error-tracking', () => ({ captureError: vi.fn() }));
vi.mock('@/lib/waitlist/daily-place', () => ({
  readPlacesOpenAt: mocks.placesOpenAt,
}));

import type { DbOrTransaction } from '@/lib/db';
import { accountStillNeedsSetup, readReturnOptions } from './held-admission';
import { buildSignupWaitlistEntryValues } from './signup-entry';

const RESET = new Date('2026-12-25T00:00:00Z');

/** A client whose latest audit row for the entry is `row`. */
function clientWith(row: object | undefined): DbOrTransaction {
  const chain = {
    from: () => chain,
    where: () => chain,
    orderBy: () => chain,
    limit: async () => (row ? [row] : []),
  };
  return { select: () => chain } as unknown as DbOrTransaction;
}
const heldBy = (goldenPathHold: string) =>
  clientWith({ toStatus: 'waitlisted', metadata: { goldenPathHold } });

describe('accountStillNeedsSetup', () => {
  // The exact row sign-in writes, so the two can't drift apart again.
  const atSignIn = buildSignupWaitlistEntryValues('new@example.com', RESET);

  it.each([
    ['the entry written at sign-in', [atSignIn], true],
    [
      'a request sent from setup',
      [{ ...atSignIn, source: 'onboarding_chat_claim' }],
      false,
    ],
    ['an approved sign-up', [{ ...atSignIn, status: 'approved' }], false],
    ['no linked entry', [], false],
  ])('%s', async (_name, rows, expected) => {
    mocks.entry.mockReturnValue(rows);
    await expect(accountStillNeedsSetup('app-user')).resolves.toBe(expected);
  });
});

describe('readReturnOptions', () => {
  beforeEach(() => mocks.placesOpenAt.mockReset().mockResolvedValue(RESET));

  it('gives an artist held by a full day the opening time while places are used', async () => {
    await expect(
      readReturnOptions(heldBy('hold_capacity_full'), 'entry_1')
    ).resolves.toEqual({
      hold: 'hold_capacity_full',
      recheckAdmission: false,
      placesOpenAt: '2026-12-25T00:00:00.000Z',
    });
  });

  it('decides that artist again once places are open', async () => {
    mocks.placesOpenAt.mockResolvedValue(null);
    await expect(
      readReturnOptions(heldBy('hold_capacity_full'), 'entry_1')
    ).resolves.toEqual({
      hold: 'hold_capacity_full',
      recheckAdmission: true,
      placesOpenAt: null,
    });
  });

  it.each([
    'hold_golden_path_not_green',
    'hold_learnings_unavailable',
    'hold_outranked',
    'hold_auto_accept_disabled',
    'hold_support_load',
    'hold_open_learnings',
  ])('decides again after %s and never mentions places', async hold => {
    await expect(readReturnOptions(heldBy(hold), 'entry_1')).resolves.toEqual({
      hold,
      recheckAdmission: true,
      placesOpenAt: null,
    });
  });

  it.each([
    ['identity check', heldBy('hold_identity_unresolved')],
    ['no record', clientWith(undefined)],
    [
      'a decision that has since let them in',
      clientWith({
        toStatus: 'approved',
        metadata: { goldenPathHold: 'hold_capacity_full' },
      }),
    ],
  ])('offers nothing for %s', async (_label, client) => {
    await expect(readReturnOptions(client, 'entry_1')).resolves.toEqual({
      hold: null,
      recheckAdmission: false,
      placesOpenAt: null,
    });
  });
});
