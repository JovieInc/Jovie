import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getProductShot } from '@/lib/screenshots/product-shots';
import { ArtistNotificationsPicture } from './ArtistNotificationsPicture';
import { ArtistNotificationsProofSection } from './ArtistNotificationsProofSection';
import { ArtistNotificationsReleaseEmail } from './ArtistNotificationsReleaseEmail';

const SHOT = getProductShot('notifications-release-page');

describe('ArtistNotificationsProofSection', () => {
  it('stamps the section it stands in for', () => {
    render(
      <ArtistNotificationsProofSection
        headline='Capture every listener.'
        body='One sentence.'
        sectionId='capture'
        sectionVariant='product-demo'
        sectionOccurrence='audience-list'
      >
        <ArtistNotificationsPicture shot={SHOT} sizes='390px' />
      </ArtistNotificationsProofSection>
    );

    const section = screen.getByTestId('marketing-section-capture');
    expect(section).toHaveAttribute('data-marketing-variant', 'product-demo');
    expect(section).toHaveAttribute(
      'data-marketing-occurrence',
      'audience-list'
    );
    expect(section).toHaveAttribute(
      'data-marketing-owner',
      'apps/web/components/marketing/artist-notifications/ArtistNotificationsProofSection.tsx'
    );
  });
});

describe('picture loading', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('stays lazy while the page loads, then loads without a scroll', () => {
    let runIdle: () => void = () => {};
    vi.stubGlobal('requestIdleCallback', (callback: () => void) => {
      runIdle = callback;
      return 1;
    });
    vi.stubGlobal('cancelIdleCallback', vi.fn());
    const readyState = vi
      .spyOn(document, 'readyState', 'get')
      .mockReturnValue('interactive');

    render(<ArtistNotificationsPicture shot={SHOT} sizes='390px' />);
    const image = screen.getByRole('img', { name: SHOT.alt });
    expect(image).toHaveAttribute('loading', 'lazy');

    readyState.mockReturnValue('complete');
    act(() => {
      globalThis.dispatchEvent(new Event('load'));
    });
    expect(image).toHaveAttribute('loading', 'lazy');

    act(() => runIdle());
    expect(image).toHaveAttribute('loading', 'eager');
  });
});

describe('phone capture', () => {
  it('serves the phone capture below 48rem when the shot has one', () => {
    const { container } = render(
      <ArtistNotificationsPicture
        shot={getProductShot('notifications-audience')}
        sizes='1124px'
      />
    );
    expect(container.querySelector('source')?.getAttribute('srcset')).toContain(
      'notifications-audience--mobile.webp'
    );
  });
});

describe('release email', () => {
  it('shows the template that is sent, inert and without scripts', () => {
    const { container } = render(<ArtistNotificationsReleaseEmail />);
    const frame = container.querySelector('iframe');

    expect(frame).toHaveAttribute('sandbox', 'allow-same-origin');
    expect(frame?.closest('[inert]')).not.toBeNull();
    expect(frame?.getAttribute('srcdoc')).toContain(
      'Ivo Lindqvist just launched new music'
    );
    expect(
      screen.getByRole('img', { name: /Night Ferry is out now/ })
    ).toBeInTheDocument();
  });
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
