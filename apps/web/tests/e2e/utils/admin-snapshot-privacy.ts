import type { Locator } from '@playwright/test';

/**
 * Admin views can contain database rows alongside seeded records. Apply the
 * masks in the browser so both baseline and comparison images omit contact
 * details, including plain text used when a contact has no display name.
 */
export function adminSnapshotOptions(
  root: Pick<Locator, 'getByText' | 'locator'>
) {
  return {
    mask: [
      root.getByText(/[^\s@]+@[^\s@]+\.[^\s@]+/u),
      root.locator(
        'a[href^="mailto:" i], a[href^="tel:" i], input[type="email"], input[type="tel"]'
      ),
    ],
    maskColor: '#737373',
  };
}
