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
  it('never moves Latest to an older row after the featured release is removed', () => {
    render(
      <ReleasesView
        releases={releases}
        featuredSlug='newest-song'
        artistId='artist-1'
        artistHandle='tim'
        artistName='Tim White'
      />
    );
    expect(screen.queryByText('Newest Song')).toBeNull();
    expect(screen.getByText('Older Song')).toBeVisible();
    expect(screen.queryByText('Latest')).toBeNull();
    fireEvent.click(screen.getByRole('link'));
    expect(trackMock).toHaveBeenCalledWith(
      'release_click',
      expect.objectContaining({ is_latest: false })
    );
  });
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
    expect(within(links[0]!).getByText('Latest')).toBeVisible();
    expect(within(links[0]!).getByText('2026')).toBeVisible();
    expect(within(links[1]!).getByText('2024')).toBeVisible();
    for (const link of links) {
      expect(link.querySelector('img')).toBeNull();
      expect(within(link).queryByRole('button')).not.toBeInTheDocument();
    }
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
    expect(
      screen.getByText('Single with Cosmic Gate and LYNX')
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
  it('raises release metadata to the on-media/65 AA level', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const webRoot = process.cwd().endsWith('/apps/web')
      ? process.cwd()
      : resolve(process.cwd(), 'apps/web');
    const source = readFileSync(
      resolve(webRoot, 'styles/design-system.css'),
      'utf8'
    );
    expect(source).toMatch(
      /\.profile-song-row-type,\s*\.profile-song-row-year\s*\{[^}]+var\(--color-on-media\) 65%/
    );
    expect(source).not.toContain('text-white/42');
    expect(source).not.toContain('text-on-media/42');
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
        'focus-visible:ring-2',
        'focus-visible:ring-focus'
      );
      expect(link.className).not.toContain('var(--focus-ring)');
    }
  });
});
