import { beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';
import { buildContactsInsightsRedirectPath, metadata } from './page';

const redirectMock = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', () => ({ redirect: redirectMock }));

describe('InsightsPage', () => {
  beforeEach(() => {
    redirectMock.mockReset();
    redirectMock.mockImplementation(() => {
      throw new Error('NEXT_REDIRECT');
    });
  });

  it('keeps a stable page title for the retired route', () => {
    expect(metadata).toMatchObject({ title: 'Insights' });
  });

  it('builds the contacts insights tab URL and preserves other params', () => {
    expect(
      buildContactsInsightsRedirectPath({
        tab: 'other',
        category: 'growth',
        page: '2',
      })
    ).toBe(`${APP_ROUTES.CONTACTS}?tab=insights&category=growth&page=2`);
  });

  it('redirects standalone insights into the contacts workspace', async () => {
    const { default: InsightsPage } = await import('./page');
    await expect(
      InsightsPage({
        searchParams: Promise.resolve({ category: 'growth' }),
      })
    ).rejects.toThrow('NEXT_REDIRECT');
    expect(redirectMock).toHaveBeenCalledWith(
      `${APP_ROUTES.CONTACTS}?tab=insights&category=growth`
    );
  });
});
