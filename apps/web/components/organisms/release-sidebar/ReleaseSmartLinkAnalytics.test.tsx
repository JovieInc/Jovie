// Drift T2.1: IconButton alias retirement — callsite migration coverage.
import { render, screen, within } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { BASE_URL } from '@/constants/domains';
import { ReleaseSmartLinkAnalytics } from './ReleaseSmartLinkAnalytics';
import type { Release } from './types';

const mockRelease: Release = {
  profileId: 'profile-ivo',
  isPublicLink: true,
  id: 'release-night-ferry',
  title: 'Night Ferry',
  artistNames: ['Ivo Lindqvist'],
  status: 'released',
  slug: 'night-ferry',
  smartLinkPath: '/artist/night-ferry',
  providers: [],
  releaseType: 'ep',
  isExplicit: false,
  totalTracks: 4,
  totalDiscs: 1,
};

/** Any formatTimeAgo output — relative labels must never reach server HTML. */
const RELATIVE_TEXT = /(?:just now)|(?:\d+\s?(?:m|h|d|w|mo|y)\s?ago)/u;

describe('ReleaseSmartLinkAnalytics', () => {
  it('offers a next step instead of a private address', () => {
    const visitorBlocker = {
      message: 'Profile private. Check your claim.',
      href: '/claim?state=status',
    };
    render(
      <ReleaseSmartLinkAnalytics
        release={{ ...mockRelease, visitorBlocker, isPublicLink: false }}
        analyticsOverride={{
          totalClicks: 0,
          last7DaysClicks: 0,
          lastClickAt: null,
          providerClicks: [],
        }}
      />
    );
    expect(screen.getByText(visitorBlocker.message)).toHaveAttribute(
      'href',
      visitorBlocker.href
    );
    expect(
      screen.queryByRole('button', {
        name: /copy (smart|track|tip|share) link/i,
      })
    ).toBeNull();
  });

  it('shows the public host in example text and its tooltip', () => {
    render(<ReleaseSmartLinkAnalytics release={mockRelease} isExample />);
    expect(screen.getByText('jov.ie/artist/night-ferry')).toHaveAttribute(
      'title',
      'https://jov.ie/artist/night-ferry'
    );
  });

  it('withholds weekly clicks above the all-time total', () => {
    render(
      <ReleaseSmartLinkAnalytics
        release={mockRelease}
        artistName='Elko Vale'
        analyticsOverride={{
          totalClicks: 1,
          last7DaysClicks: 2,
          lastClickAt: null,
          providerClicks: [],
        }}
      />
    );
    expect(screen.getByText('Analytics unavailable')).toBeInTheDocument();
    expect(
      screen.queryByTestId('drawer-analytics-metric-value-week-clicks')
    ).toBeNull();
  });
  it('renders the production profile host in the smart link, never a loopback URL', () => {
    const profileHost = new URL(BASE_URL).host;

    render(
      <ReleaseSmartLinkAnalytics
        release={mockRelease}
        artistName='Ivo Lindqvist'
        analyticsOverride={{
          totalClicks: 12,
          last7DaysClicks: 3,
          lastClickAt: '2026-08-20T15:04:00.000Z',
          providerClicks: [{ provider: 'spotify', clicks: 8 }],
        }}
      />
    );

    const control = screen.getByTestId('release-smart-link-control');
    const link = control.querySelector('span[title]');
    expect(link).toHaveClass('font-sans');
    expect(link).not.toHaveClass('font-mono');
    expect(link?.parentElement).toHaveClass('border-0', 'px-0');
    expect(control).toHaveTextContent(profileHost);
    expect(control).toHaveTextContent('artist/night-ferry');
    expect(control.textContent ?? '').not.toMatch(/localhost|127\.0\.0\.1/u);
  });

  it('leaves out a zero instead of showing it as a big number', () => {
    render(
      <ReleaseSmartLinkAnalytics
        release={mockRelease}
        artistName='Heavy Catalog Artist'
        analyticsOverride={{
          totalClicks: 40,
          last7DaysClicks: 0,
          lastClickAt: '2026-08-20T15:04:00.000Z',
          providerClicks: [{ provider: 'spotify', clicks: 40 }],
        }}
      />
    );

    const card = screen.getByTestId('release-smart-link-analytics');
    expect(card).not.toHaveTextContent('Clicks This Week');
    expect(
      screen.queryByTestId('drawer-analytics-metric-value-week-clicks')
    ).not.toBeInTheDocument();
    expect(card).toHaveTextContent('Top Source');
    expect(card).toHaveTextContent('40 clicks all time');
  });

  it('names the copy control as the smart link, matching every other release surface', () => {
    render(
      <ReleaseSmartLinkAnalytics
        release={mockRelease}
        artistName='Ivo Lindqvist'
      />
    );

    const control = screen.getByTestId('release-smart-link-control');
    expect(
      within(control).getByRole('button', { name: 'Copy smart link' })
    ).toHaveAttribute('title', 'Copy smart link');
  });

  it('server-renders a wall-clock-independent last-click value so hydration cannot mismatch', () => {
    const html = renderToString(
      <ReleaseSmartLinkAnalytics
        release={mockRelease}
        artistName='Ivo Lindqvist'
        analyticsOverride={{
          totalClicks: 12,
          last7DaysClicks: 3,
          lastClickAt: '2026-08-20T15:04:00.000Z',
          providerClicks: [{ provider: 'spotify', clicks: 8 }],
        }}
      />
    );

    expect(html).toContain('Aug 20, 2026');
    expect(html).not.toMatch(RELATIVE_TEXT);
  });

  it('upgrades the last-click hint to relative time once hydrated', () => {
    render(
      <ReleaseSmartLinkAnalytics
        release={mockRelease}
        artistName='Ivo Lindqvist'
        analyticsOverride={{
          totalClicks: 12,
          last7DaysClicks: 3,
          lastClickAt: '2026-08-20T15:04:00.000Z',
          providerClicks: [{ provider: 'spotify', clicks: 8 }],
        }}
      />
    );

    expect(
      screen.getByTestId('release-smart-link-analytics')
    ).toHaveTextContent(RELATIVE_TEXT);
  });

  it('gives the share menu trigger an accessible name, not only a tooltip', () => {
    render(
      <ReleaseSmartLinkAnalytics
        release={mockRelease}
        artistName='Ivo Lindqvist'
      />
    );

    // Deliberate-red: the trigger had only a title, so it announced as "button".
    const share = screen.getByRole('button', { name: 'Share Smart Link' });
    expect(share).toHaveAttribute('aria-label', 'Share Smart Link');
    // Drift T2.1: sm (28px) + fade=visible — tertiary lives on the glyph.
    expect(share.className).toMatch(/\bh-7\b/);
    expect(share.className).toMatch(/\bw-7\b/);
    expect(share.className).toMatch(/\bopacity-60\b/);
    expect(share.querySelector('svg')?.getAttribute('class') ?? '').toMatch(
      /\btext-tertiary-token\b/
    );
  });
});

describe('ReleaseSmartLinkAnalytics scale tokens', () => {
  it('keeps type and size utilities on scale tokens instead of arbitrary values', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const source = readFileSync(
      join(import.meta.dirname, 'ReleaseSmartLinkAnalytics.tsx'),
      'utf8'
    );
    expect(source).not.toMatch(/<CommonDropdown\b[^>{]*\bsize=/);

    expect(source).not.toMatch(/leading-\[14px\]/);
    expect(source).toContain('leading-3.5');
  });
});
