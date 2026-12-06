import { render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MARKETING_SAFE_RELEASE_TITLES } from '@/data/marketing/marketingSafeReleases';
import {
  HOMEPAGE_PROFILE_PREVIEW_DRAWER_RELEASES,
  HOMEPAGE_PROFILE_PREVIEW_RELEASES,
} from '@/features/home/homepage-profile-preview-fixture';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { PayHeroDevice } from './PayHeroDevice';

// The hero screen is a lazy chunk; parallel workers can take over the 1s
// default to resolve it.
const LAZY_SCREEN = { timeout: 5000 };

describe('PayHeroDevice', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows the real pay sheet without touching the page or the checkout API', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    document.body.style.overflow = '';

    const { container } = render(<PayHeroDevice />);

    const device = screen.getByRole('img', {
      name: 'Pay sheet on a Jovie profile: pick an amount and pay Tim White with Venmo',
    });
    const sheet = await within(device).findByTestId(
      'pay-hero-sheet',
      {},
      LAZY_SCREEN
    );
    expect(sheet).toHaveTextContent('Pay Tim White');
    expect(sheet).toHaveTextContent('$10');
    expect(sheet).toHaveTextContent('Venmo');
    // Inert, still render: no focusable controls exposed, no scroll lock,
    // no capability fetch to /api/tips/create-checkout.
    expect(screen.getByTestId('pay-hero-product-content')).toHaveAttribute(
      'inert'
    );
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(document.body.style.overflow).toBe('');
    expect(fetchSpy).not.toHaveBeenCalled();
    await expectNoA11yViolations(container);
  });

  it('renders only marketing-safe release titles from the profile fixture', async () => {
    const { container } = render(<PayHeroDevice />);
    await screen.findByTestId('pay-hero-sheet', {}, LAZY_SCREEN);
    const text = container.textContent ?? '';
    const fixtureTitles = new Set<string>([
      ...HOMEPAGE_PROFILE_PREVIEW_DRAWER_RELEASES.map(release => release.title),
      HOMEPAGE_PROFILE_PREVIEW_RELEASES.live.title,
      HOMEPAGE_PROFILE_PREVIEW_RELEASES.presave.title,
    ]);
    const shown = [...fixtureTitles].filter(title => text.includes(title));
    for (const title of shown) {
      expect(MARKETING_SAFE_RELEASE_TITLES).toContain(title);
    }
  });
});
