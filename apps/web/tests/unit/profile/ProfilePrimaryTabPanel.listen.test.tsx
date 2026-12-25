import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ProfilePrimaryTabPanel } from '@/components/features/profile/ProfilePrimaryTabPanel';
import type { AvailableDSP } from '@/lib/dsp';
import type { Artist } from '@/types/db';
import type { NotificationContentType } from '@/types/notifications';

const { releasesViewMock } = vi.hoisted(() => ({
  releasesViewMock: vi.fn(),
}));

vi.mock('@/features/profile/views/ProfileSongRows', () => ({
  ProfileSongRows: (props: { readonly artistId: string }) => {
    releasesViewMock(props);
    return (
      <div data-artist-id={props.artistId} data-testid='mock-releases-view'>
        Releases
      </div>
    );
  },
}));

vi.mock(
  '@/features/profile/artist-notifications-cta/ArtistNotificationsCTA',
  () => ({
    ArtistNotificationsCTA: ({
      triggerLabel,
      source,
    }: {
      readonly triggerLabel?: string;
      readonly source?: string;
    }) => (
      <button data-source={source} data-testid='mock-alert-cta' type='button'>
        {triggerLabel ?? 'Get alerts'}
      </button>
    ),
  })
);

vi.mock('@/features/profile/StaticListenInterface', () => ({
  StaticListenInterface: () => (
    <div data-testid='mock-static-listen-interface'>Listen providers</div>
  ),
}));

const artist = {
  id: 'artist-1',
  owner_user_id: 'user-1',
  name: 'Dua Lipa',
  handle: 'dualipa',
  spotify_id: 'artist-spotify-id',
  location: null,
  hometown: null,
  career_highlights: null,
  is_verified: true,
  active_since_year: null,
  published: true,
  is_featured: false,
  marketing_opt_out: false,
  created_at: '2026-04-24T00:00:00.000Z',
} satisfies Artist;

const contentPrefs: Record<NotificationContentType, boolean> = {
  newMusic: false,
  tourDates: false,
  merch: false,
  general: false,
};

const dsps: AvailableDSP[] = [
  {
    key: 'spotify',
    name: 'Spotify',
    url: 'https://open.spotify.com/artist/artist-spotify-id',
    config: {
      name: 'Spotify',
      color: '#1DB954',
      textColor: '#FFFFFF',
      logoSvg: '<svg />',
    },
  },
];

describe('ProfilePrimaryTabPanel listen mode', () => {
  it('renders releases as the Music tab surface without redundant DSP actions', () => {
    render(
      <ProfilePrimaryTabPanel
        mode='listen'
        artist={artist}
        dsps={dsps}
        isSubscribed={false}
        contentPrefs={contentPrefs}
        onTogglePref={vi.fn()}
        onUnsubscribe={vi.fn()}
        isUnsubscribing={false}
        releases={[
          {
            id: 'release-1',
            title: 'Training Season',
            slug: 'training-season',
            releaseType: 'single',
            releaseDate: '2026-04-24',
            artworkUrl: null,
            artistNames: ['Dua Lipa'],
          },
        ]}
      />
    );

    const releases = screen.getByTestId('profile-primary-tab-releases');
    expect(releases.className).not.toContain('-mx-(--page-pad)');
    expect(screen.getByRole('heading', { name: 'Music' })).toHaveClass(
      'sr-only'
    );
    expect(screen.getByTestId('mock-releases-view')).toBeVisible();
    expect(screen.getByTestId('mock-releases-view')).toHaveAttribute(
      'data-artist-id',
      'artist-1'
    );
    expect(
      screen.queryByTestId('mock-static-listen-interface')
    ).not.toBeInTheDocument();
    expect(releasesViewMock).toHaveBeenCalledWith(
      expect.objectContaining({ artistId: 'artist-1' })
    );
  });

  it('renders a cardless no-releases empty state without implying no music exists', () => {
    render(
      <ProfilePrimaryTabPanel
        mode='listen'
        artist={artist}
        dsps={[]}
        isSubscribed={false}
        contentPrefs={contentPrefs}
        onTogglePref={vi.fn()}
        onUnsubscribe={vi.fn()}
        isUnsubscribing={false}
        releases={[]}
      />
    );

    const listenPanel = screen.getByTestId('profile-primary-tab-listen');
    expect(listenPanel.className).toContain('-mx-(--page-pad)');
    expect(listenPanel.className).not.toContain('-mx-4');
    expect(screen.getByTestId('profile-primary-tab-music-empty')).toBeVisible();
    const heading = screen.getByText('No releases listed yet');
    expect(heading).toHaveClass('text-primary-token');
    expect(screen.getByTestId('profile-primary-tab-music-empty').tagName).toBe(
      'OUTPUT'
    );
    expect(screen.queryByText('No Music')).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Turn On Music Alerts' })
    ).toHaveAttribute('data-source', 'music_empty_state');
    expect(screen.queryByText('Latest release')).not.toBeInTheDocument();
    expect(screen.queryByText('Releases')).not.toBeInTheDocument();
    expect(screen.queryByTestId('mock-releases-view')).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('mock-static-listen-interface')
    ).not.toBeInTheDocument();
  });

  it('falls back to artist streaming when the catalog is empty but destinations exist', () => {
    render(
      <ProfilePrimaryTabPanel
        mode='listen'
        artist={artist}
        dsps={dsps}
        isSubscribed={false}
        contentPrefs={contentPrefs}
        onTogglePref={vi.fn()}
        onUnsubscribe={vi.fn()}
        isUnsubscribing={false}
        releases={[
          {
            id: 'release-without-slug',
            title: 'Unlisted Cut',
            slug: '',
            releaseType: 'single',
            releaseDate: '2026-04-24',
            artworkUrl: null,
            artistNames: ['Dua Lipa'],
          },
        ]}
      />
    );

    expect(
      screen.getByTestId('profile-primary-tab-artist-streaming')
    ).toBeVisible();
    expect(screen.getByTestId('mock-static-listen-interface')).toBeVisible();
    expect(
      screen.queryByTestId('profile-primary-tab-music-empty')
    ).not.toBeInTheDocument();
    expect(screen.queryByText('No Music')).not.toBeInTheDocument();
    expect(screen.queryByTestId('mock-releases-view')).not.toBeInTheDocument();
  });

  it('treats a catalog load failure as a recoverable error, not an empty catalog', () => {
    render(
      <ProfilePrimaryTabPanel
        mode='listen'
        artist={artist}
        dsps={dsps}
        isSubscribed={false}
        contentPrefs={contentPrefs}
        onTogglePref={vi.fn()}
        onUnsubscribe={vi.fn()}
        isUnsubscribing={false}
        releases={[]}
        catalogLoadFailed
      />
    );

    expect(screen.getByTestId('profile-primary-tab-music-error')).toBeVisible();
    expect(screen.getByText("Couldn't load releases")).toBeVisible();
    expect(
      screen.getByRole('button', { name: 'Try Again' })
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId('profile-primary-tab-music-empty')
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('profile-primary-tab-artist-streaming')
    ).not.toBeInTheDocument();
  });

  it('keeps the preview music CTA at 28px inside a 44px target', () => {
    render(
      <ProfilePrimaryTabPanel
        mode='listen'
        artist={artist}
        dsps={[]}
        isSubscribed={false}
        contentPrefs={contentPrefs}
        onTogglePref={vi.fn()}
        onUnsubscribe={vi.fn()}
        isUnsubscribing={false}
        releases={[]}
        renderMode='preview'
      />
    );

    const alertsCta = screen.getByRole('button', {
      name: 'Turn On Music Alerts',
    });
    expect(alertsCta).toHaveClass('h-auto', 'min-h-7');
    expect(alertsCta).toHaveClass(
      'before:h-full',
      'before:min-h-11',
      'before:min-w-11'
    );
  });
});
