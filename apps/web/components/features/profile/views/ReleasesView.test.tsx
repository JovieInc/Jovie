import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import type { PublicRelease } from '../releases/types';
import { ReleasesView } from './ReleasesView';

const track = vi.hoisted(() => vi.fn());
vi.mock('@/lib/analytics', () => ({ track }));

const releases: PublicRelease[] = [
  {
    id: 'release-1',
    title: 'Never Say A Word',
    slug: 'never-say-a-word',
    releaseType: 'single',
    releaseDate: '2026-03-10T00:00:00.000Z',
    revealDate: null,
    artworkUrl: '/images/avatars/tim-white.jpg',
    artistNames: ['Tim White', 'Cosmic Gate'],
  },
  {
    id: 'release-2',
    title: 'The Deep End',
    slug: 'the-deep-end',
    releaseType: 'music_video',
    releaseDate: '2025-03-10T00:00:00.000Z',
    revealDate: null,
    artworkUrl: null,
    artistNames: ['Tim White'],
  },
];

describe('ReleasesView certificate', () => {
  beforeEach(() => track.mockClear());

  function renderView(overrides: PublicRelease[] = releases) {
    return render(
      <ReleasesView
        releases={overrides}
        artistId='artist-1'
        artistHandle='timwhite'
        artistName='Tim White'
      />
    );
  }

  it('tracks a release click with the row context', async () => {
    const user = userEvent.setup();
    renderView();

    await user.click(screen.getByRole('link', { name: /Never Say A Word/ }));

    expect(track).toHaveBeenCalledWith(
      'release_click',
      expect.objectContaining({
        release_slug: 'never-say-a-word',
        current_route_tab: 'music',
        is_latest: true,
      })
    );
  });

  it('links every row to its smart link and marks the latest', () => {
    renderView();

    expect(
      screen.getByRole('link', { name: /Never Say A Word/ })
    ).toHaveAttribute('href', '/timwhite/never-say-a-word');
    expect(screen.getByText('Latest')).toBeInTheDocument();
    expect(screen.getByText('Video')).toBeInTheDocument();
  });

  it('has no axe violations with a populated list', async () => {
    const { container } = renderView();
    await expectNoA11yViolations(container);
  });

  it('has no axe violations with no releases', async () => {
    const { container } = render(
      <ReleasesView
        releases={[]}
        artistId='artist-1'
        artistHandle='timwhite'
        artistName='Tim White'
      />
    );
    await expectNoA11yViolations(container);
  });
});
