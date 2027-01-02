import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import ArtistNotificationsPage, {
  metadata,
} from '@/app/(marketing)/artist-notifications/page';
import {
  ARTIST_NOTIFICATIONS_SECTION_ORDER,
  ARTIST_NOTIFICATIONS_SECTION_TEST_IDS as ids,
} from '@/data/artistNotificationsPageOrder';
import { MARKETING_ROUTE_MANIFEST } from '@/data/marketing/routeManifest';
import { resolveMarketingRoutePolicy } from '@/lib/marketing/route-publication-policy';
import { isSitemapIndexableMarketingRoute } from '@/lib/seo/sitemap-publication';

describe('ArtistNotificationsPage', () => {
  it('renders indexable, matching its sitemap-published manifest entry (JOV-7277)', () => {
    const entry = MARKETING_ROUTE_MANIFEST.find(
      route => route.url === '/artist-notifications'
    );
    expect(entry).toBeDefined();
    if (!entry) return;
    expect(resolveMarketingRoutePolicy(entry).indexable).toBe(true);
    expect(isSitemapIndexableMarketingRoute(entry)).toBe(true);
    expect(entry.noindex).not.toBe(true);
    expect(metadata.robots).toBeUndefined();
  });

  it('renders the six story beats in order with only the opening and closing claim actions', () => {
    render(<ArtistNotificationsPage />);

    const sections = ARTIST_NOTIFICATIONS_SECTION_ORDER.map(id =>
      screen.getByTestId(id)
    );
    for (const [index, current] of sections.entries()) {
      const next = sections[index + 1];
      if (next) {
        expect(
          current.compareDocumentPosition(next) &
            Node.DOCUMENT_POSITION_FOLLOWING
        ).toBeTruthy();
      }
    }

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Keep the people who find you.'
    );
    for (const id of [ids.hero, ids.close]) {
      const links = within(screen.getByTestId(id)).getAllByRole('link', {
        name: /claim your profile/i,
      });
      expect(links).toHaveLength(1);
      expect(links[0]).toHaveAttribute('href', '/start');
    }
    expect(screen.queryByTestId('homepage-trust')).not.toBeInTheDocument();
    expect(
      screen.queryByText('Trusted by artists and teams releasing on')
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(/first visits in the last 90 days/)
    ).toBeInTheDocument();
  });

  it('keeps confirmation, a Pro countdown and free profile sign-up separate from later sends', () => {
    const { container } = render(<ArtistNotificationsPage />);
    expect(
      within(screen.getByTestId(ids.countdown)).getByText(
        'With Jovie Pro, the countdown takes emails, too.'
      )
    ).toBeInTheDocument();
    expect(
      within(screen.getByTestId(ids.close)).getByText(
        'Profile email sign-up is free on every plan.'
      )
    ).toBeInTheDocument();

    const words = [
      container.textContent ?? '',
      ...[...container.querySelectorAll('img')].map(image => image.alt),
      ...[...container.querySelectorAll('iframe')].map(frame => frame.srcdoc),
      JSON.stringify(metadata),
    ].join(' ');
    expect(words).not.toMatch(
      /owned audience|your[s]? to keep|real people only|autopilot|automatic(?:ally)?|bring[^.]*back|coming soon|email when new music is out|is out now/i
    );
    expect(words).toContain('They confirm from their inbox first.');
    expect(words).toContain('Open Artist Page');
  });
});
