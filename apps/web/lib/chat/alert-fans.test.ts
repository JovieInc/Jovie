import { beforeEach, describe, expect, it, vi } from 'vitest';

const countFans = vi.hoisted(() => vi.fn());
vi.mock('server-only', () => ({}));
vi.mock('@/lib/db/queries/analytics', () => ({
  countConfirmedSubscribers: countFans,
}));
vi.mock('@/lib/utils/logger', () => ({ logger: { warn: vi.fn() } }));

import { readAlertFans } from './alert-fans.server';
import { alertFansLine } from './alert-fans-line';

describe('fans with Jovie Alerts on', () => {
  beforeEach(() => countFans.mockReset());

  it('reads the count, and a failed read is unknown, never zero', async () => {
    countFans.mockResolvedValueOnce(96);
    await expect(readAlertFans('p')).resolves.toBe(96);
    countFans.mockRejectedValueOnce(new Error('down'));
    await expect(readAlertFans('p')).resolves.toBeNull();
  });

  it('tells zero apart from not measured', () => {
    expect(alertFansLine(0)).toMatch(/^0\. /);
    expect(alertFansLine(null)).toMatch(/^Not measured\. /);
    expect(alertFansLine(1234)).toMatch(/^1,234\. /);
  });

  it('drops the sending limit once alerts go out', () => {
    expect(alertFansLine(96, true)).toContain("doesn't send them anything yet");
    expect(alertFansLine(96, false)).not.toContain('yet');
  });
});
