import { expect, type Page } from '@playwright/test';

/**
 * The wide public-profile desktop surface (canonical Pen frame D9kdx) ships
 * in every build at and above the desktop breakpoint.
 */
export const PROFILE_DESKTOP_BREAKPOINT = 1180;

export function expectedPublicProfileLayout(
  width: number
): 'compact' | 'desktop' {
  return width >= PROFILE_DESKTOP_BREAKPOINT ? 'desktop' : 'compact';
}

export async function expectDesktopSurfaceBuildMatches(page: Page) {
  await expect(
    page.locator(
      '[data-testid="public-profile-layout-shell"].profile-viewport--desktop-surface'
    ),
    'public profile must render the desktop surface'
  ).toHaveCount(1);
}
