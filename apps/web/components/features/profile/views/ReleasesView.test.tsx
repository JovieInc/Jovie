import { readFileSync } from 'node:fs';
import { join } from 'node:path';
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

  it('keeps year labels readable in a long catalog', () => {
    renderView(
      releases.flatMap(release =>
        Array.from({ length: 8 }, (_, index) => ({
          ...release,
          id: release.id + index,
          slug: release.slug + index,
        }))
      )
    );
    const years = screen.getAllByText(/^202[56]$/);
    expect(years.map(year => year.textContent)).toEqual([
      ...Array(8).fill('2026'),
      ...Array(8).fill('2025'),
    ]);
    for (const year of years) expect(year).toHaveClass('profile-song-row-year');
    const css = readFileSync(
      join(import.meta.dirname, '../../../../styles/design-system.css'),
      'utf8'
    );
    expect(css).toMatch(
      /\.profile-song-row-year\s*\{[^}]+var\(--color-on-media\) 65%/
    );
  });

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

  it('shows the full release title on hover when a long title is cut off', () => {
    renderView();

    expect(screen.getByText('Never Say A Word')).toHaveAttribute(
      'title',
      'Never Say A Word'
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

  it('shares the text-only song rows without requesting cover art', () => {
    const { container } = renderView();
    expect(container.querySelectorAll('.profile-song-row')).toHaveLength(2);
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText('Single with Cosmic Gate')).toBeVisible();
  });

  it('keeps every release in the document while off-screen rows skip rendering', () => {
    const catalog = Array.from({ length: 132 }, (_, index) => ({
      ...releases[0]!,
      id: `release-${index}`,
      slug: `release-${index}`,
      title: `Release ${index}`,
    }));
    renderView(catalog);

    const rows = screen.getAllByRole('link');
    expect(rows).toHaveLength(132);
    for (const row of rows) {
      expect(row).toHaveClass('profile-release-row');
    }
    const css = readFileSync(
      join(import.meta.dirname, '../../../../styles/design-system.css'),
      'utf8'
    );
    const rule = /^\.profile-release-row \{([^}]*)\}/m.exec(css)?.[1];
    expect(rule).toContain('content-visibility: auto');
    // The fallback size excludes the vertical padding on the link.
    expect(rule?.replace(/\s+/g, ' ')).toContain(
      'contain-intrinsic-block-size: auto calc(var(--profile-song-row-min-height) - 2 * var(--space-2))'
    );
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
  it('lists rows on Home without a Latest badge and reports the home tab (JOV-17936)', async () => {
    const user = userEvent.setup();
    render(
      <ReleasesView
        releases={releases}
        artistId='artist-1'
        artistHandle='timwhite'
        artistName='Tim White'
        routeTab='home'
        showLatestBadge={false}
        dataTestId='home-rows'
      />
    );

    expect(screen.getByTestId('home-rows')).toBeInTheDocument();
    expect(screen.queryByText('Latest')).toBeNull();
    await user.click(screen.getByRole('link', { name: /Never Say A Word/ }));
    expect(track).toHaveBeenCalledWith(
      'release_click',
      expect.objectContaining({ current_route_tab: 'home', is_latest: false })
    );
  });
});
