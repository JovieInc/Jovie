import { beforeEach, describe, expect, it, vi } from 'vitest';

const requireCurrentAdminPageAccess = vi.fn();
const InboxPage = vi.fn();
vi.mock('@/lib/admin/page-access', () => ({ requireCurrentAdminPageAccess }));
vi.mock('../inbox/page', () => ({ default: InboxPage }));

describe('Design Review address', () => {
  beforeEach(() => {
    InboxPage.mockReset().mockResolvedValue(null);
    requireCurrentAdminPageAccess.mockReset().mockResolvedValue('founder');
  });

  it('opens the design view of the one inbox, on the same capture', async () => {
    const { default: Page } = await import('./page');
    await Page({
      searchParams: Promise.resolve({ item: 'profile-public-desktop' }),
    });
    const [{ searchParams }] = InboxPage.mock.calls[0];
    expect(await searchParams).toEqual({
      view: 'design',
      item: 'profile-public-desktop',
    });
  });

  it('shows nothing to someone who is not an admin', async () => {
    requireCurrentAdminPageAccess.mockRejectedValue(new Error('not admin'));
    const { default: Page } = await import('./page');
    await expect(Page({ searchParams: Promise.resolve({}) })).rejects.toThrow(
      'not admin'
    );
    expect(InboxPage).not.toHaveBeenCalled();
  });
});
