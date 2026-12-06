import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import type { PublicRelease } from '../releases/types';
import { ReleasesView } from './ReleasesView';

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

    const list = screen.getByRole('list');
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    const links = within(list).getAllByRole('link');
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

  it('announces an empty catalog when no release has a slug', async () => {
    const { container } = render(
      <ReleasesView
        releases={[{ ...releases[0]!, slug: '' }]}
        artistId='artist-1'
        artistHandle='tim'
        artistName='Tim White'
      />
    );

    expect(screen.getByText('No releases yet.')).toBeVisible();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('groups a long catalog by valid UTC years and leaves undated releases last', async () => {
    const catalog = Array.from(
      { length: 15 },
      (_, index): PublicRelease => ({
        ...releases[index < 7 ? 0 : 1]!,
        id: String(index),
        slug: 'release-' + index,
        title: 'Release ' + index,
      })
    );
    const { container } = render(
      <ReleasesView
        releases={[
          {
            ...catalog[0]!,
            id: 'undated',
            slug: 'undated',
            title: 'Undated',
            releaseDate: 'invalid',
          },
          ...catalog,
        ]}
        artistId='artist-1'
        artistHandle='tim'
        artistName='Tim White'
      />
    );

    expect(
      screen
        .getAllByTestId('release-year-header')
        .map(header => header.textContent)
    ).toEqual(['2026', '2024']);
    expect(screen.getAllByRole('link').at(-1)).toHaveAccessibleName(
      'Undated Single'
    );
    expect(screen.getAllByText('Album • 2026')[0]).toHaveClass(
      'text-secondary-token'
    );
    await expectNoA11yViolations(container);
  });
});

describe('ReleasesView focus ring', () => {
  it('exposes a visible focus style as keyboard focus moves between releases', async () => {
    const user = userEvent.setup();
    render(
      <ReleasesView
        releases={releases}
        artistId='artist-1'
        artistHandle='tim'
        artistName='Tim White'
      />
    );

    const links = screen.getAllByRole('link');
    for (const link of links) {
      await user.tab();
      expect(link).toHaveFocus();
      expect(link).toHaveClass(
        'focus-visible:ring-2',
        'focus-visible:ring-focus'
      );
      expect(link.className).not.toContain('var(--focus-ring)');
    }
  });
});
