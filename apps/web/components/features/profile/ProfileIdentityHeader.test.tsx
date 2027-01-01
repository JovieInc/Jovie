import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import type { LegacySocialLink } from '@/types/db';
import {
  CompactArtistIdentity,
  ProfileIdentityHeader,
} from './ProfileIdentityHeader';
import { ProfileIllustration } from './ProfileIllustration';

function social(platform: string, url: string): LegacySocialLink {
  return {
    id: platform,
    artist_id: 'artist-1',
    platform,
    url,
    clicks: 0,
    created_at: '2026-01-01T00:00:00.000Z',
  };
}

function renderHeader(
  overrides: Partial<React.ComponentProps<typeof ProfileIdentityHeader>> = {}
) {
  return render(
    <ProfileIdentityHeader
      name='Tim White'
      handle='tim'
      imageUrl='https://example.com/tim.jpg'
      profileHref='/tim'
      listenHref='/tim/listen'
      headingTestId='profile-header'
      {...overrides}
    />
  );
}

describe('ProfileIdentityHeader', () => {
  it('uses the plain primary link instead of a listening action', () => {
    renderHeader({ primaryLink: { href: '/support', label: 'Get Help' } });
    expect(screen.getByRole('link', { name: 'Get Help' })).toHaveAttribute(
      'href',
      '/support'
    );
    expect(screen.queryByText('Listen')).toBeNull();
    expect(screen.queryByText('Virtual')).toBeNull();
  });

  it('reserves the compact slot for native back', () => {
    vi.stubGlobal('jovieProfileBack', true);
    try {
      render(<CompactArtistIdentity name='Mint Orbit' imageUrl={null} />);
      const slot = screen.getByTestId('profile-compact-artist');
      expect(slot).toHaveAttribute('inert');
      expect(slot).toHaveClass('size-11', 'invisible');
      expect(slot.querySelector('img')).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('shows an illustrated artist name without a profile link', () => {
    render(
      <ProfileIllustration value>
        <ProfileIdentityHeader
          name='Example'
          handle='artist'
          imageUrl={null}
          profileHref='/artist'
          listenHref='/artist/listen'
        />
      </ProfileIllustration>
    );
    expect(screen.getByText('Example').closest('a')).toBeNull();
  });

  it.each([false, true])(
    'keeps the phone alert action for subscribed=%s',
    isSubscribed => {
      const onGetUpdatesClick = vi.fn();
      renderHeader({
        publicPhone: true,
        isSubscribed,
        onGetUpdatesClick,
        name: 'Theodora Vance and the Night Porters',
        imageUrl: null,
        isVerified: true,
      });
      const button = screen.getByRole('button', {
        name: isSubscribed ? 'Alerts On' : 'Get Alerts',
      });
      fireEvent.click(button);
      expect(onGetUpdatesClick).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('profile-identity-link')).toHaveAttribute(
        'data-long',
        'true'
      );
      expect(
        screen.getByTestId('profile-identity-portrait').querySelector('img')
      ).toBeNull();
    }
  );

  it('names the return to top control even when the compact name is hidden', () => {
    render(<CompactArtistIdentity name='Ivo Lindqvist' imageUrl={null} />);
    const compact = screen.getByTestId('profile-compact-artist');
    expect(compact).toHaveClass('size-11');
    expect(compact).toHaveAccessibleName('Back to top, Ivo Lindqvist');
    expect(compact.querySelector('a,button')).toBeNull();
  });

  it('renders the portrait, name heading, and jov.ie handle', () => {
    renderHeader();

    const header = screen.getByTestId('profile-identity-header');
    const heading = screen.getByRole('heading', {
      level: 1,
      name: 'Tim White',
    });
    expect(heading).toHaveAttribute('data-testid', 'profile-header');
    expect(within(heading).getByRole('link')).toHaveAttribute('href', '/tim');
    expect(screen.getByTestId('profile-identity-handle')).toHaveTextContent(
      'jov.ie/tim'
    );
    const portrait = header.querySelector('img');
    expect(portrait?.getAttribute('alt') ?? '').toBe('');
    expect(portrait?.closest('.h-20.w-20')).not.toBeNull();
    // Portrait + title stay mounted for route ViewTransition morph (JOV-14244).
    expect(screen.getByTestId('profile-identity-portrait')).toBeInTheDocument();
  });

  it('reuses the portrait for a decorative phone backdrop only while a photo exists', () => {
    const { unmount } = renderHeader({
      publicPhone: true,
      imageUrl: '/avatar.jpg',
    });
    const backdrop = screen
      .getByTestId('profile-identity-header')
      .querySelector('.profile-phone-backdrop');
    expect(screen.getByTestId('profile-identity-portrait')).toHaveStyle({
      width: '120px',
      height: '120px',
    });
    expect(backdrop).toHaveAttribute('aria-hidden', 'true');
    expect(backdrop).toHaveClass('profile-head-shade');
    expect(backdrop?.querySelector('img')).toHaveAttribute('alt', '');
    unmount();
    renderHeader({ publicPhone: true, imageUrl: null });
    expect(
      screen
        .getByTestId('profile-identity-header')
        .querySelector('.profile-phone-backdrop')
    ).toBeNull();
  });

  it('asks for a 2x source for the 160px desktop portrait and keeps the default 80px thumbnail', () => {
    renderHeader();
    const portrait = screen
      .getByTestId('profile-identity-header')
      .querySelector('img');
    expect(portrait).toHaveAttribute(
      'sizes',
      '(min-width: 1024px) 320px, 80px'
    );
  });

  it('server-renders the priority portrait with a high-priority responsive preload', () => {
    const html = renderToStaticMarkup(
      <ProfileIdentityHeader
        name='Tim White'
        handle='tim'
        imageUrl='https://example.com/tim.jpg'
        profileHref='/tim'
        listenHref='/tim/listen'
        imagePriority
      />
    );
    const document = new DOMParser().parseFromString(html, 'text/html');
    const portrait = document.querySelector(
      '[data-testid="profile-identity-portrait"] img'
    );
    const preload = document.querySelector('link[rel="preload"][as="image"]');

    expect(portrait?.getAttribute('fetchpriority')).toBe('high');
    expect(portrait?.getAttribute('loading')).not.toBe('lazy');
    expect(preload?.getAttribute('fetchpriority')).toBe('high');
    expect(portrait?.getAttribute('srcset')).toBeTruthy();
    expect(preload?.getAttribute('imagesrcset')).toBe(
      portrait?.getAttribute('srcset')
    );
    expect(preload?.getAttribute('imagesizes')).toBe(
      portrait?.getAttribute('sizes')
    );
  });

  it('shows the verified state as a glyph with a tooltip, never the word', () => {
    renderHeader({ isVerified: true });

    const glyph = screen.getByRole('img', { name: 'Verified Jovie Profile' });
    expect(glyph).toHaveAttribute('title', 'Verified Jovie Profile');
    expect(screen.getByTestId('profile-identity-header')).not.toHaveTextContent(
      /verified/i
    );
  });

  it('hides the verified glyph for unverified profiles', () => {
    renderHeader({ isVerified: false });
    expect(screen.queryByTestId('profile-identity-verified')).toBeNull();
  });

  it('retains the circular fallback and verification after portrait failure', () => {
    const { container } = renderHeader({ isVerified: true });
    fireEvent.error(container.querySelector('img')!);
    const portrait = screen.getByTestId('profile-identity-portrait');
    expect(portrait).toHaveClass('rounded-full');
    expect(portrait).toHaveTextContent('TW');
    expect(portrait.querySelector('[role="img"]')).toHaveAttribute(
      'aria-hidden',
      'true'
    );
    expect(
      screen.getByRole('img', { name: 'Verified Jovie Profile' })
    ).toBeVisible();
  });

  it('renders the Listen action as flat frosted glass with a 44px hit area', () => {
    const onListenClick = vi.fn(event => event.preventDefault());
    renderHeader({ onListenClick });

    const listen = screen.getByRole('link', { name: 'Listen' });
    expect(listen).toHaveAttribute('href', '/tim/listen');
    expect(listen).toHaveClass('h-11');
    expect(listen).not.toHaveAttribute('aria-current');
    expect(listen.firstElementChild).toHaveClass(
      'profile-glass-pill',
      'profile-glass-pill--flat',
      'h-7',
      'font-medium'
    );
    fireEvent.click(listen);
    expect(onListenClick).toHaveBeenCalledTimes(1);
  });

  it('draws the keyboard focus ring on the 28px pill face, not the 44px hit slot', () => {
    renderHeader();

    const listen = screen.getByRole('link', { name: 'Listen' });
    const pillFace = listen.firstElementChild;
    expect(pillFace).toHaveClass(
      'group-has-focus-visible:ring-2',
      'group-has-focus-visible:ring-focus'
    );
    expect(listen.className).toContain('focus-visible:outline-none');
    expect(listen.className).not.toContain('focus-visible:ring');
  });

  it('marks Listen as the current page while Music is open', () => {
    renderHeader({ isListenActive: true });
    expect(screen.getByRole('link', { name: 'Listen' })).toHaveAttribute(
      'aria-current',
      'page'
    );
  });

  describe('with fan updates enabled (Get Alerts primary; JOV-6564)', () => {
    it('makes Get Alerts the fan subscribe primary, with no Listen pill', () => {
      const onGetUpdatesClick = vi.fn();
      renderHeader({ onGetUpdatesClick });

      const primary = screen.getByRole('button', { name: 'Get Alerts' });
      expect(primary).toHaveAttribute('data-slot', 'plain-button');
      expect(primary.parentElement).toHaveClass('h-11', 'flex-1');
      const pillFace = primary.parentElement?.querySelector(
        '.profile-glass-pill'
      );
      expect(pillFace).toHaveClass(
        'profile-glass-pill',
        'profile-glass-pill--flat',
        'h-7'
      );
      expect(screen.queryByTestId('profile-identity-listen')).toBeNull();

      fireEvent.click(primary);
      expect(onGetUpdatesClick).toHaveBeenCalledTimes(1);
    });

    it('keeps the hover footprint identical to rest: the overlay trigger paints nothing', () => {
      // JOV-7413: the ghost Button overlay used to paint its hover fill across
      // the full 44px hit slot, so the control looked bigger on hover than at
      // rest. The trigger must stay layout-only; the 28px pill face owns any
      // hover tint.
      renderHeader({ onGetUpdatesClick: vi.fn() });

      const primary = screen.getByRole('button', { name: 'Get Alerts' });
      expect(primary.className).not.toMatch(/hover:|active:|transition/);
      expect(primary).toHaveClass('absolute', 'inset-0');
      const pillFace = primary.parentElement?.querySelector(
        '.profile-glass-pill'
      );
      expect(pillFace?.className).toContain('group-hover:bg-interactive-hover');
    });

    it('reads Alerts On when the viewer already gets updates, same geometry', () => {
      const { rerender } = renderHeader({ onGetUpdatesClick: vi.fn() });
      const before = screen.getByTestId('profile-identity-get-updates');
      const beforeClass = before.className;

      rerender(
        <ProfileIdentityHeader
          name='Tim White'
          handle='tim'
          imageUrl='https://example.com/tim.jpg'
          profileHref='/tim'
          listenHref='/tim/listen'
          onGetUpdatesClick={vi.fn()}
          isSubscribed
        />
      );
      const after = screen.getByTestId('profile-identity-get-updates');
      expect(after).toHaveAccessibleName('Alerts On');
      expect(after).toHaveAttribute('data-subscribed', 'true');
      expect(after.className).toBe(beforeClass);
    });

    it('keeps Get Alerts and its row height when there is nowhere to listen', () => {
      renderHeader({
        onGetUpdatesClick: vi.fn(),
        hasListenDestination: false,
      });
      expect(
        screen.getByRole('button', { name: 'Get Alerts' })
      ).toBeInTheDocument();
      expect(screen.queryByTestId('profile-identity-listen')).toBeNull();
      expect(screen.getByTestId('profile-identity-actions')).toHaveClass(
        'min-h-11'
      );
    });
  });

  it('keeps Listen as the primary pill when fans cannot subscribe (no Get Alerts)', () => {
    const { unmount } = renderHeader();
    expect(screen.queryByTestId('profile-identity-get-updates')).toBeNull();
    expect(screen.getByRole('link', { name: 'Listen' })).toHaveClass('flex-1');
    unmount();

    renderHeader({ hasListenDestination: false });
    expect(screen.queryByTestId('profile-identity-listen')).toBeNull();
  });

  it('renders safe social links with brand labels and reports clicks', () => {
    const onSocialClick = vi.fn();
    renderHeader({
      onSocialClick,
      socialLinks: [
        social('instagram', 'https://instagram.com/tim'),
        social('tiktok', 'https://www.tiktok.com/@tim'),
        social('twitter', 'javascript:alert(1)'),
      ],
    });

    const row = screen.getByTestId('profile-identity-social-row');
    const links = within(row).getAllByRole('link');
    expect(links).toHaveLength(2);
    const tiktok = within(row).getByRole('link', {
      name: 'Follow Tim White on TikTok',
    });
    expect(tiktok).toHaveClass('h-11', 'w-11');
    expect(tiktok).toHaveAttribute('rel', 'noopener noreferrer');
    fireEvent.click(tiktok);
    expect(onSocialClick).toHaveBeenCalledWith(
      expect.objectContaining({ platform: 'tiktok' })
    );
  });

  it('omits the social row when there are no links and supports a p heading', () => {
    renderHeader({ headingAs: 'p', socialLinks: [] });

    expect(screen.queryByTestId('profile-identity-social-row')).toBeNull();
    expect(screen.queryByRole('heading')).toBeNull();
  });
});

describe('ProfileIdentityHeader states', () => {
  const instagram = social('instagram', 'https://instagram.com/timwhite');

  it('opens the subscribe flow from the Get Alerts pill', async () => {
    const user = userEvent.setup();
    const onGetUpdatesClick = vi.fn();
    const { container } = renderHeader({
      onGetUpdatesClick,
      socialLinks: [instagram],
    });

    await user.click(screen.getByRole('button', { name: 'Get Alerts' }));
    expect(onGetUpdatesClick).toHaveBeenCalledTimes(1);
    await expectNoA11yViolations(container);
  });

  it('gives the Listen pill the whole row with no social links', async () => {
    const { container } = renderHeader({ socialLinks: [] });

    expect(screen.getByTestId('profile-identity-listen')).toBeInTheDocument();
    expect(screen.queryByTestId('profile-identity-social-row')).toBeNull();
    await expectNoA11yViolations(container);
  });

  it('shows only name and handle with no portrait, badge or destination', async () => {
    const { container } = renderHeader({
      imageUrl: null,
      isVerified: false,
      hasListenDestination: false,
    });

    expect(screen.queryByTestId('profile-identity-listen')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByTestId('profile-identity-handle')).toHaveTextContent(
      'jov.ie/tim'
    );
    await expectNoA11yViolations(container);
  });

  it('truncates a long name and handle inside the column', async () => {
    const name = 'Tim White and the Los Angeles After Hours Orchestra';
    const { container } = renderHeader({
      name,
      handle: 'timwhiteandthelosangelesafterhoursorchestra',
      onGetUpdatesClick: vi.fn(),
    });

    expect(screen.getByText(name)).toHaveClass('truncate');
    expect(screen.getByText(name)).toHaveAttribute('title', name);
    expect(screen.getByTestId('profile-identity-handle')).toHaveClass(
      'truncate'
    );
    await expectNoA11yViolations(container);
  });

  it('keeps the action row in reading order right to left', async () => {
    const { container } = render(
      <div dir='rtl' lang='ar'>
        <ProfileIdentityHeader
          name='تيم وايت'
          handle='tim'
          imageUrl='https://example.com/tim.jpg'
          profileHref='/tim'
          listenHref='/tim/listen'
          onGetUpdatesClick={vi.fn()}
          socialLinks={[instagram]}
        />
      </div>
    );

    expect(
      screen.getByRole('heading', { level: 1, name: 'تيم وايت' })
    ).toBeInTheDocument();
    const row = screen.getByTestId('profile-identity-actions');
    expect(within(row).getAllByRole('button')).toHaveLength(1);
    expect(within(row).getAllByRole('link')).toHaveLength(1);
    await expectNoA11yViolations(container);
  });
});
