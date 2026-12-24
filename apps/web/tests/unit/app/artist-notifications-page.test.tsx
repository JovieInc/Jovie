import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import ArtistNotificationsPage, {
  metadata,
} from '@/app/(marketing)/artist-notifications/page';
import { ARTIST_NOTIFICATIONS_COPY } from '@/data/artistNotificationsCopy';
import { ARTIST_NOTIFICATIONS_SECTION_ORDER } from '@/data/artistNotificationsPageOrder';
import { MARKETING_ROUTE_MANIFEST } from '@/data/marketing/routeManifest';
import { resolveMarketingRoutePolicy } from '@/lib/marketing/route-publication-policy';
import { isSitemapIndexableMarketingRoute } from '@/lib/seo/sitemap-publication';

function expectArtistNotificationsSectionOrder() {
  const sectionTestIds = ARTIST_NOTIFICATIONS_SECTION_ORDER.map(
    section => section.testId
  );

  for (const testId of sectionTestIds) {
    expect(screen.getByTestId(testId)).toBeInTheDocument();
  }

  for (let index = 0; index < sectionTestIds.length - 1; index += 1) {
    const current = screen.getByTestId(sectionTestIds[index]);
    const next = screen.getByTestId(sectionTestIds[index + 1]);

    expect(
      Boolean(
        current.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING
      )
    ).toBe(true);
  }
}

describe('ArtistNotificationsPage', () => {
  it('renders indexable, matching its sitemap-published manifest entry (JOV-7277)', () => {
    const entry = MARKETING_ROUTE_MANIFEST.find(
      route => route.url === '/artist-notifications'
    );
    expect(entry).toBeDefined();
    if (!entry) return;

    // The capability is GA + public + proof-authorized, so policy and
    // sitemap both publish it; the page must not opt out of indexing.
    expect(resolveMarketingRoutePolicy(entry).indexable).toBe(true);
    expect(isSitemapIndexableMarketingRoute(entry)).toBe(true);
    expect(entry.noindex).not.toBe(true);
    expect(metadata.robots).toBeUndefined();
  });

  it('renders the notifications landing page with shared artist-profile sections', () => {
    render(<ArtistNotificationsPage />);

    expectArtistNotificationsSectionOrder();

    const heroSection = within(
      screen.getByTestId('artist-notifications-section-hero')
    );
    expect(
      heroSection.getByRole('heading', {
        name: 'Turn profile visits into sign-ups.',
      })
    ).toBeInTheDocument();
    expect(
      heroSection.getByRole('link', { name: 'Claim Your Profile' })
    ).toHaveAttribute('href', '/start');
    expect(heroSection.queryByText('Capture once')).not.toBeInTheDocument();

    // No brand has granted permission for this page (JOV-7795).
    expect(screen.queryByTestId('homepage-trust')).not.toBeInTheDocument();
    expect(
      screen.queryByText('Trusted by artists and teams releasing on')
    ).not.toBeInTheDocument();

    expect(
      screen.getByRole('heading', { name: 'Your audience, counted.' })
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'The Audience screen shows how many people you have and how many joined in the last 30 days.'
      )
    ).toBeInTheDocument();

    // Jovie sends listeners no release or show alerts, so no section or
    // picture may show one (JOV-17136).
    expect(
      screen.queryByTestId('artist-notifications-section-reactivation')
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('img', { name: /is out now/ })
    ).not.toBeInTheDocument();

    const benefitsSection = within(
      screen.getByTestId('artist-notifications-section-benefits')
    );
    expect(
      benefitsSection.getByRole('heading', {
        name: 'Sign-up sits beside your music.',
      })
    ).toBeInTheDocument();
    expect(
      benefitsSection.getByRole('img', { name: /Jovie profile: Get Updates/ })
    ).toBeInTheDocument();

    const specWallSection = within(
      screen.getByTestId('artist-notifications-section-spec-wall')
    );
    expect(
      specWallSection.getByRole('heading', {
        name: 'Listeners pick their music service.',
      })
    ).toBeInTheDocument();
    // One picture per section, never a grid of boxed tiles.
    expect(specWallSection.getAllByRole('img')).toHaveLength(1);
    expect(specWallSection.queryAllByRole('article')).toHaveLength(0);
    expect(
      specWallSection.queryByText('Power features')
    ).not.toBeInTheDocument();

    const faqSection = within(
      screen.getByTestId('artist-notifications-section-faq')
    );
    for (const { question } of ARTIST_NOTIFICATIONS_COPY.faq.items) {
      expect(faqSection.getByText(question)).toBeInTheDocument();
    }

    expect(screen.getByTestId('final-cta-headline')).toHaveTextContent(
      'Give listeners a place to sign up.'
    );
    expect(screen.getByTestId('final-cta-action')).toHaveAttribute(
      'href',
      '/start'
    );

    for (const bannedCopy of [
      'Owned audience',
      'Automatic reactivation',
      'Fan outcomes',
      'Power features',
    ]) {
      expect(screen.queryByText(bannedCopy)).not.toBeInTheDocument();
    }
  });

  it('never promises a send that Jovie does not make', () => {
    const { container } = render(<ArtistNotificationsPage />);
    const words = [
      container.textContent ?? '',
      ...[...container.querySelectorAll('img')].map(image => image.alt),
      JSON.stringify(metadata),
    ].join(' ');

    expect(words).not.toMatch(
      /autopilot|automatic|for you\b|notify|bring[^.]*back|coming soon|Artist Presence/i
    );
    expect(ARTIST_NOTIFICATIONS_COPY.faq.items).toContainEqual({
      question: 'Does Jovie send my listeners release or show alerts?',
      answer: expect.stringMatching(/^No\./),
    });
  });
});
