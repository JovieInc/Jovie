import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ReleasesView } from '@/components/features/profile/views/ReleasesView';
import type { PublicRelease } from '@/features/profile/releases/types';

const { trackMock } = vi.hoisted(() => ({
  trackMock: vi.fn(),
}));

vi.mock('@/lib/analytics', () => ({
  track: (...args: unknown[]) => trackMock(...args),
}));

vi.mock('@/components/atoms/ImageWithFallback', () => ({
  ImageWithFallback: ({
    alt,
    src,
    className,
    priority,
    preload,
    loading,
    fetchPriority,
  }: {
    readonly alt: string;
    readonly src?: string | null;
    readonly className?: string;
    readonly priority?: boolean;
    readonly preload?: boolean;
    readonly loading?: 'eager' | 'lazy';
    readonly fetchPriority?: 'high' | 'low' | 'auto';
  }) => (
    <img
      alt={alt}
      src={src ?? undefined}
      className={className}
      data-preloaded={priority || preload ? 'true' : 'false'}
      loading={loading}
      fetchPriority={fetchPriority}
    />
  ),
}));

const releases: PublicRelease[] = [
  {
    id: 'older-release',
    title: 'Older Song',
    slug: 'older-song',
    releaseType: 'single',
    releaseDate: '2024-01-01T00:00:00.000Z',
    artworkUrl: 'https://example.com/older-song.jpg',
    artistNames: ['Tim White'],
  },
  {
    id: 'newest-release',
    title: 'Newest Song',
    slug: 'newest-song',
    releaseType: 'album',
    releaseDate: '2026-01-01T00:00:00.000Z',
    artworkUrl: 'https://example.com/newest-song.jpg',
    artistNames: ['Tim White'],
  },
];

describe('ReleasesView', () => {
  it('renders a chronological Music list with the latest item first', () => {
    render(
      <ReleasesView
        releases={releases}
        artistId='artist-1'
        artistHandle='tim'
        artistName='Tim White'
      />
    );

    const links = screen.getAllByRole('link');
    expect(links[0]).toHaveAttribute('href', '/tim/newest-song');
    expect(links[1]).toHaveAttribute('href', '/tim/older-song');
    expect(screen.getByText('Latest')).toBeVisible();
    expect(screen.queryByText('Latest Release')).not.toBeInTheDocument();
    expect(screen.queryByText('More Releases')).not.toBeInTheDocument();
    // Artwork is decorative (empty alt) so the link name is the visible text.
    const newestArtwork = links[0]!.querySelector('img');
    const olderArtwork = links[1]!.querySelector('img');
    expect(newestArtwork).toHaveAttribute('alt', '');
    expect(newestArtwork).toHaveClass('object-contain');
    expect(newestArtwork).not.toHaveClass('object-cover');
    expect(within(links[0]!).queryByRole('button')).not.toBeInTheDocument();
    for (const artwork of [newestArtwork, olderArtwork]) {
      expect(artwork).toHaveAttribute('data-preloaded', 'false');
      expect(artwork).toHaveAttribute('loading', 'lazy');
      expect(artwork).toHaveAttribute('fetchpriority', 'low');
    }
    // Cover thumbs stay in the list for releaseCover ViewTransition (JOV-14244).
    expect(newestArtwork).toBeVisible();
    expect(olderArtwork).toBeVisible();
  });

  it('formats collaborator credits through the canonical conjunction formatter', () => {
    render(
      <ReleasesView
        releases={[
          {
            id: 'collab-release',
            title: 'Collab Song',
            slug: 'collab-song',
            releaseType: 'single',
            releaseDate: '2026-02-01T00:00:00.000Z',
            artworkUrl: 'https://example.com/collab-song.jpg',
            artistNames: ['Tim White', 'Cosmic Gate', 'LYNX'],
          },
        ]}
        artistId='artist-1'
        artistHandle='tim'
        artistName='Tim White'
      />
    );

    // ds-cert:credit-format: the profile release meta never joins collaborator
    // names locally — the owner name is dropped and the rest render as
    // "A, B and C".
    // The meta line joins credits, release type and year with a bullet.
    expect(
      screen.getByText(/Cosmic Gate and LYNX • Single/)
    ).toBeInTheDocument();
  });

  it('tracks release clicks with profile context', () => {
    render(
      <ReleasesView
        releases={releases}
        artistId='artist-1'
        artistHandle='tim'
        artistName='Tim White'
      />
    );

    const link = screen.getByRole('link', { name: /Newest Song/ });
    link.addEventListener('click', event => event.preventDefault());
    fireEvent.click(link);

    expect(trackMock).toHaveBeenCalledWith(
      'release_click',
      expect.objectContaining({
        artist_id: 'artist-1',
        profile_id: 'artist-1',
        profile_slug: 'tim',
        release_id: 'newest-release',
        current_route_tab: 'music',
        is_latest: true,
      })
    );
  });
});

describe('ReleasesView text contrast contract (JOV-8873)', () => {
  it('raises release metadata to white/64', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const webRoot = process.cwd().endsWith('/apps/web')
      ? process.cwd()
      : resolve(process.cwd(), 'apps/web');
    const source = readFileSync(
      resolve(webRoot, 'components/features/profile/views/ReleasesView.tsx'),
      'utf8'
    );
    expect(source).toContain('tracking-tight text-white/64');
    expect(source).not.toContain('text-white/42');
  });
});

describe('ReleasesView focus ring', () => {
  it('draws each release row focus ring from the canonical focus token', () => {
    render(
      <ReleasesView
        releases={releases}
        artistId='artist-1'
        artistHandle='tim'
        artistName='Tim White'
      />
    );

    const links = screen.getAllByRole('link');
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) {
      expect(link).toHaveClass(
        'press',
        'focus-visible:ring-2',
        'focus-visible:ring-focus'
      );
      expect(link.className).not.toContain('var(--focus-ring)');
    }
  });
});

describe('ReleasesView sticky year headers', () => {
  const buildLargeCatalog = (): PublicRelease[] => [
    ...Array.from({ length: 3 }, (_, idx) => ({
      id: `r-2026-${idx}`,
      title: `Track 2026 #${idx + 1}`,
      slug: `track-2026-${idx + 1}`,
      releaseType: 'single',
      releaseDate: `2026-0${3 - idx}-01T00:00:00.000Z`,
      artworkUrl: 'https://example.com/art.jpg',
      artistNames: ['Tim White'],
    })),
    ...Array.from({ length: 6 }, (_, idx) => ({
      id: `r-2025-${idx}`,
      title: `Track 2025 #${idx + 1}`,
      slug: `track-2025-${idx + 1}`,
      releaseType: 'ep',
      releaseDate: `2025-0${6 - idx}-01T00:00:00.000Z`,
      artworkUrl: 'https://example.com/art.jpg',
      artistNames: ['Tim White', 'Guest'],
    })),
    {
      id: 'r-undated',
      title: 'Undated Bootleg',
      slug: 'undated-bootleg',
      releaseType: 'single',
      releaseDate: null,
      artworkUrl: null,
      artistNames: ['Tim White'],
    },
  ];

  it('groups multi-year catalogs of 8+ releases into sticky year sections with WCAG AA tabular headings', () => {
    render(
      <ReleasesView
        releases={buildLargeCatalog()}
        artistId='artist-1'
        artistHandle='tim'
        artistName='Tim White'
      />
    );

    const groups = screen.getAllByTestId('release-year-group');
    expect(groups).toHaveLength(2);
    expect(groups[0]).toHaveAttribute('aria-label', '2026');
    expect(groups[1]).toHaveAttribute('aria-label', '2025');

    const headers = screen.getAllByTestId('release-year-header');
    expect(headers.map(h => h.textContent)).toEqual(['2026', '2025']);
    for (const header of headers) {
      expect(header.tagName).toBe('H3');
      expect(header).toHaveClass(
        'profile-release-year-header',
        'sticky',
        '-top-px',
        'z-20',
        'text-white/64',
        'tabular-nums'
      );
    }

    // Grouped rows drop the redundant year from their meta line.
    expect(within(groups[0]!).getAllByText('Single')).toHaveLength(3);
    expect(within(groups[0]!).queryByText(/• 2026/)).not.toBeInTheDocument();
    expect(within(groups[1]!).getAllByText('Guest • EP')).toHaveLength(6);
    expect(within(groups[1]!).queryByText(/• 2025/)).not.toBeInTheDocument();

    // Undated release still renders at the end without an empty year heading.
    expect(screen.getByText('Undated Bootleg')).toBeVisible();
  });

  it('omits year headers when all 8+ releases share a single year', () => {
    const singleYear = Array.from({ length: 9 }, (_, idx) => ({
      id: `r-single-${idx}`,
      title: `Single Year #${idx + 1}`,
      slug: `single-year-${idx + 1}`,
      releaseType: 'single',
      releaseDate: `2025-0${idx + 1}-01T00:00:00.000Z`,
      artworkUrl: null,
      artistNames: ['Tim White'],
    }));

    render(
      <ReleasesView
        releases={singleYear}
        artistId='artist-1'
        artistHandle='tim'
        artistName='Tim White'
      />
    );

    expect(screen.queryByTestId('release-year-header')).not.toBeInTheDocument();
    expect(screen.getAllByText('Single • 2025')).toHaveLength(9);
  });
});
