import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  internal: [] as Array<{ id: string }>,
  takeDown: vi.fn(),
  values: vi.fn(async () => undefined),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/accounts/internal-account', () => ({
  internalAccountSql: () => undefined,
}));
vi.mock('@/lib/db', () => ({
  db: {
    select: () => ({
      from: () => ({ where: () => ({ limit: async () => mocks.internal }) }),
    }),
    insert: () => ({ values: mocks.values }),
  },
}));
vi.mock('./store', () => ({ takeDownSmartLink: mocks.takeDown }));

import { takeDownInternalSmartLink } from './takedown.server';

const input = { code: 'abcd2345', userId: 'user_team' };

describe('takeDownInternalSmartLink', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.internal = [{ id: 'user_team' }];
  });

  it('removes only the team account’s own link and logs how to undo it', async () => {
    const removedProviders = [{ key: 'spotify' }];
    mocks.takeDown.mockResolvedValue({ code: 'abcd2345', removedProviders });
    await expect(takeDownInternalSmartLink(input)).resolves.toBe(true);
    expect(mocks.takeDown).toHaveBeenCalledWith('abcd2345', 'user_team');
    expect(mocks.values).toHaveBeenCalledWith({
      adminUserId: 'user_team',
      action: 'smart_link_takedown',
      metadata: { code: 'abcd2345', removedProviders },
    });
  });

  it('refuses a customer account before touching any link', async () => {
    mocks.internal = [];
    await expect(takeDownInternalSmartLink(input)).resolves.toBe(false);
    expect(mocks.takeDown).not.toHaveBeenCalled();
  });

  it('keeps the undo record when a link is taken down twice', async () => {
    mocks.takeDown.mockResolvedValue({
      code: 'abcd2345',
      removedProviders: [],
    });
    await expect(takeDownInternalSmartLink(input)).resolves.toBe(true);
    expect(mocks.values).not.toHaveBeenCalled();
  });

  it('says no when the link is missing or not theirs', async () => {
    mocks.takeDown.mockResolvedValue(null);
    await expect(takeDownInternalSmartLink(input)).resolves.toBe(false);
  });
});
