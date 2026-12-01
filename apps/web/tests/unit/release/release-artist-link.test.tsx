import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UnreleasedReleaseHero } from '@/features/release/UnreleasedReleaseHero';
import { ReleaseLandingPage } from '../../../app/r/[slug]/ReleaseLandingPage';

type LinkProps = {
  readonly href: string;
  readonly children: React.ReactNode;
  readonly [key: string]: unknown;
};

vi.mock('next/link', () => ({
  __esModule: true,
  default: ({ href, children, ...rest }: LinkProps) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock('next/image', () => ({
  __esModule: true,
  default: (props: { alt?: string; src: string }) => (
    <img alt={props.alt ?? ''} {...props} />
  ),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

vi.mock('@/features/profile/artist-notifications-cta', () => ({
  ArtistNotificationsCTA: () => null,
  ProfileInlineNotificationsCTA: () => null,
}));

// Mock heavy sub-trees to prevent module resolution hangs
vi.mock('@/features/release/ReleaseCountdown', () => ({
  ReleaseCountdown: () => null,
}));

vi.mock('@/features/release/ReleaseNotificationsProvider', () => ({
  ReleaseNotificationsProvider: ({ children }: { children: React.ReactNode }) =>
    children,
}));

vi.mock('@/components/atoms/Icon', () => ({
  Icon: ({ name }: { name: string }) => <span data-testid={`icon-${name}`} />,
}));

vi.mock('@/components/atoms/DspLogo', async importOriginal => {
  const actual =
    await importOriginal<typeof import('@/components/atoms/DspLogo')>();
  return {
    ...actual,
    DspLogo: () => <span data-testid='dsp-logo' />,
  };
});

// Mock SmartLinkAudioPreview to avoid duplicate text in DOM
vi.mock('@/features/release/SmartLinkAudioPreview', () => ({
  SmartLinkAudioPreview: () => <div data-testid='audio-preview' />,
}));

// Mock AlbumArtworkContextMenu to avoid QueryClient dependency
vi.mock('@/features/release/AlbumArtworkContextMenu', () => ({
  AlbumArtworkContextMenu: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
  buildArtworkSizes: () => [],
}));

function renderWithQueryClient(ui: ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  return render(
    <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>
  );
}

describe('release artist links', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('renders artist name as link on release landing page when handle exists', () => {
    renderWithQueryClient(
      <ReleaseLandingPage
        release={{
          title: 'Test Release',
          artworkUrl: null,
          releaseDate: '2026-01-10',
        }}
        artist={{
          name: 'Test Artist',
          handle: 'test-artist',
          avatarUrl: null,
        }}
        providers={[
          {
            key: 'spotify',
            label: 'Spotify',
            accent: '#1DB954',
            url: 'https://open.spotify.com',
          },
        ]}
      />
    );

    const artistLink = screen.getByRole('link', { name: 'Test Artist' });
    expect(artistLink).toHaveAttribute('href', '/test-artist');
  });

  it('renders artist name as text on release landing page when handle is missing', () => {
    renderWithQueryClient(
      <ReleaseLandingPage
        release={{
          title: 'Test Release',
          artworkUrl: null,
          releaseDate: '2026-01-10',
        }}
        artist={{
          name: 'Test Artist',
          handle: null,
          avatarUrl: null,
        }}
        providers={[]}
      />
    );

    expect(
      screen.queryByRole('link', { name: 'Test Artist' })
    ).not.toBeInTheDocument();
    expect(screen.getByText('Test Artist')).toBeInTheDocument();
  });

  it('links artist name in unreleased hero to artist profile', () => {
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    render(
      <UnreleasedReleaseHero
        release={{
          slug: 'future-release',
          title: 'Future Release',
          artworkUrl: null,
          releaseDate: new Date(Date.now() + 1000 * 60 * 60 * 24),
        }}
        artist={{
          id: 'artist-1',
          name: 'Test Artist',
          handle: 'test-artist',
          avatarUrl: null,
        }}
      />,
      { wrapper }
    );

    const artistLink = screen.getByRole('link', { name: 'Test Artist' });
    expect(artistLink).toHaveAttribute('href', '/test-artist');

    // The report link must identify the exact page, not a bare slug.
    expect(screen.getByRole('link', { name: /Report/ })).toHaveAttribute(
      'href',
      `/report?type=smart_link&target=${encodeURIComponent('/test-artist/future-release')}`
    );

    const title = screen.getByRole('heading', { name: 'Future Release' });
    expect(title).toHaveClass('text-2xl', 'tracking-tight');
    expect(title).not.toHaveClass('text-3xl', 'text-4xl');
    expect(title.className).not.toContain('text-shadow');
    expect(artistLink.className).not.toContain('text-shadow');
    expect(
      title.compareDocumentPosition(artistLink) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it('renders a dismissible claim banner for unclaimed creators', () => {
    renderWithQueryClient(
      <ReleaseLandingPage
        release={{
          title: 'Test Release',
          artworkUrl: null,
          releaseDate: '2026-01-10',
        }}
        artist={{
          name: 'Test Artist',
          handle: 'test-artist',
          avatarUrl: null,
        }}
        providers={[]}
        claimBanner={{
          profileId: 'profile-1',
          username: 'test-artist',
        }}
      />
    );

    expect(screen.getByText('Is this your music?')).toBeInTheDocument();

    expect(
      screen.getByText(
        'Your profile is ready. Claim it to turn on release emails.'
      )
    ).toBeInTheDocument();
    const claimLink = screen.getByRole('link', { name: /claim profile/i });
    expect(claimLink).toHaveAttribute('href', '/test-artist/claim?next=auth');

    fireEvent.click(
      screen.getByRole('button', { name: /dismiss claim profile banner/i })
    );

    expect(screen.queryByText('Is this your music?')).not.toBeInTheDocument();
  });

  it('keeps claim banner dismissed after localStorage flag is set', () => {
    window.localStorage.setItem(
      'smartlink:claim-banner:dismissed:profile-2',
      '1'
    );

    renderWithQueryClient(
      <ReleaseLandingPage
        release={{
          title: 'Test Release',
          artworkUrl: null,
          releaseDate: '2026-01-10',
        }}
        artist={{
          name: 'Test Artist',
          handle: 'test-artist',
          avatarUrl: null,
        }}
        providers={[]}
        claimBanner={{
          profileId: 'profile-2',
          username: 'test-artist',
        }}
      />
    );

    expect(screen.queryByText('Is this your music?')).not.toBeInTheDocument();
  });

  it('opens credits dialog and renders grouped collaborators', () => {
    renderWithQueryClient(
      <ReleaseLandingPage
        release={{
          title: 'Test Release',
          artworkUrl: null,
          releaseDate: '2026-01-10',
        }}
        artist={{
          name: 'Test Artist',
          handle: 'test-artist',
          avatarUrl: null,
        }}
        providers={[]}
        credits={[
          {
            role: 'producer',
            label: 'Producer',
            entries: [
              {
                artistId: 'producer-1',
                name: 'Producer One',
                handle: 'producer-one',
                role: 'producer',
                position: 1,
              },
              {
                artistId: 'producer-2',
                name: 'Producer Two',
                handle: null,
                role: 'producer',
                position: 2,
              },
            ],
          },
        ]}
      />
    );

    // Open the menu drawer, then click Credits
    fireEvent.click(screen.getByRole('button', { name: 'Menu' }));
    fireEvent.click(screen.getByRole('button', { name: /credits/i }));

    expect(screen.getByRole('heading', { name: 'Credits' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Producer One' })).toHaveAttribute(
      'href',
      '/producer-one'
    );
    expect(screen.getByText('Producer Two')).toBeInTheDocument();
  });
});
