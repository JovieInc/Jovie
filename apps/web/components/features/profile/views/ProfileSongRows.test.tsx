import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import type { PublicRelease } from '../releases/types';
import { ProfileSongRows } from './ProfileSongRows';

const track = vi.hoisted(() => vi.fn());
vi.mock('@/lib/analytics', () => ({ track }));

const releases: PublicRelease[] = [
  {
    id: 'release-1',
    title: 'Night Ferry',
    slug: 'night-ferry',
    releaseType: 'single',
    releaseDate: '2026-12-12T00:00:00.000Z',
    revealDate: null,
    artworkUrl: null,
    artistNames: ['Ivo Lindqvist'],
  },
  {
    id: 'release-2',
    title: 'Glass Coast (Harbour Lights Remix)',
    slug: 'glass-coast',
    releaseType: 'ep',
    releaseDate: '2025-06-01T00:00:00.000Z',
    revealDate: null,
    artworkUrl: null,
    artistNames: ['Ivo Lindqvist'],
  },
];

describe('ProfileSongRows', () => {
  beforeEach(() => track.mockClear());

  it('omits the owner and artists credited in the title', () => {
    render(
      <ProfileSongRows
        artistName='Ivo Lindqvist'
        artistId='demo'
        artistHandle='artist'
        releases={releases.map(r => ({
          ...r,
          artistNames: ['IVO LINDQVIST', 'Harbour Lights'],
        }))}
      />
    );
    expect(screen.getByText('Single with Harbour Lights')).toBeVisible();
    expect(screen.getByText('EP')).toBeVisible();
  });

  it('keeps a short credit inside a longer word and recognises an EP stored as a single', () => {
    render(
      <ProfileSongRows
        artistName='Ivo Lindqvist'
        artistId='demo'
        artistHandle='artist'
        releases={[
          {
            ...releases[0]!,
            title: 'Slow Weather EP',
            artistNames: ['Ivo Lindqvist', 'Low'],
          },
        ]}
      />
    );
    expect(screen.getByText('EP with Low')).toBeVisible();
  });

  it('renders word rows with type and year, newest first', async () => {
    const { container } = render(
      <ProfileSongRows
        releases={releases}
        artistName='Ivo Lindqvist'
        artistId='demo-profile'
        artistHandle='artist'
      />
    );

    const rows = screen.getAllByRole('link');
    expect(rows[0]).toHaveTextContent('Night Ferry');
    expect(rows[0]).toHaveTextContent('Single');
    expect(rows[0]).toHaveTextContent('2026');
    expect(rows[1]).toHaveTextContent('Glass Coast (Harbour Lights Remix)');
    await expectNoA11yViolations(container);
  });

  it('renders nothing when no release has a slug', async () => {
    const { container } = render(
      <ProfileSongRows
        releases={[{ ...releases[0], slug: '' }]}
        artistName='Ivo Lindqvist'
        artistId='demo-profile'
        artistHandle='artist'
      />
    );

    expect(screen.queryByTestId('profile-song-rows')).toBeNull();
    await expectNoA11yViolations(container);
  });

  it('tracks a song-row click', async () => {
    const user = userEvent.setup();
    render(
      <ProfileSongRows
        releases={releases}
        artistName='Ivo Lindqvist'
        artistId='demo-profile'
        artistHandle='artist'
        routeTab='home'
      />
    );

    await user.click(screen.getByRole('link', { name: /Night Ferry/ }));
    expect(track).toHaveBeenCalledWith(
      'release_click',
      expect.objectContaining({
        release_slug: 'night-ferry',
        current_route_tab: 'home',
      })
    );
  });
});
