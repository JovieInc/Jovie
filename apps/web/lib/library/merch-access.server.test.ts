import { expect, it, vi } from 'vitest';
import { merchIsOpen, openMerchIds } from './merch-access.server';

const { enabled, where } = vi.hoisted(() => ({
  enabled: vi.fn(),
  where: vi.fn(),
}));
vi.mock('@/lib/flags/profile-variant', () => ({ getMerchMvpEnabled: enabled }));
vi.mock('@/lib/db', () => ({
  db: { select: () => ({ from: () => ({ innerJoin: () => ({ where }) }) }) },
}));

const id = '11111111-1111-4111-8111-111111111111';
const card = 'merch-' + id;
const hidden = 'merch-22222222-2222-4222-8222-222222222222';

it('never treats a malformed card or disabled storefront as open', async () => {
  expect(await merchIsOpen('finch', 'merch-1')).toBe(false);
  expect(enabled).not.toHaveBeenCalled();
  enabled.mockResolvedValue(false);
  expect(await merchIsOpen('finch', card)).toBe(false);
  expect(where).not.toHaveBeenCalled();
});

it('marks only the cards returned by the storefront query open', async () => {
  enabled.mockResolvedValue(true);
  where.mockResolvedValue([{ id }]);
  expect(await openMerchIds('finch', [card, hidden])).toEqual(new Set([card]));
  expect(await merchIsOpen('finch', hidden)).toBe(false);
  expect(await merchIsOpen('finch', card)).toBe(true);
});
