import { describe, expect, it, vi } from 'vitest';

const redirect = vi.fn();
vi.mock('next/navigation', () => ({ redirect }));

describe('Design Review address', () => {
  it('opens the design view of the one inbox, on the same capture', async () => {
    const { default: Page } = await import('./page');
    await Page({
      searchParams: Promise.resolve({ item: 'profile-public-desktop' }),
    });
    expect(redirect).toHaveBeenCalledWith(
      '/app/ov/inbox?view=design&item=profile-public-desktop'
    );
  });
});
