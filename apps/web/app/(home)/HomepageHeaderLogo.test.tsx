import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';

vi.mock('@/components/providers/ClientProviders', () => ({
  ClientProviders: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock('@/components/marketing/WebMcpTools', () => ({
  WebMcpTools: () => null,
}));
vi.mock('@/lib/content-records/site-chrome.server', () => ({
  getSiteChrome: async () => undefined,
}));
vi.mock('./home.css', () => ({}));
vi.mock('next/font/local', () => ({
  default: () => ({ className: 'geist-mono', variable: 'geist-mono-var' }),
}));
vi.mock('../../components/marketing/MarketingSnapRail.css', () => ({}));

import { PublicPageShell } from '@/components/site/PublicPageShell';
import { HomepageHeaderLogo } from './HomepageHeaderLogo';
import HomeLayout from './layout';

// Temporary (JOV-17949): delete with HomepageHeaderLogo when the homepage
// moves to the name alone.
describe('temporary homepage header logo', () => {
  it('keeps the 28px mark beside the name on the homepage', async () => {
    render(await HomeLayout({ children: <p>hero</p> }));
    const logo = within(screen.getByTestId('header-nav')).getByRole('link', {
      name: 'Jovie',
    });
    expect(logo).toHaveAttribute('href', '/');
    expect(logo.querySelectorAll('svg')).toHaveLength(1);
    expect(logo.querySelector('svg')).toHaveAttribute('width', '28');
    expect(logo.querySelector('.homepage-header-logo__name')).toHaveTextContent(
      /^Jovie$/
    );
  });

  it('has no accessibility violations', async () => {
    const { container } = render(<HomepageHeaderLogo />);
    await expectNoA11yViolations(container);
  });

  it('leaves every other page on the name alone', () => {
    render(
      <PublicPageShell canonicalMarketingHeader>
        <p>page</p>
      </PublicPageShell>
    );
    const logo = screen.getByTestId('site-logo-link');
    expect(logo.querySelector('[data-wordmark-master]')).not.toBeNull();
    expect(logo.querySelector('[data-brand-mark-size]')).toBeNull();
    expect(logo.textContent).toBe('');
  });
});
