import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HeaderNav } from '@/components/organisms/HeaderNav';
import { MarketingHeader } from '@/components/site/MarketingHeader';
import {
  CANONICAL_PUBLIC_SHELL_CONTEXT,
  CANONICAL_PUBLIC_SHELL_EVENTS,
} from '@/data/canonicalPublicShellOptimization';
import { HOME_MARKETING_HEADER_CTA } from '@/data/marketing/headerCta';
import { MARKETING_PEN_CONTRACT_IDS } from '@/data/marketing/penContracts';

const mockUsePathname = vi.fn<() => string | null>(() => '/about');
const mockTrack = vi.fn();

vi.mock('next/navigation', async importOriginal => {
  const actual = await importOriginal<typeof import('next/navigation')>();
  return {
    ...actual,
    usePathname: () => mockUsePathname(),
  };
});

vi.mock('@/lib/analytics', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/analytics')>();
  return {
    ...actual,
    track: (...args: unknown[]) => mockTrack(...args),
  };
});

describe('MarketingHeader', () => {
  beforeEach(() => {
    mockTrack.mockClear();
    mockUsePathname.mockReturnValue('/about');
    Object.defineProperty(window, 'scrollY', {
      configurable: true,
      value: 0,
    });
  });

  it.each([
    '/',
    '/product',
    '/pricing',
    '/about',
    '/instant-merch',
    '/cli',
    '/blog',
    '/download',
    '/artist-profiles',
  ])('shows the name alone on %s', pathname => {
    mockUsePathname.mockReturnValue(pathname);
    render(<MarketingHeader />);

    const logoLink = screen.getByTestId('site-logo-link');
    expect(logoLink).toHaveAttribute('href', '/');
    expect(logoLink.querySelector('[data-brand-mark-size]')).toBeNull();
    expect(logoLink.querySelectorAll('.jovie-wordmark')).toHaveLength(1);
  });

  it('keeps the ordinary header mark at its existing 20px size', () => {
    render(<HeaderNav logoVariant='icon' authMode='public-static' />);

    const logoLink = screen.getByTestId('site-logo-link');
    expect(logoLink.querySelector('[data-brand-mark-size]')).toHaveAttribute(
      'data-brand-mark-size',
      '20'
    );
    expect(logoLink.querySelector('svg')).toHaveAttribute('width', '20');
    expect(logoLink.querySelector('svg')).toHaveAttribute('height', '20');
  });

  it.each(['landing', 'homepage', 'minimal'] as const)(
    'never pairs a mark with the name in the %s presentation',
    variant => {
      render(<MarketingHeader variant={variant} />);

      const logo = screen.getByTestId('site-logo-link');
      // The landing header's name can fold; the others are the static drawing.
      expect(
        logo.querySelectorAll('.jovie-wordmark, [data-wordmark-master]')
      ).toHaveLength(1);
      expect(logo.querySelector('[data-brand-mark-size]')).toBeNull();
      expect(logo).not.toHaveTextContent('Jovie');
    }
  );

  it('reserves only enlarged row growth and releases its observer on unmount', () => {
    const observations: {
      element: Element;
      resize: () => void;
      disconnect: ReturnType<typeof vi.fn>;
    }[] = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        resize: () => void;
        disconnect = vi.fn();
        constructor(resize: () => void) {
          this.resize = resize;
        }
        observe(element: Element) {
          observations.push({
            element,
            resize: this.resize,
            disconnect: this.disconnect,
          });
        }
        unobserve() {}
      }
    );
    try {
      const view = render(<MarketingHeader />);
      const space = view.container.querySelector(
        '.marketing-header-growth-space'
      );
      const row = view.container.querySelector(
        '.marketing-glass-header__shell'
      )?.firstElementChild;
      expect(space).not.toBeNull();
      expect(row).toBeInstanceOf(HTMLElement);
      if (!(row instanceof HTMLElement) || !(space instanceof HTMLElement))
        throw new Error('Missing header geometry');
      row.style.minHeight = '44px';
      const bounds = vi.spyOn(row, 'getBoundingClientRect');
      const observation = observations.find(item => item.element === row);
      if (!observation) throw new Error('Header row must be observed');
      bounds.mockReturnValue(new DOMRect(0, 0, 1024, 44));
      observation.resize();
      expect(space.style.height).toBe('0px');
      bounds.mockReturnValue(new DOMRect(0, 0, 1024, 100));
      observation.resize();
      expect(space.style.height).toBe('56px');
      bounds.mockReturnValue(new DOMRect(0, 0, 1024, 44));
      observation.resize();
      expect(space.style.height).toBe('0px');
      view.unmount();
      expect(observation.disconnect).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('fires one canonical public-shell exposure receipt', () => {
    render(<MarketingHeader />);

    expect(mockTrack).toHaveBeenCalledTimes(1);
    expect(mockTrack).toHaveBeenCalledWith(
      CANONICAL_PUBLIC_SHELL_EVENTS.EXPOSURE,
      CANONICAL_PUBLIC_SHELL_CONTEXT
    );
  });

  it('renders the canonical public navigation when the center-nav flag is enabled', () => {
    render(<MarketingHeader />);

    expect(screen.getByTestId('header-nav')).toHaveAttribute(
      'data-pen-contract',
      MARKETING_PEN_CONTRACT_IDS.shell.header
    );
    expect(MARKETING_PEN_CONTRACT_IDS.shell.header).toBe('GTcgO');
    expect(screen.getByRole('link', { name: 'Product' })).toHaveAttribute(
      'href',
      '/product'
    );
    expect(screen.getByRole('link', { name: 'Pricing' })).toHaveAttribute(
      'href',
      '/pricing'
    );
    expect(screen.queryByRole('link', { name: 'About' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'For Artists' })).toBeNull();
    // One audience page so far: a plain link, not a caret over a single item.
    expect(screen.getByRole('link', { name: 'For artists' })).toHaveAttribute(
      'href',
      '/artist-profiles'
    );
    expect(screen.queryByRole('button', { name: /For/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Tools/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Features/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Resources/ })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Contact' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Log in' })).toHaveAttribute(
      'href',
      '/signin'
    );
    // The shared public CTA follows the open front-door contract into /start.
    expect(
      screen.getByRole('link', { name: 'Claim your free profile' })
    ).toHaveAttribute('href', '/start');
  });

  it('orders Customers, Product, and Pricing without a nav wordmark', () => {
    render(<MarketingHeader />);

    const navItems = Array.from(
      document.querySelector('.marketing-glass-header__nav')?.children ?? []
    ).map(item => {
      // Flyouts stay mounted for native popover entry; read the trigger only.
      const trigger = item.querySelector('button, a');
      return (trigger?.textContent ?? item.textContent ?? '').trim();
    });

    // LogoLink is the home control; do not duplicate "Jovie" in the nav (JOV-14240).
    expect(navItems).toEqual(['For artists', 'Product', 'Pricing']);
    expect(
      screen.getByTestId('site-logo-link').querySelector('.jovie-wordmark')
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Tools/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Features/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Resources/ })).toBeNull();
  });

  it('renders Customers as a plain link with no caret while only one audience has a page', () => {
    render(<MarketingHeader />);

    expect(screen.queryByRole('button', { name: /Customers/ })).toBeNull();
    const link = screen.getByRole('link', { name: 'For artists' });
    expect(link).toHaveAttribute('href', '/artist-profiles');
    expect(link.querySelector('svg')).toBeNull();
    expect(
      document.getElementById('marketing-header-flyout-customers')
    ).toBeNull();
  });

  it('uses the one claim CTA on the homepage header', () => {
    mockUsePathname.mockReturnValue('/');
    render(<MarketingHeader />);

    const ctas = screen.getAllByRole('link', {
      name: HOME_MARKETING_HEADER_CTA.label,
    });
    expect(ctas.length).toBeGreaterThanOrEqual(1);
    for (const cta of ctas) {
      expect(cta).toHaveAttribute('href', HOME_MARKETING_HEADER_CTA.href);
    }
    expect(HOME_MARKETING_HEADER_CTA.label).toBe('Claim your profile');
    expect(
      screen.queryByRole('link', { name: 'Request an Invite' })
    ).toBeNull();
  });

  it('scopes homepage-style header overrides to the artist-profiles route', () => {
    mockUsePathname.mockReturnValue('/artist-profiles');

    render(<MarketingHeader />);

    expect(screen.getByTestId('header-nav')).toHaveClass(
      'artist-profiles-home-header'
    );
    expect(screen.getByTestId('header-nav')).toHaveAttribute(
      'data-presentation',
      'marketing-glass'
    );
    expect(
      screen.getByRole('link', { name: 'Claim your free profile' })
    ).toHaveAttribute('href', '/start');
    expect(screen.queryByRole('link', { name: 'Get started' })).toBeNull();
  });

  it('keeps the legacy artist-profile alias on the same shared chrome', () => {
    mockUsePathname.mockReturnValue('/artist-profile');

    render(<MarketingHeader />);

    expect(screen.getByTestId('header-nav')).toHaveClass(
      'artist-profiles-home-header'
    );
  });

  it('does not leak artist-profile header overrides onto the homepage', () => {
    mockUsePathname.mockReturnValue('/');

    render(<MarketingHeader variant='homepage' />);

    expect(screen.getByTestId('header-nav')).not.toHaveClass(
      'artist-profiles-home-header'
    );
    expect(screen.getByRole('link', { name: 'Log in' })).toHaveAttribute(
      'href',
      '/signin'
    );
    expect(screen.getByRole('link', { name: 'Product' })).toHaveAttribute(
      'href',
      '/product'
    );
    expect(
      screen.getByRole('link', { name: HOME_MARKETING_HEADER_CTA.label })
    ).toHaveAttribute('href', HOME_MARKETING_HEADER_CTA.href);
  });

  it('docks with no glass at the top and fades it in once the sentinel scrolls away', () => {
    mockUsePathname.mockReturnValue('/artist-profiles');
    const observers: {
      callback: IntersectionObserverCallback;
      observed: Element[];
      disconnect: ReturnType<typeof vi.fn>;
    }[] = [];
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        observed: Element[] = [];
        disconnect = vi.fn();
        constructor(public callback: IntersectionObserverCallback) {
          observers.push(this);
        }
        observe(element: Element) {
          this.observed.push(element);
        }
        unobserve() {}
        takeRecords() {
          return [];
        }
      }
    );
    try {
      const { unmount } = render(<MarketingHeader />);
      const header = screen.getByTestId('header-nav');
      const sentinel = screen.getByTestId('header-nav-scroll-sentinel');

      expect(header).toHaveClass('header-nav--docked');
      expect(header).not.toHaveAttribute('data-scrolled');
      expect(sentinel).toHaveAttribute('aria-hidden', 'true');

      const observer = observers.find(item => item.observed.includes(sentinel));
      if (!observer) throw new Error('Sentinel must be observed');
      const fire = (isIntersecting: boolean) =>
        act(() => {
          observer.callback(
            [{ isIntersecting } as IntersectionObserverEntry],
            {} as IntersectionObserver
          );
        });

      fire(false);
      expect(header).toHaveAttribute('data-scrolled', 'true');
      fire(true);
      expect(header).not.toHaveAttribute('data-scrolled');

      unmount();
      expect(observer.disconnect).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('renders explicit custom nav links when the shared nav flag is enabled', () => {
    render(
      <MarketingHeader
        navLinks={[
          { href: '/artist-profiles', label: 'For Artists' },
          { href: '/pricing', label: 'Pricing' },
        ]}
      />
    );

    expect(screen.queryByRole('button', { name: /For/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Tools/ })).toBeNull();
    expect(screen.getByRole('link', { name: 'For Artists' })).toHaveAttribute(
      'href',
      '/artist-profiles'
    );
    expect(screen.getByRole('link', { name: 'Pricing' })).toHaveAttribute(
      'href',
      '/pricing'
    );
  });

  it('accepts a page-owned CTA contract without creating a header variant', () => {
    render(
      <MarketingHeader primaryCta={{ href: '/start', label: 'Get started' }} />
    );

    expect(screen.getByRole('link', { name: 'Get started' })).toHaveAttribute(
      'href',
      '/start'
    );
  });

  it('keeps glass actions in the desktop bar and the open phone menu', () => {
    render(
      <HeaderNav
        authMode='public-static'
        flyoutMenus={[]}
        hideDesktopNav={false}
        mobileNavLinks={[{ href: '/pricing', label: 'Pricing' }]}
        navLinks={[{ href: '/pricing', label: 'Pricing' }]}
        presentation='marketing-glass'
      />
    );

    expect(screen.getByRole('button', { name: 'Open menu' })).toBeVisible();
    expect(
      screen.getByRole('link', { name: 'Log in' }).parentElement?.parentElement
    ).toHaveClass('hidden', 'lg:flex');

    fireEvent.click(screen.getByRole('button', { name: 'Open menu' }));
    for (const variant of ['ghost', 'primary']) {
      expect(
        document.querySelectorAll(
          `[data-size="marketing-header"][data-variant="${variant}"]`
        )
      ).toHaveLength(2);
    }
    expect(
      screen.getByRole('dialog', { name: 'Mobile Navigation' })
    ).toHaveStyle({
      maxHeight: 'calc(100dvh - env(safe-area-inset-top))',
      overflowY: 'auto',
    });
  });
});
