import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { getProductShot } from '@/lib/screenshots/product-shots';
import { ArtistNotificationsPicture } from './ArtistNotificationsPicture';
import { ArtistNotificationsProofSection } from './ArtistNotificationsProofSection';

const SHOT = getProductShot('notifications-release-page');

describe('ArtistNotificationsProofSection', () => {
  it('stamps the section it stands in for', () => {
    render(
      <ArtistNotificationsProofSection
        headline='Capture every listener.'
        body='One sentence.'
        sectionOccurrence='audience-growth'
      >
        <ArtistNotificationsPicture shot={SHOT} sizes='390px' />
      </ArtistNotificationsProofSection>
    );

    const section = screen.getByTestId('marketing-section-feature-split');
    expect(section).toHaveAttribute('data-marketing-variant', 'editorial');
    expect(section).toHaveAttribute(
      'data-marketing-occurrence',
      'audience-growth'
    );
    expect(section).toHaveAttribute(
      'data-marketing-owner',
      'apps/web/components/marketing/artist-notifications/ArtistNotificationsProofSection.tsx'
    );
  });

  it.each([false, true])(
    'keeps its text on the left edge of the first screen (picture beside: %s)',
    pictureBeside => {
      render(
        <ArtistNotificationsProofSection
          headline='Capture every listener.'
          body='One sentence.'
          sectionOccurrence='release-email'
          pictureBeside={pictureBeside}
        >
          <ArtistNotificationsPicture shot={SHOT} sizes='390px' />
        </ArtistNotificationsProofSection>
      );

      const heading = screen.getByRole('heading', { level: 2 });
      expect(heading.closest('.text-center')).toBeNull();
      expect(heading.closest('.an-proof--beside') !== null).toBe(pictureBeside);
    }
  );
});

const OWN_WIDTH_CAP =
  /max-w-(?:300|315|280|4xl|6xl|linear-content)|--homepage-section-max/;

describe('single container width', () => {
  it.each([
    'components/marketing/artist-notifications/ArtistNotificationsProofSection.tsx',
  ])('%s takes its width from the shared container, not its own cap', file => {
    const source = readFileSync(join(process.cwd(), file), 'utf8');
    expect(source).not.toMatch(OWN_WIDTH_CAP);
  });
});
