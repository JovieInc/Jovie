import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { YoutubeThumbnailsLanding } from '@/app/(marketing)/youtube-thumbnails/YoutubeThumbnailsLanding';
import { HOME_MARKETING_HEADER_CTA } from '@/data/marketing/headerCta';
import { MARKETING_PAGE_CONTRACTS } from '@/data/marketing/pageContracts';
import { MARKETING_PEN_CONTRACT_IDS } from '@/data/marketing/penContracts';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { MarketingPageContractMarkers } from './MarketingPageContractMarkers';
import { PublicPageShell } from './PublicPageShell';
import { PUBLIC_SHELL_MARKETING_CHROME_CLASS } from './public-shell.constants';

const pathnameRef = vi.hoisted(() => ({ current: '/' }));

vi.mock('next/navigation', async importOriginal => {
  const actual = await importOriginal<typeof import('next/navigation')>();
  return {
    ...actual,
    usePathname: () => pathnameRef.current,
  };
});

describe('PublicPageShell', () => {
  it('forwards the shared marketing claim action through the page layout', () => {
    pathnameRef.current = '/pricing';
    render(
      <PublicPageShell canonicalMarketingHeader footerVariant='expanded'>
        Pricing
      </PublicPageShell>
    );
    const nav = screen.getByRole('navigation', { name: 'Primary Navigation' });
    expect(
      within(nav).getByRole('link', { name: HOME_MARKETING_HEADER_CTA.label })
    ).toHaveAttribute('href', HOME_MARKETING_HEADER_CTA.href);
    pathnameRef.current = '/';
  });

  it('keeps YouTube acquisition content inside the sole page main', () => {
    render(
      <PublicPageShell>
        <YoutubeThumbnailsLanding />
      </PublicPageShell>
    );
    const mains = screen.getAllByRole('main');
    expect(mains).toHaveLength(1);
    expect(mains[0]).toHaveAttribute('id', 'main-content');
    expect(mains[0]).toContainElement(
      screen.getByTestId('marketing-section-hero')
    );
    expect(mains[0]).toContainElement(
      screen.getByTestId('marketing-section-cta')
    );
  });

  it('renders route-owned pageContract markers and footer CTA suppression regardless of pathname', () => {
    pathnameRef.current = '/not-the-route';
    const { container } = render(
      <PublicPageShell
        footerShowCta={false}
        pageContract={MARKETING_PAGE_CONTRACTS['(home)/page.tsx']}
      >
        <p>route content</p>
      </PublicPageShell>
    );
    pathnameRef.current = '/';

    expect(container.querySelector('[data-primary-cta]')).toHaveAttribute(
      'href',
      MARKETING_PAGE_CONTRACTS['(home)/page.tsx'].primaryCta.href
    );
    expect(screen.queryByTestId('marketing-footer-cta')).toBeNull();
    expect(container.querySelector('.homepage-header-logo')).toBeNull();
    expect(
      screen.getByTestId('site-logo-link').querySelector('.jovie-wordmark')
    ).not.toBeNull();
  });

  it('renders children inside main#main-content with the header offset by default', () => {
    const { container } = render(
      <PublicPageShell>
        <p>route content</p>
      </PublicPageShell>
    );

    expect(container.firstElementChild).toHaveAttribute(
      'data-pen-contract',
      MARKETING_PEN_CONTRACT_IDS.shell.publicPage
    );
    expect(container.firstElementChild).toHaveAttribute(
      'data-public-page-shell'
    );
    const main = document.getElementById('main-content');
    expect(main).toBeInTheDocument();
    expect(main).toHaveTextContent('route content');
    expect(main?.className).toContain('pt-(--public-shell-header-offset)');
    expect(main).toHaveClass('public-shell-main--docked');

    const homepageContract = MARKETING_PAGE_CONTRACTS['(home)/page.tsx'];
    const marker = main?.querySelector('[data-page-job]');
    expect(marker).toHaveAttribute('hidden');
    expect(marker).toHaveAttribute('data-page-job', homepageContract.job);
    expect(marker).toHaveAttribute('data-proof', homepageContract.proof);
    expect(marker).toHaveAttribute(
      'data-success-event',
      homepageContract.successEvent
    );
    expect(marker?.querySelector('[data-primary-cta]')).toHaveAttribute(
      'href',
      homepageContract.primaryCta.href
    );
  });

  it('renders preFooter chrome between main and the marketing footer', () => {
    const { container } = render(
      <PublicPageShell preFooter={<p data-testid='pre-footer'>Updates</p>}>
        <p>route content</p>
      </PublicPageShell>
    );
    const main = document.getElementById('main-content');
    const preFooter = screen.getByTestId('pre-footer');
    const footer = screen.getByTestId('marketing-footer');
    expect(main).toContainElement(screen.getByText('route content'));
    expect(main).not.toContainElement(preFooter);
    expect(container.firstElementChild).toContainElement(preFooter);
    expect(
      Array.from(container.firstElementChild?.children ?? []).indexOf(
        main as Element
      )
    ).toBeLessThan(
      Array.from(container.firstElementChild?.children ?? []).indexOf(
        preFooter.parentElement === container.firstElementChild
          ? preFooter
          : (preFooter.parentElement as Element)
      )
    );
    expect(footer.compareDocumentPosition(preFooter)).toBe(
      Node.DOCUMENT_POSITION_PRECEDING
    );
  });

  it('renders standalone contract markers for the active route', () => {
    const { container } = render(<MarketingPageContractMarkers />);
    const homepageContract = MARKETING_PAGE_CONTRACTS['(home)/page.tsx'];

    const marker = container.querySelector('[data-copy-scope]');
    expect(marker).toHaveAttribute('data-copy-scope', 'shared');
    expect(marker).toHaveAttribute('hidden');
    expect(marker).toHaveAttribute('data-page-job', homepageContract.job);
    expect(marker).toHaveAttribute('data-proof', homepageContract.proof);
    expect(marker).toHaveAttribute(
      'data-success-event',
      homepageContract.successEvent
    );
    expect(marker?.querySelector('[data-primary-cta]')).toHaveAttribute(
      'href',
      homepageContract.primaryCta.href
    );
  });

  it('leaves a record family route to its record contract markers', () => {
    pathnameRef.current = '/solutions/artists';
    try {
      const { container, rerender } = render(<MarketingPageContractMarkers />);
      expect(container.querySelector('[data-copy-scope]')).toBeNull();

      const recordContract = {
        ...MARKETING_PAGE_CONTRACTS[
          '(marketing)/solutions/[audience]/page.tsx'
        ],
        url: '/solutions/artists',
        copyScope: 'music' as const,
        job: 'record job',
      };
      rerender(<MarketingPageContractMarkers contract={recordContract} />);
      const marker = container.querySelector('[data-copy-scope]');
      expect(marker).toHaveAttribute('data-copy-scope', 'music');
      expect(marker).toHaveAttribute('data-page-job', 'record job');
    } finally {
      pathnameRef.current = '/';
    }
  });

  it('omits the fixed-header offset when mainOffset is false', () => {
    render(<PublicPageShell mainOffset={false}>hero</PublicPageShell>);

    const main = document.getElementById('main-content');
    expect(main?.className).not.toContain('pt-(--public-shell-header-offset)');
    expect(main).not.toHaveClass('public-shell-main--docked');
  });

  it('passes published chrome columns into the footer', () => {
    render(
      <PublicPageShell
        chrome={{
          nav: { primary: [], customers: [] },
          legalLinks: [{ href: '/legal/privacy', label: 'Privacy' }],
          footerColumns: [
            { title: 'Beta', links: [{ href: '/about', label: 'About us' }] },
          ],
        }}
      >
        body
      </PublicPageShell>
    );
    expect(screen.getByRole('link', { name: 'About us' })).toBeInTheDocument();
  });

  it('falls back to default footer columns including /compare (JOV-18212)', () => {
    render(<PublicPageShell>body</PublicPageShell>);
    expect(screen.getByRole('link', { name: 'Compare' })).toHaveAttribute(
      'href',
      '/compare'
    );
    expect(document.querySelector('.mf-copyright')?.textContent).toContain(
      `© ${new Date().getFullYear()} Jovie Technology Inc.`
    );
  });

  it('passes footer variant and className through to MarketingFooter', () => {
    render(
      <PublicPageShell
        footerClassName='system-b-mounted-home-footer'
        footerVariant='minimal'
      >
        body
      </PublicPageShell>
    );

    const footer = screen.getByTestId('marketing-footer');
    expect(footer.className).toContain('system-b-mounted-home-footer');
  });

  it('passes a page-owned CTA contract to the shared header', () => {
    render(
      <PublicPageShell
        headerCta={{ href: '/start', label: 'Claim your profile' }}
      >
        body
      </PublicPageShell>
    );

    expect(
      screen.getByRole('link', { name: 'Claim your profile' })
    ).toHaveAttribute('href', '/start');
  });

  it.each([
    ['default frame', {}],
    ['minimal frame', { footerVariant: 'minimal' as const, mainOffset: false }],
  ])('has no axe violations in the %s', async (_label, props) => {
    const { container } = render(
      <PublicPageShell {...props}>
        <h1>Public page content</h1>
      </PublicPageShell>
    );
    expect(screen.getByRole('main')).toHaveTextContent('Public page content');
    await expectNoA11yViolations(container);
  });

  it('keeps one main landmark for a right-to-left page', async () => {
    const { container } = render(
      <div dir='rtl' lang='ar'>
        <PublicPageShell footerVariant='minimal'>
          <h1>محتوى الصفحة العامة</h1>
        </PublicPageShell>
      </div>
    );
    expect(screen.getAllByRole('main')).toHaveLength(1);
    await expectNoA11yViolations(container);
  });

  it('uses min-h-svh so iOS Safari chrome cannot jump the public shell', () => {
    const { container } = render(<PublicPageShell>body</PublicPageShell>);
    expect(container.firstElementChild?.className).toContain('min-h-svh');
    expect(container.firstElementChild?.className).not.toContain(
      'min-h-screen'
    );
  });

  it('mounts the one shared marketing chrome on canonical marketing layouts only', () => {
    const { container, unmount } = render(
      <PublicPageShell canonicalMarketingHeader>body</PublicPageShell>
    );
    expect(container.firstElementChild).toHaveClass(
      PUBLIC_SHELL_MARKETING_CHROME_CLASS
    );
    unmount();

    // A non-canonical shell (a profile or share surface) does not take it.
    const other = render(
      <PublicPageShell headerVariant='minimal'>body</PublicPageShell>
    );
    expect(other.container.firstElementChild).not.toHaveClass(
      PUBLIC_SHELL_MARKETING_CHROME_CLASS
    );
  });

  it.each(['landing', 'homepage', 'minimal'] as const)(
    'shows the logo as the name alone in the %s header',
    headerVariant => {
      const { getByTestId } = render(
        <PublicPageShell headerVariant={headerVariant}>body</PublicPageShell>
      );
      const logo = getByTestId('site-logo-link');
      expect(
        logo.querySelectorAll('.jovie-wordmark, [data-wordmark-master]')
      ).toHaveLength(1);
      expect(logo.querySelector('[data-brand-mark-size]')).toBeNull();
    }
  );

  it('gives every canonical page the one footer: expanded, no CTA band', () => {
    // A path that is not on the page-owns-final-CTA list (prod reviewer,
    // 2026-11-29: /integrations, /playlists, /legal/* and /solutions/artists
    // rendered a 20th footer link, the CTA band).
    pathnameRef.current = '/integrations';
    const canonical = render(
      <PublicPageShell canonicalMarketingHeader>body</PublicPageShell>
    );
    const footer = canonical.getByTestId('marketing-footer');
    expect(footer).toHaveAttribute('data-footer-variant', 'expanded');
    expect(canonical.queryByTestId('marketing-footer-cta')).toBeNull();
    canonical.unmount();

    // On a legal path the auto variant would be minimal; the canonical frame
    // keeps the expanded footer.
    pathnameRef.current = '/legal/terms';
    const legal = render(
      <PublicPageShell canonicalMarketingHeader>body</PublicPageShell>
    );
    expect(legal.getByTestId('marketing-footer')).toHaveAttribute(
      'data-footer-variant',
      'expanded'
    );
    legal.unmount();
    pathnameRef.current = '/';
  });

  it('provides a focusable destination when the skip link is enabled', () => {
    const { unmount } = render(<PublicPageShell>body</PublicPageShell>);
    expect(
      screen.getByRole('link', { name: 'Skip to content' })
    ).toHaveAttribute('href', '#main-content');
    expect(screen.getByRole('main')).toHaveAttribute('id', 'main-content');
    expect(screen.getByRole('main')).toHaveAttribute('tabindex', '-1');
    unmount();

    render(<PublicPageShell skipToContent={false}>body</PublicPageShell>);
    expect(
      screen.queryByRole('link', { name: 'Skip to content' })
    ).not.toBeInTheDocument();
    expect(screen.getByRole('main')).not.toHaveAttribute('tabindex');
  });
});

describe('prerendered homepage pathname', () => {
  it('MarketingPageContractMarkers.tsx reads "/index" as "/" via usePublicPathname', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const source = readFileSync(
      resolve(
        process.cwd(),
        'components/site/MarketingPageContractMarkers.tsx'
      ),
      'utf8'
    );
    expect(source).toContain('usePublicPathname');
    expect(source).not.toMatch(/\busePathname\b/);
  });

  it('drops the header primary CTA and tags the footer for the Pen diff gate', () => {
    const { container } = render(
      <PublicPageShell
        footerPenSection='footer'
        footerVariant='expanded'
        headerCta={{ href: '/#request-invite', label: 'Request an Invite' }}
        headerHidePrimaryCta
        headerVariant='landing'
      >
        <p>route content</p>
      </PublicPageShell>
    );
    expect(
      screen.queryByRole('link', { name: 'Request an Invite' })
    ).not.toBeInTheDocument();
    expect(
      container.querySelector('footer[data-pen-section="footer"]')
    ).not.toBeNull();
  });
});
