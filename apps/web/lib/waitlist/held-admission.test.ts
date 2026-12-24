import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ placesOpenAt: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/db', () => ({ db: {} }));
vi.mock('@/lib/waitlist/daily-place', () => ({
  readPlacesOpenAt: mocks.placesOpenAt,
}));

import type { DbOrTransaction } from '@/lib/db';
import { readReturnOptions } from './held-admission';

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

describe('readReturnOptions', () => {
  beforeEach(() => mocks.placesOpenAt.mockReset().mockResolvedValue(RESET));

  it('gives an artist held by a full day the opening time while places are used', async () => {
    await expect(
      readReturnOptions(heldBy('hold_capacity_full'), 'entry_1')
    ).resolves.toEqual({
      recheckAdmission: false,
      placesOpenAt: '2026-12-25T00:00:00.000Z',
    });
  });

  it('decides that artist again once places are open', async () => {
    mocks.placesOpenAt.mockResolvedValue(null);
    await expect(
      readReturnOptions(heldBy('hold_capacity_full'), 'entry_1')
    ).resolves.toEqual({ recheckAdmission: true, placesOpenAt: null });
  });

  it.each([
    'hold_golden_path_not_green',
    'hold_learnings_unavailable',
    'hold_outranked',
  ])('decides again after %s and never mentions places', async hold => {
    await expect(readReturnOptions(heldBy(hold), 'entry_1')).resolves.toEqual({
      recheckAdmission: true,
      placesOpenAt: null,
    });
  });

  it.each([
    ['another cause', heldBy('hold_open_learnings')],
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
      recheckAdmission: false,
      placesOpenAt: null,
    });
  });
});
