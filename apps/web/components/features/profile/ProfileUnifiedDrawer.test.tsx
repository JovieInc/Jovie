import { cleanup, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PublicContact } from '@/types/contacts';
import { ProfileUnifiedDrawer } from './ProfileUnifiedDrawer';
import { ProfilePhoneTransferContext } from './profile-phone-transfer-context';
import { PROFILE_STORY_ARTIST } from './profile-story-fixture';

vi.mock('@/features/profile/ProfileDrawerShell', () => ({
  ProfileDrawerShell: ({
    children,
    dataTestId,
    title,
    navigationLevel,
    floating,
    onBack,
    anchorRef,
  }: {
    readonly children: React.ReactNode;
    readonly dataTestId?: string;
    readonly title?: string;
    readonly navigationLevel?: string;
    readonly floating?: boolean;
    readonly onBack?: () => void;
    readonly anchorRef?: unknown;
  }) => (
    <div
      data-testid={dataTestId ?? 'profile-drawer-shell'}
      data-title={title}
      data-navigation-level={navigationLevel}
      data-floating={String(Boolean(floating))}
      data-has-back={String(Boolean(onBack))}
      data-has-anchor={String(Boolean(anchorRef))}
    >
      {children}
    </div>
  ),
}));

vi.mock('@/features/profile/AboutSection', () => ({
  AboutSection: (props: {
    readonly creditSegments?: readonly { readonly type: string }[];
    readonly contacts?: readonly { readonly id: string }[];
  }) => (
    <div
      data-testid='about-section'
      data-credit-segments={(props.creditSegments ?? [])
        .map(segment => segment.type)
        .join('|')}
      data-contacts={(props.contacts ?? [])
        .map(contact => contact.id)
        .join('|')}
    />
  ),
}));

vi.mock('@/features/profile/views/MenuView', () => ({
  MenuView: (props: { onOpenReleaseCredits?: () => void }) => (
    <div
      data-testid='menu-view'
      data-has-release-credits={String(Boolean(props.onOpenReleaseCredits))}
    />
  ),
}));

vi.mock('@/features/profile/TourModePanel', () => ({
  TourDrawerContent: () => <div data-testid='tour-drawer-content' />,
}));

vi.mock('@/features/profile/StaticListenInterface', () => ({
  StaticListenInterface: () => <div data-testid='static-listen-interface' />,
}));

function NotificationFlow({
  presentation,
  onFlowClosed,
}: {
  presentation: string;
  onFlowClosed: () => void;
}) {
  return (
    <button type='button' onClick={onFlowClosed}>
      {presentation}
    </button>
  );
}

vi.mock(
  '@/features/profile/artist-notifications-cta/ArtistNotificationsCTA',
  () => ({ ArtistNotificationsCTA: NotificationFlow })
);
vi.mock(
  '@/features/profile/artist-notifications-cta/TwoStepNotificationsCTA',
  () => ({ TwoStepNotificationsCTA: NotificationFlow })
);

vi.mock('@/components/molecules/TipSelector', () => ({
  TipSelector: () => <div data-testid='tip-selector' />,
}));

vi.mock('@/features/profile/views/PayView', () => ({
  PayView: () => <div data-testid='pay-view' />,
}));

vi.mock('@/features/share/PublicShareMenu', () => ({
  PublicShareActionList: () => <div data-testid='public-share-action-list' />,
}));

vi.mock('@/features/profile/artist-contacts-button/useArtistContacts', () => ({
  useArtistContacts: () => ({
    getActionHref: () => 'mailto:test@example.com',
    trackAction: vi.fn(),
  }),
}));

vi.mock('@/lib/analytics', () => ({ track: vi.fn() }));

const artist = PROFILE_STORY_ARTIST;

const bookingContact: PublicContact = {
  id: 'contact-1',
  role: 'bookings',
  roleLabel: 'Booking',
  territorySummary: 'Worldwide',
  territoryCount: 1,
  channels: [{ type: 'email', encoded: 'bW9va0BleGFtcGxlLmNvbQ==' }],
};

const baseProps = {
  open: true,
  onOpenChange: vi.fn(),
  onViewChange: vi.fn(),
  artist,
  socialLinks: [],
  contacts: [bookingContact],
  primaryChannel: vi.fn() as never,
  dsps: [],
  isSubscribed: false,
  contentPrefs: { newMusic: true, tourDates: true, merch: true, general: true },
  onTogglePref: vi.fn(),
  onUnsubscribe: vi.fn(),
  isUnsubscribing: false,
  shareContext: undefined as never,
  hasTip: false,
  hasContacts: true,
  hasTourDates: false,
  hasReleases: false,
};

describe('ProfileUnifiedDrawer', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('never promotes an older drawer row when the newest song has no link', () => {
    const song = {
      id: 'old',
      slug: 'older',
      title: 'Older',
      releaseDate: '2024-01-01',
      releaseType: 'single',
      artistNames: [artist.name, 'Harbour Lights'],
      artworkUrl: null,
    };
    render(
      <ProfileUnifiedDrawer
        {...baseProps}
        view='releases'
        hasReleases
        releases={[
          song,
          {
            ...song,
            id: 'new',
            slug: '',
            title: 'Newest',
            releaseDate: '2026-01-01',
          },
        ]}
      />
    );
    expect(screen.getByText('Single with Harbour Lights')).toBeVisible();
    expect(screen.queryByText('Latest')).toBeNull();
    expect(screen.queryByText('Newest')).toBeNull();
  });

  it('places the opt-in phone transfer beside the root menu, not in Share', () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({
        matches: true,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }))
    );
    const { rerender } = render(
      <ProfileUnifiedDrawer {...baseProps} view='menu' />
    );
    const phone = () => screen.queryByRole('button', { name: 'Open On Phone' });
    expect(phone()).toBeNull();

    rerender(
      <ProfilePhoneTransferContext value={artist.handle}>
        <ProfileUnifiedDrawer {...baseProps} view='menu' />
      </ProfilePhoneTransferContext>
    );
    const menu = screen.getByTestId('menu-view');
    expect(menu.nextElementSibling).toBe(
      screen.getByRole('button', { name: 'Open On Phone' })
    );

    rerender(
      <ProfilePhoneTransferContext value={artist.handle}>
        <ProfileUnifiedDrawer {...baseProps} view='share' />
      </ProfilePhoneTransferContext>
    );
    expect(phone()).toBeNull();
  });

  it.each([true, false])(
    'lets Subscribe own one drawer and dismiss it (two step %s)',
    subscribeTwoStep => {
      const onOpenChange = vi.fn();
      render(
        <ProfileUnifiedDrawer
          {...baseProps}
          view='subscribe'
          subscribeTwoStep={subscribeTwoStep}
          onOpenChange={onOpenChange}
        />
      );
      expect(
        screen.queryByTestId('profile-menu-drawer')
      ).not.toBeInTheDocument();
      screen.getByRole('button', { name: 'drawer' }).click();
      expect(onOpenChange).toHaveBeenCalledWith(false);
    }
  );

  it('routes selected credits and contacts into the About destination (JOV-6199)', () => {
    render(
      <ProfileUnifiedDrawer
        {...baseProps}
        view='about'
        creditSegments={[
          { type: 'text', text: 'Credited on "' },
          {
            type: 'release',
            text: 'Neon Circuit',
            href: '/timwhite/neon-circuit',
          },
          { type: 'text', text: '".' },
        ]}
      />
    );

    const about = screen.getByTestId('profile-mode-drawer-about');
    expect(about).toBeInTheDocument();
    const section = screen.getByTestId('about-section');
    expect(section).toHaveAttribute(
      'data-credit-segments',
      'text|release|text'
    );
    expect(section).toHaveAttribute('data-contacts', 'contact-1');
  });

  it('opens share directly with close only, floating above the safe area', () => {
    render(<ProfileUnifiedDrawer {...baseProps} view='share' />);

    const shell = screen.getByTestId('profile-menu-drawer');
    expect(shell).toHaveAttribute('data-navigation-level', 'direct');
    expect(shell).toHaveAttribute('data-has-back', 'false');
    expect(shell).toHaveAttribute('data-floating', 'true');
    expect(screen.getByTestId('public-share-action-list')).toBeVisible();
  });

  it('passes the desktop anchor through so the menu opens as a popover', () => {
    render(
      <ProfileUnifiedDrawer
        {...baseProps}
        view='menu'
        anchorRef={{ current: null }}
      />
    );

    expect(screen.getByTestId('profile-menu-drawer')).toHaveAttribute(
      'data-has-anchor',
      'true'
    );
  });

  it('keeps back when share is reached from the menu', () => {
    const { rerender } = render(
      <ProfileUnifiedDrawer {...baseProps} view='menu' />
    );
    rerender(<ProfileUnifiedDrawer {...baseProps} view='share' />);

    const shell = screen.getByTestId('profile-menu-drawer');
    expect(shell).toHaveAttribute('data-navigation-level', 'secondary');
    expect(shell).toHaveAttribute('data-has-back', 'true');
    expect(shell).toHaveAttribute('data-floating', 'false');
    expect(screen.getByTestId('public-share-action-list')).toBeVisible();
  });

  it('names the recipient in the pay drawer title, not in a body block', () => {
    render(
      <ProfileUnifiedDrawer
        {...baseProps}
        view='pay'
        socialLinks={[
          {
            id: 'venmo-1',
            platform: 'venmo',
            url: 'https://venmo.com/u/timwhite',
          } as never,
        ]}
      />
    );

    expect(
      document.querySelector(`[data-title="Pay ${artist.name}"]`)
    ).not.toBeNull();
    expect(screen.getByTestId('pay-view')).toBeInTheDocument();
    expect(screen.queryByTestId('profile-pay-recipient')).toBeNull();
  });

  it('offers release credits from the menu only when a handler is provided', () => {
    const { rerender } = render(
      <ProfileUnifiedDrawer {...baseProps} view='menu' />
    );
    expect(screen.getByTestId('menu-view')).toHaveAttribute(
      'data-has-release-credits',
      'false'
    );
    rerender(
      <ProfileUnifiedDrawer
        {...baseProps}
        view='menu'
        onOpenReleaseCredits={vi.fn()}
      />
    );
    expect(screen.getByTestId('menu-view')).toHaveAttribute(
      'data-has-release-credits',
      'true'
    );
  });

  it('renders the unsubscribe control as a plain button, not a stray menuitem', () => {
    render(<ProfileUnifiedDrawer {...baseProps} view='notifications' />);

    // The notifications list is not an ARIA menu; a `role="menuitem"`
    // without a `role="menu"` ancestor fails axe aria-required-parent.
    const unsubscribe = screen.getByRole('button', {
      name: /turn off notifications/i,
    });
    expect(unsubscribe).not.toHaveAttribute('role');
  });

  it('omits credits and contacts from About when the profile has none', () => {
    render(<ProfileUnifiedDrawer {...baseProps} view='about' contacts={[]} />);

    const section = screen.getByTestId('about-section');
    expect(section).toHaveAttribute('data-credit-segments', '');
    expect(section).toHaveAttribute('data-contacts', '');
  });

  it('keeps the unsubscribe control a non-submitting button that calls back', () => {
    const onUnsubscribe = vi.fn();
    render(
      <ProfileUnifiedDrawer
        {...baseProps}
        view='notifications'
        onUnsubscribe={onUnsubscribe}
      />
    );

    const unsubscribe = screen.getByRole('button', {
      name: /turn off notifications/i,
    });
    expect(unsubscribe).toHaveAttribute('type', 'button');
    unsubscribe.click();
    expect(onUnsubscribe).toHaveBeenCalledTimes(1);
  });
});
