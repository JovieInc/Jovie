import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MARKETING_PAGE_CONTRACTS } from '@/data/marketing/pageContracts';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { HomepageHeaderLogo } from './HomepageHeaderLogo';
import { PublicPageShell } from './PublicPageShell';

// Temporary (JOV-17949): delete with HomepageHeaderLogo when the homepage
// moves to the name alone.
describe('temporary homepage header logo', () => {
  it('has no accessibility violations', async () => {
    const { container } = render(<HomepageHeaderLogo />);
    await expectNoA11yViolations(container);
  });

  it('keeps the 28px mark beside the name for the homepage contract', () => {
    render(
      <PublicPageShell
        canonicalMarketingHeader
        pageContract={MARKETING_PAGE_CONTRACTS['(home)/page.tsx']}
      >
        <p>hero</p>
      </PublicPageShell>
    );
    const logo = screen.getByTestId('site-logo-link');
    expect(logo).toHaveAttribute('href', '/');
    expect(logo.querySelectorAll('svg')).toHaveLength(1);
    expect(logo.querySelector('svg')).toHaveAttribute('width', '28');
    expect(logo.querySelector('.homepage-header-logo__name')).toHaveTextContent(
      /^Jovie$/
    );
  });

  it.each([
    undefined,
    ...Object.values(MARKETING_PAGE_CONTRACTS).filter(
      contract => contract.routeGlob !== '(home)/page.tsx'
    ),
  ])('shows the name alone for every other contract', pageContract => {
    render(
      <PublicPageShell canonicalMarketingHeader pageContract={pageContract}>
        <p>page</p>
      </PublicPageShell>
    );
    const logo = screen.getByTestId('site-logo-link');
    expect(logo.querySelector('[data-wordmark-master]')).not.toBeNull();
    expect(logo.querySelector('[data-brand-mark-size]')).toBeNull();
    expect(logo.textContent).toBe('');
  });
});
