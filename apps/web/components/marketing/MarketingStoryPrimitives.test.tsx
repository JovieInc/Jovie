import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ARTIST_NOTIFICATIONS_COPY } from '@/data/artistNotificationsCopy';
import { ARTIST_PROFILE_COPY } from '@/data/artistProfileCopy';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import {
  ArtistNotificationFloatingCardView,
  ArtistProfileReactivationVisual,
  ExampleLabel,
} from './MarketingStoryPrimitives';

describe('MarketingStoryPrimitives certificate', () => {
  it('labels its example surfaces', () => {
    render(<ExampleLabel />);
    expect(screen.getByText('Example')).toBeVisible();
  });

  it('has no axe violations for a floating card', async () => {
    const { container } = render(
      <ArtistNotificationFloatingCardView
        card={ARTIST_NOTIFICATIONS_COPY.hero.floatingCards[0]}
      />
    );

    await expectNoA11yViolations(container);
  });

  it('has no axe violations for the reactivation visual', async () => {
    const { container } = render(
      <ArtistProfileReactivationVisual
        notification={ARTIST_PROFILE_COPY.capture.notification}
        reactivation={ARTIST_PROFILE_COPY.reactivation}
      />
    );

    await expectNoA11yViolations(container);
  });
});
