import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, render, screen } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CookieActions } from '@/components/molecules/CookieActions';
import { CookieBannerSection } from '@/components/organisms/CookieBannerSection';
import {
  shouldPlaceCookieBannerAbovePublicProfileDock,
  shouldSuppressCookieBannerForPathname,
} from '@/lib/cookies/banner-visibility';

const mockPathname = vi.hoisted(() => vi.fn(() => '/'));
const appRoot = resolve(__dirname, '../..');

function readAppSource(relativePath: string): string {
  return readFileSync(resolve(appRoot, relativePath), 'utf8');
}

vi.mock('next/navigation', () => ({
  usePathname: mockPathname,
}));

vi.mock('@/lib/cookies/consent', () => ({
  saveConsent: vi.fn(),
}));

function setCookie(value: string) {
  Object.defineProperty(document, 'cookie', {
    configurable: true,
    writable: true,
    value,
  });
}

describe('CookieActions', () => {
  it('keeps every compact action touch-sized and dispatches its callback', () => {
    const onAcceptAll = vi.fn();
    const onRejectAll = vi.fn();
    const onCustomize = vi.fn();

    render(
      <CookieActions
        compact
        onAcceptAll={onAcceptAll}
        onRejectAll={onRejectAll}
        onCustomize={onCustomize}
      />
    );

    const actions = [
      screen.getByRole('button', { name: 'Reject all' }),
      screen.getByRole('button', { name: 'Customize' }),
      screen.getByRole('button', { name: 'Accept all' }),
    ];
    for (const action of actions) {
      expect(action).toHaveAttribute('data-size', 'marketing');
      expect(action).toHaveAttribute('data-variant', 'secondary');
      expect(action.style.height).toBe('');
      expect(action.className.split(' ')).toContain('my-2');
      fireEvent.click(action);
    }
    expect(onRejectAll).toHaveBeenCalledOnce();
    expect(onCustomize).toHaveBeenCalledOnce();
    expect(onAcceptAll).toHaveBeenCalledOnce();
  });

  it('keeps Accept all and Reject all comparably prominent on the same layer', () => {
    render(
      <CookieActions
        compact
        onAcceptAll={vi.fn()}
        onRejectAll={vi.fn()}
        onCustomize={vi.fn()}
      />
    );

    const rejectAll = screen.getByTestId('cookie-action-reject-all');
    const customize = screen.getByTestId('cookie-action-customize');
    const acceptAll = screen.getByTestId('cookie-action-accept-all');
    const layer = screen.getByTestId('cookie-actions');

    expect(layer).toContainElement(rejectAll);
    expect(layer).toContainElement(customize);
    expect(layer).toContainElement(acceptAll);
    // Consent choices are neutral actions; neither acceptance nor rejection
    // becomes the screen's preferred primary action.
    for (const action of [rejectAll, acceptAll, customize]) {
      expect(action).toHaveAttribute('data-variant', 'secondary');
    }
    expect(rejectAll).toHaveTextContent('Reject all');
    expect(acceptAll).toHaveTextContent('Accept all');
    expect(customize).toHaveTextContent('Customize');
    expect(Array.from(layer.children).map(child => child.textContent)).toEqual([
      'Reject all',
      'Accept all',
      'Customize',
    ]);

    for (const property of [
      'backgroundColor',
      'color',
      'border',
      'borderRadius',
      'fontSize',
      'fontWeight',
      'height',
      'padding',
    ] as const) {
      // Compare authored inline styles: jsdom 30 resolves undefined var()
      // tokens to initial computed values, which toHaveStyle would compare.
      expect(acceptAll.style[property]).toBe(rejectAll.style[property]);
    }
    expect(rejectAll).toHaveStyle({ borderRadius: 'var(--radius-sm)' });
    expect(customize).toHaveStyle({ borderRadius: 'var(--radius-sm)' });
  });

  it('does not dispatch disabled consent actions in either layout', () => {
    for (const compact of [true, false]) {
      const callback = vi.fn();
      const { unmount } = render(
        <CookieActions
          compact={compact}
          disabled
          onAcceptAll={callback}
          onRejectAll={callback}
          onCustomize={callback}
        />
      );
      for (const action of screen.getAllByRole('button')) {
        expect(action).toBeDisabled();
        fireEvent.click(action);
      }
      expect(callback).not.toHaveBeenCalled();
      unmount();
    }
  });

  it('keeps standard action spacing on canonical design tokens', () => {
    const source = readAppSource('components/molecules/CookieActions.tsx');
    expect(source).toContain(
      "const containerGap = compact ? '4px' : 'var(--space-2)'"
    );
    expect(source).not.toMatch(/--linear-(?:space|gap|container)-/);
  });
});

describe('CookieBannerSection', () => {
  afterEach(() => {
    setCookie('');
    mockPathname.mockReturnValue('/');
    document.documentElement.style.removeProperty('--cookie-banner-h');
  });

  it('renders banner and buttons when jv_cc_required cookie is 1', () => {
    setCookie('jv_cc_required=1');
    render(<CookieBannerSection />);
    expect(screen.getByTestId('cookie-banner')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Accept all' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Reject all' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Customize' })
    ).toBeInTheDocument();
  });

  it('puts the card in the server HTML when the page resolves it visible (LCP)', () => {
    // Painting the card only after hydration made it the LCP element on /claim
    // (~4.5s on the throttled-mobile entry gate, budget 4000ms).
    const html = renderToString(<CookieBannerSection initialVisible />);
    expect(html).toContain('data-testid="cookie-banner"');
    expect(html).toContain('Essential cookies keep Jovie working.');
    expect(renderToString(<CookieBannerSection />)).not.toContain(
      'data-testid="cookie-banner"'
    );
  });

  it('shows the banner when jv_cc_required cookie is absent (fail closed)', () => {
    setCookie('');
    render(<CookieBannerSection />);
    expect(screen.getByTestId('cookie-banner')).toBeInTheDocument();
  });

  it('hides the banner when jv_cc_required cookie is 0', () => {
    setCookie('jv_cc_required=0');
    render(<CookieBannerSection />);
    expect(screen.queryByTestId('cookie-banner')).not.toBeInTheDocument();
  });

  it.each([
    '/desktop-auth',
    '/start',
    '/start/access',
    '/auth/native-complete',
    '/signin',
    '/signin/sso-callback',
    '/signup',
    '/sign-in',
    '/sign-up',
    '/sso-callback',
  ])('suppresses auth utility route %s', pathname => {
    expect(shouldSuppressCookieBannerForPathname(pathname)).toBe(true);
  });

  it.each(['/hud', '/hud/wiki', '/hud-tv'])(
    'suppresses authenticated Ops surface %s',
    pathname => {
      expect(shouldSuppressCookieBannerForPathname(pathname)).toBe(true);
    }
  );

  it('does not suppress public routes that share a prefix', () => {
    expect(shouldSuppressCookieBannerForPathname('/huddle')).toBe(false);
  });

  it.each([
    ['/tim', true],
    ['/tim/alerts', true],
    ['//tim//alerts', true],
    ['/dualipa/merch/card-1', true],
    ['/pricing', false],
    ['/artist-profiles', false],
    ['/app/profile', false],
    ['/', false],
  ])('classifies profile dock placement for %s', (pathname, expected) => {
    expect(shouldPlaceCookieBannerAbovePublicProfileDock(pathname)).toBe(
      expected
    );
  });

  it('renders as floating bottom-right card (not full-width bar) with correct classes and compact actions when required', () => {
    setCookie('jv_cc_required=1');
    render(<CookieBannerSection />);
    const banner = screen.getByTestId('cookie-banner');
    expect(banner).toBeInTheDocument();
    // Floating positioning (not inset-x-0)
    expect(banner.className).toContain('fixed');
    expect(banner.className).toContain('bottom-4');
    expect(banner.className).toContain('right-4');
    expect(banner.className).toContain('max-w-85');
    // Inner card surface matching upgrade compact + floating
    const card = banner.firstChild as HTMLElement;
    expect(card.className).toContain('rounded-2xl');
    expect(card.className).toContain('border-(--app-shell-frame-seam)');
    expect(card.className).toContain('bg-surface-1');
    expect(card.className).toContain('shadow-card');
    // Compact actions always visible (no mobile Manage toggle)
    expect(
      screen.queryByRole('button', { name: /manage/i })
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Accept all' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Customize' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Reject all' })
    ).toBeInTheDocument();
    // Action geometry belongs to the canonical Button; browser coverage verifies
    // the 28px face and the larger owned target, which jsdom cannot measure.
    for (const button of screen.getAllByRole('button')) {
      expect(button).toHaveAttribute('data-size', 'marketing');
      expect(button.style.height).toBe('');
    }
    // Privacy link present (condensed legal text)
    expect(banner.textContent).toContain(
      'Essential cookies keep Jovie working'
    );
    expect(screen.getByRole('link', { name: /privacy/i })).toHaveAttribute(
      'href',
      '/legal/privacy'
    );
  });

  it('gives the preferences modal sole ownership of the consent surface', async () => {
    setCookie('jv_cc_required=1');
    render(<CookieBannerSection />);

    await vi.waitFor(() => {
      expect(
        document.documentElement.style.getPropertyValue('--cookie-banner-h')
      ).toBe('28px');
    });

    fireEvent.click(screen.getByRole('button', { name: /customize/i }));
    await screen.findByRole('dialog', { name: /cookie preferences/i });

    expect(screen.queryByTestId('cookie-banner')).not.toBeInTheDocument();
    expect(
      screen.getByRole('dialog', { name: /cookie preferences/i })
    ).toBeInTheDocument();
    await vi.waitFor(() => {
      expect(
        document.documentElement.style.getPropertyValue('--cookie-banner-h')
      ).toBe('');
    });

    fireEvent.click(screen.getByRole('button', { name: /cancel/i }));

    expect(
      screen.queryByRole('dialog', { name: /cookie preferences/i })
    ).not.toBeInTheDocument();
    expect(screen.getByTestId('cookie-banner')).toBeInTheDocument();
    await vi.waitFor(() => {
      expect(
        document.documentElement.style.getPropertyValue('--cookie-banner-h')
      ).toBe('28px');
    });
  });

  it('publishes --cookie-banner-h CSS var for coordinated floating surfaces', async () => {
    setCookie('jv_cc_required=1');
    render(<CookieBannerSection />);
    // The ResizeObserver effect in Section sets the var from data-testid rect
    await vi.waitFor(() => {
      const h =
        document.documentElement.style.getPropertyValue('--cookie-banner-h');
      // Non-empty when visible (exact px depends on jsdom layout, but presence + numeric)
      expect(h).toMatch(/^\d/);
    });
  });

  it('does not publish a bottom reservation for a nonzero top-positioned profile banner', async () => {
    mockPathname.mockReturnValue('/tim');
    setCookie('jv_cc_required=1');
    const rectSpy = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockReturnValue({
        x: 68,
        y: 8,
        top: 8,
        right: 322,
        bottom: 126,
        left: 68,
        width: 254,
        height: 118,
        toJSON: () => ({}),
      });

    try {
      render(<CookieBannerSection />);
      expect(screen.getByTestId('cookie-banner')).toHaveClass(
        'cookie-banner-card--above-public-profile-dock'
      );
      await vi.waitFor(() => {
        expect(
          document.documentElement.style.getPropertyValue('--cookie-banner-h')
        ).toBe('');
      });
    } finally {
      rectSpy.mockRestore();
    }
  });

  // The published reservation includes the rendered bottom inset plus a 12px
  // separation gap. jsdom reports 0 measured height, so the implementation
  // uses its 16px non-profile fallback and the value reduces to 28px.
  it('reserves bottom inset + separation gap above the measured banner height', async () => {
    setCookie('jv_cc_required=1');
    render(<CookieBannerSection />);
    await vi.waitFor(() => {
      const h =
        document.documentElement.style.getPropertyValue('--cookie-banner-h');
      expect(h).toBe('28px');
    });
  });

  it('does not render Manage toggle or full bar chrome in floating card mode', () => {
    setCookie('jv_cc_required=1');
    render(<CookieBannerSection />);
    expect(screen.queryByText(/manage/i)).not.toBeInTheDocument();
    const banner = screen.getByTestId('cookie-banner');
    // No unprefixed full-width classes: wider than a phone it stays a card
    // (the phone bottom sheet is max-sm: scoped).
    expect(banner.className.split(' ')).not.toContain('inset-x-0');
    expect(banner.className).not.toContain('backdrop-blur-md');
  });
});
