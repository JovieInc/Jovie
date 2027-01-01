import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { PreviewPanelData } from '@/app/app/(shell)/dashboard/PreviewPanelContext';
import { APP_ROUTES } from '@/constants/routes';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import {
  PROFILE_SUMMARY_CLASSNAME,
  ProfileBentoView,
  ProfileSidebarHeaderCard,
} from './ProfileContactSidebarSections';

vi.mock('./ProfileSmartLinkAnalytics', async importOriginal => ({
  ...(await importOriginal<typeof import('./ProfileSmartLinkAnalytics')>()),
  ProfileSmartLinkAnalytics: () => null,
}));

const analyticsState = vi.hoisted(() => ({
  data: { profile_views: 52, total_clicks: 63 } as {
    profile_views: number;
    total_clicks: number;
  } | null,
}));

vi.mock('@/lib/queries', () => ({
  useDashboardAnalyticsQuery: () => ({
    data: analyticsState.data,
    isPending: false,
    isFetching: false,
    isError: false,
  }),
}));

const previewData: PreviewPanelData = {
  username: 'alex',
  displayName: 'Alex Rivera',
  avatarUrl: null,
  bio: 'Independent artist',
  genres: null,
  location: null,
  hometown: null,
  activeSinceYear: null,
  links: [],
  profilePath: '/alex',
  dspConnections: {
    spotify: { connected: false, artistName: null },
    appleMusic: { connected: false, artistName: null },
  },
};

describe('ProfileBentoView', () => {
  it('keeps the preview but offers neither copy nor open while private', () => {
    render(
      <ProfileBentoView
        previewData={previewData}
        profileUrl='https://jov.ie/paper-satellites'
        blocker={{
          message: 'Profile private. Check your claim.',
          href: '/claim?state=status',
        }}
      />
    );
    expect(screen.getByTestId('profile-preview-entity-header')).toBeVisible();
    expect(screen.queryByTestId('profile-smart-link-control')).toBeNull();
    expect(
      screen.getByRole('link', { name: /Check your claim/ })
    ).toHaveAttribute('href', '/claim?state=status');
  });

  it('renders the canonical EntityHeader with profile identity', () => {
    render(
      <ProfileBentoView
        previewData={previewData}
        profileUrl='https://jov.ie/alex'
      />
    );

    const header = screen.getByTestId('profile-preview-entity-header');
    expect(header).toHaveAttribute('data-layout', 'inline');
    expect(header).toHaveTextContent('Alex Rivera');
    expect(header).toHaveTextContent('@alex');
  });

  it('routes the current Profile label to its canonical destination', () => {
    render(
      <ProfileBentoView
        previewData={previewData}
        profileUrl='https://jov.ie/alex'
      />
    );

    expect(
      screen.getByRole('link', { name: 'Manage In Profile' })
    ).toHaveAttribute('href', APP_ROUTES.PRESENCE);
  });

  it('passes the projected destination to the host callback', async () => {
    const onManageConnections = vi.fn();
    render(
      <ProfileBentoView
        previewData={previewData}
        profileUrl='https://jov.ie/alex'
        onManageConnections={onManageConnections}
      />
    );

    const button = screen.getByRole('button', { name: 'Manage In Profile' });
    button.click();
    expect(onManageConnections).toHaveBeenCalledExactlyOnceWith(
      APP_ROUTES.PRESENCE
    );
  });
  it('always hands off to Profile without a rollout provider', () => {
    render(
      <ProfileBentoView
        previewData={previewData}
        profileUrl='https://jov.ie/alex'
      />
    );
    expect(
      screen.getByRole('link', { name: 'Manage In Profile' })
    ).toHaveAttribute('href', APP_ROUTES.PRESENCE);
  });
});

it('carries source verification into the profile rail through image failure without treating DSP connection as verification', () => {
  const props = {
    previewData: {
      ...previewData,
      isVerified: true,
      avatarUrl: 'https://example.com/missing.jpg',
    },
    profileUrl: 'https://jov.ie/alex',
  };
  const { container, rerender } = render(<ProfileBentoView {...props} />);
  fireEvent.error(container.querySelector('img')!);
  expect(
    screen.getByRole('img', { name: 'Verified Jovie Profile' })
  ).toBeInTheDocument();
  expect(
    screen
      .getByTestId('profile-preview-entity-header')
      .querySelector('[data-entity-header-thumbnail-variant]')
  ).toHaveAttribute('data-entity-header-thumbnail-variant', 'person');
  rerender(
    <ProfileBentoView
      {...props}
      previewData={{
        ...props.previewData,
        isVerified: false,
        dspConnections: {
          ...previewData.dspConnections,
          spotify: { connected: true, artistName: 'Alex Rivera' },
        },
      }}
    />
  );
  expect(
    screen.queryByRole('img', { name: 'Verified Jovie Profile' })
  ).toBeNull();
});

describe('ProfileContactSidebarSections states', () => {
  it('shows a new profile by handle with zero links and closes on request', async () => {
    const onClose = vi.fn();
    const { container } = render(
      <ProfileSidebarHeaderCard
        previewData={{ ...previewData, displayName: '', bio: null }}
        profileUrl='https://jov.ie/alex'
        onClose={onClose}
        overflowActions={[]}
      />
    );
    const card = screen.getByTestId('profile-contact-header-card');
    expect(card).toHaveTextContent('@alex');
    expect(card).toHaveTextContent('0 links');
    await expectNoA11yViolations(container);

    fireEvent.click(screen.getByRole('button', { name: /close/i }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('leaves the bio out when the profile has none', async () => {
    const { container } = render(
      <ProfileBentoView
        previewData={{ ...previewData, bio: null }}
        profileUrl='https://jov.ie/alex'
      />
    );
    const header = screen.getByTestId('profile-preview-entity-header');
    expect(header).toHaveTextContent('Alex Rivera');
    expect(header).not.toHaveTextContent('Independent artist');
    await expectNoA11yViolations(container);
  });

  it('keeps long identity text whole for assistive tech', async () => {
    const displayName =
      'The Extremely Long Artist Name Of A Collective With Many Members';
    const { container } = render(
      <ProfileBentoView
        previewData={{ ...previewData, displayName }}
        profileUrl='https://jov.ie/alex'
      />
    );
    expect(
      screen.getByTestId('profile-preview-entity-header')
    ).toHaveTextContent(displayName);
    await expectNoA11yViolations(container);
  });

  it('renders a right-to-left identity accessibly', async () => {
    const { container } = render(
      <div dir='rtl' lang='ar'>
        <ProfileBentoView
          previewData={{ ...previewData, displayName: 'ليلى حداد' }}
          profileUrl='https://jov.ie/alex'
        />
      </div>
    );
    expect(
      screen.getByTestId('profile-preview-entity-header')
    ).toHaveTextContent('ليلى حداد');
    await expectNoA11yViolations(container);
  });
});

describe('ProfileBentoView layout', () => {
  const detailedPreview: PreviewPanelData = {
    ...previewData,
    bio: null,
    location: 'Los Angeles, CA',
    hometown: 'New Brunswick, NJ',
    activeSinceYear: 2019,
    genres: ['House', 'Techno'],
    links: [
      {
        id: 'ig',
        title: 'Instagram',
        url: 'https://instagram.com/alexrivera',
        platform: 'instagram',
        isVisible: true,
      },
      {
        id: 'hidden',
        title: 'Hidden',
        url: 'https://example.com/hidden-link',
        platform: 'website',
        isVisible: false,
      },
    ],
    dspConnections: {
      spotify: { connected: true, artistName: 'Alex Rivera Live' },
      appleMusic: { connected: false, artistName: null },
    },
  };

  it('puts every block on one inset at every breakpoint', () => {
    render(
      <ProfileBentoView
        previewData={detailedPreview}
        profileUrl='https://jov.ie/alex'
      />
    );
    const summary = screen.getByTestId('profile-preview-summary');
    expect(summary.className).toBe(PROFILE_SUMMARY_CLASSNAME);
    expect(summary).toHaveClass('-mx-3', 'px-3', 'lg:-mx-4', 'lg:px-4');
    expect(summary.className).not.toMatch(/\blg:px-0\b/);
    const action = screen.getByRole('link', { name: 'Manage In Profile' });
    expect(summary).toContainElement(action);
    expect(summary).toContainElement(
      screen.getByTestId('profile-smart-link-control')
    );
    // Share link and hand-off sit on one row of the same inset, the action
    // at its own width rather than an edge-to-edge slab.
    const shareRow = screen.getByTestId('profile-preview-share-row');
    expect(shareRow).toContainElement(action);
    expect(shareRow).toContainElement(
      screen.getByTestId('profile-smart-link-control')
    );
    expect(action).not.toHaveClass('w-full');
  });

  it('keeps the header compact without reserving an empty meta row', () => {
    render(
      <ProfileBentoView
        previewData={detailedPreview}
        profileUrl='https://jov.ie/alex'
      />
    );
    const header = screen.getByTestId('profile-preview-entity-header');
    expect(
      header.querySelector('[data-testid="entity-header-meta-slot"]')
    ).toBeNull();
  });

  it('states the analytics window once above both stats', () => {
    analyticsState.data = { profile_views: 52, total_clicks: 63 };
    render(
      <ProfileBentoView
        previewData={detailedPreview}
        profileUrl='https://jov.ie/alex'
      />
    );
    const stats = screen.getByTestId('profile-rail-activity');
    expect(within(stats).getAllByText(/last 30 days/i)).toHaveLength(1);
    expect(within(stats).getByText('Profile Views')).toBeInTheDocument();
    expect(within(stats).getByText('52')).toBeInTheDocument();
    expect(within(stats).getByText('Link Clicks')).toBeInTheDocument();
    expect(within(stats).getByText('63')).toBeInTheDocument();
  });

  it('shows one quiet line when the window has no visits', () => {
    analyticsState.data = { profile_views: 0, total_clicks: 0 };
    render(
      <ProfileBentoView
        previewData={detailedPreview}
        profileUrl='https://jov.ie/alex'
      />
    );
    const stats = screen.getByTestId('profile-rail-activity');
    expect(within(stats).getByText('No visits yet.')).toBeInTheDocument();
    analyticsState.data = { profile_views: 52, total_clicks: 63 };
  });

  it('fills the rail with profile details as property rows', async () => {
    const { container } = render(
      <ProfileBentoView
        previewData={detailedPreview}
        profileUrl='https://jov.ie/alex'
      />
    );
    const details = screen.getByTestId('profile-rail-details');
    const row = (label: string) =>
      within(details).getByText(label).closest('[data-property-row]');
    expect(row('Location')).toHaveTextContent('Los Angeles, CA');
    expect(row('Hometown')).toHaveTextContent('New Brunswick, NJ');
    expect(row('Active Since')).toHaveTextContent('2019');
    expect(row('Genres')).toHaveTextContent('House, Techno');
    expect(row('Spotify')).toHaveTextContent('Alex Rivera Live');
    expect(within(details).queryByText('Apple Music')).toBeNull();
    await expectNoA11yViolations(container);
  });

  it('lists visible links with their handles and skips hidden ones', () => {
    render(
      <ProfileBentoView
        previewData={detailedPreview}
        profileUrl='https://jov.ie/alex'
      />
    );
    const links = screen.getByTestId('profile-rail-links');
    expect(links).toHaveTextContent('Instagram');
    expect(links).toHaveTextContent('@alexrivera');
    expect(links).not.toHaveTextContent('hidden-link');
  });

  it('ends cleanly when the profile has no details or links yet', () => {
    render(
      <ProfileBentoView
        previewData={{ ...previewData, bio: null }}
        profileUrl='https://jov.ie/alex'
      />
    );
    expect(screen.queryByTestId('profile-rail-details')).toBeNull();
    expect(screen.queryByTestId('profile-rail-links')).toBeNull();
    expect(screen.getByTestId('profile-rail-activity')).toBeInTheDocument();
  });
});
