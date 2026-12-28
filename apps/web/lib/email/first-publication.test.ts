import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  enabled: vi.fn(),
  onNotice: vi.fn(),
  scheduleAfter: vi.fn(),
}));
vi.mock('@/lib/next/schedule-after', () => ({
  scheduleAfter: mocks.scheduleAfter,
}));
vi.mock('@/lib/email/notice-policy', () => ({ noticeEnabled: mocks.enabled }));
vi.mock('@/lib/email/notice-events', () => ({ onNotice: mocks.onNotice }));

const load = () =>
  vi.importActual<typeof import('./first-publication')>('./first-publication');

beforeEach(() => vi.clearAllMocks());

it('mails about a first publication only after the response', async () => {
  mocks.enabled.mockReturnValue(true);
  const { firstPublication } = await load();
  firstPublication('profile_1', 'user_1');
  expect(mocks.onNotice).not.toHaveBeenCalled();

  await mocks.scheduleAfter.mock.calls[0][0]();
  const [purpose, at, run] = mocks.onNotice.mock.calls[0];
  const claimPageNotice = vi.fn();
  await run({ claimPageNotice });
  expect(purpose).toBe('public-unchecked');
  expect(claimPageNotice).toHaveBeenCalledWith('profile_1', 'user_1', at, {
    purpose: 'public-unchecked',
  });
});

it('schedules nothing while that notice is off', async () => {
  mocks.enabled.mockReturnValue(false);
  (await load()).firstPublication('profile_1');
  expect(mocks.scheduleAfter).not.toHaveBeenCalled();
});

it('never starts from a test that only publishes a page', async () => {
  const shared = await import('@/lib/email/first-publication');
  expect(vi.isMockFunction(shared.firstPublication)).toBe(true);
});
