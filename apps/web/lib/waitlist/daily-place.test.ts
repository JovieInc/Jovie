import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  settings: vi.fn(),
  reserve: vi.fn(),
  capacity: vi.fn(),
}));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/waitlist/settings', () => ({
  getWaitlistSettings: mocks.settings,
  tryReserveAutoAcceptSlot: mocks.reserve,
}));
vi.mock('@/lib/waitlist/support-load.server', () => ({
  readSupportLoadCapacity: mocks.capacity,
}));

import type { DbOrTransaction } from '@/lib/db';
import { readPlacesOpenAt, takeDailyPlace } from './daily-place';

const tx = {} as DbOrTransaction;
const resetsAt = new Date('2026-12-25T00:00:00Z');
const settings = {
  gateEnabled: true,
  autoAcceptEnabled: true,
  autoAcceptAfterDays: 1,
  autoAcceptDailyLimit: 10,
  autoAcceptedToday: 10,
  autoAcceptResetsAt: resetsAt,
};
const paused = { band: 'hold', dailyLimit: 0, remaining: 0 };
const full = { band: 'normal', dailyLimit: 10, remaining: 0 };

describe('daily places', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.settings.mockResolvedValue(settings);
    mocks.capacity.mockResolvedValue(full);
    mocks.reserve.mockResolvedValue({
      shouldAutoAccept: false,
      reason: 'capacity_full',
    });
  });

  it('records a bug-report pause as itself, not as a full day', async () => {
    mocks.capacity.mockResolvedValue(paused);
    for (const usesPlace of [true, false]) {
      expect(await takeDailyPlace(tx, settings, { usesPlace })).toEqual({
        hold: 'hold_support_load',
        reserved: false,
      });
    }
    expect(mocks.reserve).not.toHaveBeenCalled();
  });

  it('lets our own account in on a full day without using a place', async () => {
    expect(await takeDailyPlace(tx, settings, { usesPlace: false })).toEqual({
      hold: null,
      reserved: false,
    });
    expect(mocks.reserve).not.toHaveBeenCalled();
    expect(await takeDailyPlace(tx, settings, { usesPlace: true })).toEqual({
      hold: 'hold_capacity_full',
      reserved: false,
    });
  });

  it('holds our own account too when automatic admission is off', async () => {
    const off = { ...settings, autoAcceptEnabled: false };
    expect(await takeDailyPlace(tx, off, { usesPlace: false })).toEqual({
      hold: 'hold_auto_accept_disabled',
      reserved: false,
    });
  });

  it('gives an opening time only when a new day would open places', async () => {
    expect(await readPlacesOpenAt()).toEqual(resetsAt);
    mocks.capacity.mockResolvedValue({ ...full, remaining: 1 });
    expect(await readPlacesOpenAt()).toBeNull();
    mocks.capacity.mockResolvedValue(paused);
    expect(await readPlacesOpenAt()).toBeNull();
    mocks.capacity.mockResolvedValue(full);
    mocks.settings.mockResolvedValue({ ...settings, autoAcceptEnabled: false });
    expect(await readPlacesOpenAt()).toBeNull();
  });
});
