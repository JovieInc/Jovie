import type { Page } from '@playwright/test';
import { APP_ROUTES } from '@/constants/routes';
import { isExactNavigationUrl } from '../../helpers/vercel-preview';

interface ProductionNavigationDestination {
  readonly readyPath: string;
  readonly readyQuery?: Readonly<Partial<Record<'tab' | 'view', string>>>;
}

export const PRODUCTION_AUTH_DASHBOARD_TABS: readonly (ProductionNavigationDestination & {
  readonly navigationPath: string;
  readonly readyTestId?: string;
})[] = [
  {
    navigationPath: APP_ROUTES.AUDIENCE,
    readyPath: APP_ROUTES.CONTACTS,
    readyQuery: { tab: 'audience' },
  },
  {
    navigationPath: APP_ROUTES.RELEASES,
    readyPath: APP_ROUTES.LIBRARY,
    // Releases renders its matrix, not the asset catalog's library-surface.
    readyTestId: 'shell-releases-view',
    readyQuery: { view: 'releases' },
  },
];

export function isProductionNavigationReady(
  url: URL,
  expectedOrigin: string,
  destination: ProductionNavigationDestination
): boolean {
  return (
    isExactNavigationUrl(url, expectedOrigin) &&
    url.pathname === destination.readyPath &&
    Object.entries(destination.readyQuery ?? {}).every(([key, value]) => {
      const values = url.searchParams.getAll(key);
      return values.length === 1 && values[0] === value;
    })
  );
}

/** Auth redirects can contain OTP/callback secrets: never report their query. */
export function productionNavigationLocation(rawUrl: string): string {
  try {
    const url = new URL(rawUrl);
    return `${url.origin}${url.pathname}`;
  } catch {
    return 'unavailable';
  }
}

export async function waitForProductionNavigation(
  page: Pick<Page, 'waitForURL' | 'url'>,
  expectedOrigin: string,
  destination: ProductionNavigationDestination,
  timeout: number
): Promise<void> {
  try {
    await page.waitForURL(
      url => isProductionNavigationReady(url, expectedOrigin, destination),
      { timeout }
    );
  } catch {
    const query = new URLSearchParams(destination.readyQuery).toString();
    throw new Error(
      `Expected navigation to ${expectedOrigin}${destination.readyPath}${query ? `?${query}` : ''}; observed ${productionNavigationLocation(page.url())}.`
    );
  }
}
