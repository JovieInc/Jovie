import type { Locator, Page } from '@playwright/test';

// Compact profile tabs are buttons; desktop tabs are links to each mode's URL
// that select in place on a plain click (profile-desktop-navigation.ts).
export function profilePrimaryTab(page: Page, name: string): Locator {
  const nav = page.getByRole('navigation', { name: 'Profile Navigation' });
  return nav
    .getByRole('button', { name, exact: true })
    .or(nav.getByRole('link', { name, exact: true }))
    .filter({ visible: true });
}
