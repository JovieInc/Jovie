import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MarketingFooter } from '@/components/site/MarketingFooter';
import { MARKETING_PEN_CONTRACT_IDS } from '@/data/marketing/penContracts';
import { MARKETING_FOOTER_COLUMNS } from '@/data/marketingFooterColumns';
import { expectNoA11yViolations } from '@/tests/utils/a11y';

// These cases cover the theme-switching policy itself; production ships with
// theme switching off (dark forced), covered in lib/theme/route-policy.test.ts.
vi.hoisted(() => {
  process.env.NEXT_PUBLIC_FEATURE_THEME_SWITCHING = '1';
});

const mockUsePathname = vi.fn<() => string | null>(() => '/about');
const themeState = vi.hoisted(() => ({
  theme: 'dark',
  resolvedTheme: 'dark',
  setTheme: vi.fn(),
}));

vi.mock('next/navigation', async importOriginal => {
  const actual = await importOriginal<typeof import('next/navigation')>();
  return {
    ...actual,
    usePathname: () => mockUsePathname(),
  };
});

vi.mock('next-themes', () => ({
  useTheme: () => themeState,
}));

function footerColumnTitle(name: string) {
  return screen.getByText(name, { selector: 'p.mf-eyebrow' });
}

describe('MarketingFooter', () => {
  it('keeps privacy choices available even with published legal links', () => {
    render(
      <MarketingFooter
        columns={MARKETING_FOOTER_COLUMNS}
        legalLinks={[{ href: '/legal/privacy', label: 'Privacy' }]}
      />
    );
    expect(
      screen.getByRole('link', {
        name: 'Do Not Sell or Share My Personal Information',
      })
    ).toHaveAttribute('href', '/legal/privacy#privacy-choices');
  });

  it('does not decorate the footer logo hover with opacity', () => {
    render(<MarketingFooter columns={MARKETING_FOOTER_COLUMNS} />);
    const logo = screen.getByRole('link', { name: 'Jovie Home' });

    expect(logo.className).not.toMatch(/hover:opacity-/);
  });

  beforeEach(() => {
    mockUsePathname.mockReturnValue('/about');
    themeState.theme = 'dark';
    themeState.resolvedTheme = 'dark';
    themeState.setTheme.mockReset();
  });

  it('renders three short sentence-case columns from the default chrome', () => {
    render(<MarketingFooter columns={MARKETING_FOOTER_COLUMNS} />);
    const titles = Array.from(
      document.querySelectorAll('nav[aria-label="Footer"] .mf-eyebrow'),
      node => node.textContent
    );
    expect(titles).toEqual(['Product', 'Company', 'Resources']);
    const links = document.querySelectorAll('nav[aria-label="Footer"] a');
    expect(links.length).toBeGreaterThanOrEqual(8);
    expect(links.length).toBeLessThanOrEqual(16);
    for (const dead of ['Jovie Card', 'Product Demo', 'CLI', 'Engineering']) {
      expect(screen.queryByRole('link', { name: dead })).toBeNull();
    }
    expect(screen.getByRole('link', { name: 'Smart links' })).toHaveAttribute(
      'href',
      '/smart-links'
    );
  });

  it('renders published columns passed from the content record', () => {
    render(
      <MarketingFooter
        columns={[
          { title: 'Alpha', links: [{ href: '/about', label: 'About us' }] },
        ]}
      />
    );
    expect(footerColumnTitle('Alpha')).toBeVisible();
    expect(screen.getByRole('link', { name: 'About us' })).toHaveAttribute(
      'href',
      '/about'
    );
    expect(screen.queryByRole('link', { name: 'Blog' })).toBeNull();
  });

  it('renders the default site-chrome footer columns on /about', () => {
    mockUsePathname.mockReturnValue('/about');
    render(<MarketingFooter columns={MARKETING_FOOTER_COLUMNS} />);

    expect(screen.getByRole('link', { name: 'Blog' })).toHaveAttribute(
      'href',
      '/blog'
    );
    expect(footerColumnTitle('Company')).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Pricing' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Artist profiles' })).toBeNull();
  });

  it('renders the full marketing footer when the full-footer flag is enabled', () => {
    mockUsePathname.mockReturnValue('/solutions');
    render(<MarketingFooter columns={MARKETING_FOOTER_COLUMNS} />);

    const footer = screen.getByTestId('marketing-footer');
    expect(footer).toHaveAttribute('data-footer-variant', 'expanded');
    expect(footer).toHaveAttribute(
      'data-pen-contract',
      MARKETING_PEN_CONTRACT_IDS.shell.footer
    );
    expect(MARKETING_PEN_CONTRACT_IDS.shell.footer).toBe('jhV4a');
    expect(footer.firstElementChild).toHaveClass('public-container');
    expect(footer.firstElementChild).not.toHaveClass('max-w-linear-content');
    const legal = screen.getByRole('navigation', { name: 'Legal' });
    expect(legal).toHaveClass('gap-2', 'sm:flex-wrap', 'sm:gap-6');
    expect(legal).not.toHaveClass('flex-wrap');
    expect(screen.getByTestId('marketing-footer-cta')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Privacy' })).toHaveAttribute(
      'href',
      '/legal/privacy'
    );
    expect(screen.getByRole('link', { name: 'Terms' })).toHaveAttribute(
      'href',
      '/legal/terms'
    );
    // Investor pages are private: the public footer never links them.
    expect(screen.queryByRole('link', { name: 'Investors' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Pitch' })).toBeNull();
    // DETAILS.md text casing: never ALL CAPS for column headings.
    expect(footerColumnTitle('Product')).not.toHaveClass('mf-eyebrow--caps');
    // status.jov.ie currently serves Vercel DEPLOYMENT_NOT_FOUND; the public
    // footer omits the link until the status deployment is restored (JOV-7135).
    expect(screen.queryByRole('link', { name: 'Status' })).toBeNull();
  });

  it('renders the full homepage footer without the duplicate final CTA', () => {
    mockUsePathname.mockReturnValue('/');

    render(<MarketingFooter columns={MARKETING_FOOTER_COLUMNS} />);

    expect(
      screen.queryByTestId('marketing-footer-cta')
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText('Built for artists. By artists.')
    ).not.toBeInTheDocument();
    expect(footerColumnTitle('Resources')).toBeInTheDocument();
  });

  it('keeps developer resources discoverable in the minimal homepage footer', () => {
    mockUsePathname.mockReturnValue('/');

    render(
      <MarketingFooter variant='minimal' columns={MARKETING_FOOTER_COLUMNS} />
    );

    expect(screen.getByRole('link', { name: 'Developers' })).toHaveAttribute(
      'href',
      '/developers'
    );
    const homeLink = screen.getByRole('link', { name: 'Jovie Home' });
    const baseband = document.querySelector('.mf-baseband');
    expect(homeLink.querySelector('[data-brand-mark-size]')).toHaveAttribute(
      'data-brand-mark-size',
      '20'
    );
    expect(baseband).toContainElement(homeLink);
    expect(baseband?.querySelector(':scope > .mf-copyright')).toHaveTextContent(
      /Jovie Technology Inc/
    );
  });

  it('gives pricing the canonical full footer while its page owns the closing CTA', () => {
    mockUsePathname.mockReturnValue('/pricing');

    render(<MarketingFooter columns={MARKETING_FOOTER_COLUMNS} />);

    expect(screen.getByTestId('marketing-footer')).toHaveAttribute(
      'data-footer-variant',
      'expanded'
    );
    expect(screen.getByTestId('marketing-footer')).toHaveClass('hv3-footer');
    expect(screen.queryByRole('link', { name: 'Jovie Home' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Pre-save' })).toBeNull();
    expect(footerColumnTitle('Product')).toBeVisible();
    expect(footerColumnTitle('Resources')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Privacy' })).toHaveAttribute(
      'href',
      '/legal/privacy'
    );
    expect(
      screen.queryByTestId('marketing-footer-cta')
    ).not.toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Footer' })).not.toHaveClass(
      'mf-columns-nav--with-cta'
    );
  });

  it('keeps the legacy /artist-profile route on the minimal homepage footer treatment', () => {
    mockUsePathname.mockReturnValue('/artist-profile');

    render(<MarketingFooter columns={MARKETING_FOOTER_COLUMNS} />);

    expect(screen.getByTestId('marketing-footer')).toHaveAttribute(
      'data-footer-variant',
      'minimal'
    );
    expect(screen.getByTestId('marketing-footer')).toHaveClass(
      'system-b-mounted-home-footer'
    );
    expect(
      screen.queryByTestId('marketing-footer-cta')
    ).not.toBeInTheDocument();
  });

  // JOV marketing routes 2026-09-26: every marketing page gets the FULL
  // footer (all link columns, never compact) — /artist-profiles no longer
  // opts into the minimal homepage treatment. It still omits the shared
  // footer CTA because ArtistProfileFinalCta already owns the page's single
  // final CTA.
  it('gives /artist-profiles the full footer without a duplicate final CTA', () => {
    mockUsePathname.mockReturnValue('/artist-profiles');

    render(<MarketingFooter columns={MARKETING_FOOTER_COLUMNS} />);

    expect(screen.getByTestId('marketing-footer')).not.toHaveClass(
      'system-b-mounted-home-footer'
    );
    expect(footerColumnTitle('Product')).toBeInTheDocument();
    expect(footerColumnTitle('Resources')).toBeInTheDocument();
    expect(
      screen.queryByTestId('marketing-footer-cta')
    ).not.toBeInTheDocument();
  });

  it.each(['/about', '/ai', '/product'])(
    'renders one final CTA on %s, owned by the page',
    pathname => {
      mockUsePathname.mockReturnValue(pathname);

      render(<MarketingFooter columns={MARKETING_FOOTER_COLUMNS} />);

      expect(
        screen.queryByTestId('marketing-footer-cta')
      ).not.toBeInTheDocument();
    }
  );

  it('omits the terminal CTA on the support route', () => {
    mockUsePathname.mockReturnValue('/support');

    render(<MarketingFooter columns={MARKETING_FOOTER_COLUMNS} />);

    expect(
      screen.queryByTestId('marketing-footer-cta')
    ).not.toBeInTheDocument();
  });

  it.each([
    '/blog',
    '/blog/the-contact-problem',
    '/blog/category/artist-management',
    '/changelog',
    '/changelog/26.9.0',
    '/engineering',
    '/engineering/some-story',
  ])('omits the duplicate footer CTA on the editorial route %s', pathname => {
    mockUsePathname.mockReturnValue(pathname);

    render(<MarketingFooter columns={MARKETING_FOOTER_COLUMNS} />);

    expect(
      screen.queryByTestId('marketing-footer-cta')
    ).not.toBeInTheDocument();
  });

  it('lets /changelog end on its archive: no footer CTA band even when expanded', () => {
    mockUsePathname.mockReturnValue('/changelog');

    render(
      <MarketingFooter variant='expanded' columns={MARKETING_FOOTER_COLUMNS} />
    );

    expect(
      screen.queryByTestId('marketing-footer-cta')
    ).not.toBeInTheDocument();
    expect(footerColumnTitle('Product')).toBeVisible();
  });

  it('keeps the terminal CTA on the founder-only engineering preview gallery', () => {
    mockUsePathname.mockReturnValue('/engineering/preview');

    render(<MarketingFooter columns={MARKETING_FOOTER_COLUMNS} />);

    expect(screen.getByTestId('marketing-footer-cta')).toBeInTheDocument();
  });

  it('omits the terminal CTA on /card and does not link the coming-soon page', () => {
    mockUsePathname.mockReturnValue('/card');

    render(<MarketingFooter columns={MARKETING_FOOTER_COLUMNS} />);

    expect(screen.queryByRole('link', { name: 'Jovie Card' })).toBeNull();
    expect(
      screen.queryByTestId('marketing-footer-cta')
    ).not.toBeInTheDocument();
  });

  it('renders the expanded footer when a route asks for it', () => {
    mockUsePathname.mockReturnValue('/solutions');
    render(
      <MarketingFooter variant='expanded' columns={MARKETING_FOOTER_COLUMNS} />
    );

    expect(screen.getByTestId('marketing-footer-cta')).toBeInTheDocument();
    expect(footerColumnTitle('Product')).toBeVisible();
    expect(screen.getByRole('navigation', { name: 'Footer' })).toHaveClass(
      'mf-columns-nav--with-cta'
    );
  });

  it('uses the canonical public content width for the footer shell', () => {
    const source = readFileSync(
      resolve(__dirname, './MarketingFooter.tsx'),
      'utf8'
    );

    expect(source).toContain("'public-container'");
    expect(source).not.toContain('max-w-linear-content px-[clamp(');
  });

  it('mounts preferences only on the declared marketing surface', () => {
    const { rerender } = render(
      <MarketingFooter variant='minimal' columns={MARKETING_FOOTER_COLUMNS} />
    );

    expect(screen.getByTestId('marketing-footer-controls')).toBeInTheDocument();
    expect(screen.getByTestId('marketing-locale-static')).toHaveTextContent(
      'English'
    );

    mockUsePathname.mockReturnValue('/artistname');
    rerender(
      <MarketingFooter variant='minimal' columns={MARKETING_FOOTER_COLUMNS} />
    );

    expect(screen.queryByTestId('marketing-footer-controls')).toBeNull();
  });

  it.each([
    ['expanded', {}],
    ['minimal', { variant: 'minimal' as const }],
    ['empty columns', { variant: 'expanded' as const, columns: [] }],
  ])('has no axe violations in the %s footer', async (_label, props) => {
    const { container } = render(
      <MarketingFooter columns={MARKETING_FOOTER_COLUMNS} {...props} />
    );
    expect(screen.getByTestId('marketing-footer')).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('labels each right-to-left column by its own heading', async () => {
    const { container } = render(
      <div dir='rtl' lang='ar'>
        <MarketingFooter
          variant='expanded'
          showCta={false}
          columns={[
            {
              title: 'المنتج',
              links: [{ href: '/pricing', label: 'الأسعار' }],
            },
            { title: 'الشركة', links: [{ href: '/about', label: 'من نحن' }] },
          ]}
        />
      </div>
    );
    expect(screen.getByRole('region', { name: 'المنتج' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'الشركة' })).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('keeps the legal entity line in code, with the current year', () => {
    render(
      <MarketingFooter variant='minimal' columns={MARKETING_FOOTER_COLUMNS} />
    );
    expect(document.querySelector('.mf-copyright')?.textContent).toContain(
      `© ${new Date().getFullYear()} Jovie Technology Inc.`
    );
  });

  it('prints the server copyright year instead of the browser clock', () => {
    render(
      <MarketingFooter
        variant='minimal'
        columns={MARKETING_FOOTER_COLUMNS}
        copyrightYear={2026}
      />
    );
    expect(document.querySelector('.mf-copyright')?.textContent).toContain(
      '© 2026 Jovie Technology Inc.'
    );
  });
});

describe('prerendered homepage pathname', () => {
  it('MarketingFooter.tsx reads "/index" as "/" via usePublicPathname', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const source = readFileSync(
      resolve(process.cwd(), 'components/site/MarketingFooter.tsx'),
      'utf8'
    );
    expect(source).toContain('usePublicPathname');
    expect(source).not.toMatch(/\busePathname\b/);
  });

  it('tags the footer with the Pen section it is diffed against', () => {
    render(
      <MarketingFooter
        variant='minimal'
        penSection='footer'
        columns={MARKETING_FOOTER_COLUMNS}
      />
    );
    expect(screen.getByTestId('marketing-footer')).toHaveAttribute(
      'data-pen-section',
      'footer'
    );
  });
});
