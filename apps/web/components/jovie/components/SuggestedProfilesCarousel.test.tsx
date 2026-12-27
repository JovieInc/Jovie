/**
 * Covers the JOV-6774 DS-drift conversion of the profile-ready card's
 * Dismiss control onto the canonical IconButton: accessible name and click
 * behavior must stay intact.
 */

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ProfileSuggestion } from '@/app/api/suggestions/route';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { SuggestedProfilesCarousel } from './SuggestedProfilesCarousel';

const baseSuggestion: ProfileSuggestion = {
  id: 'sug-1',
  type: 'dsp_match',
  platform: 'spotify',
  platformLabel: 'Spotify',
  title: 'DJ Example',
  subtitle: 'Spotify artist profile',
  imageUrl: null,
  externalUrl: null,
  confidence: 0.9,
};

const profileReadySuggestion: ProfileSuggestion = {
  id: 'profile-ready-1',
  type: 'profile_ready',
  platform: 'jovie',
  platformLabel: 'Jovie',
  title: 'Your profile is live',
  subtitle: '',
  imageUrl: null,
  externalUrl: null,
  confidence: null,
};

function renderCarousel(
  overrides: Partial<
    React.ComponentProps<typeof SuggestedProfilesCarousel>
  > = {}
) {
  return render(
    <SuggestedProfilesCarousel
      suggestions={[baseSuggestion]}
      isLoading={false}
      currentIndex={0}
      total={1}
      next={vi.fn()}
      prev={vi.fn()}
      confirm={vi.fn()}
      reject={vi.fn()}
      isActioning={false}
      {...overrides}
    />
  );
}

describe('SuggestedProfilesCarousel', () => {
  it('reserves the card with a skeleton while loading', () => {
    // ASR layout shift: loading must not return null; the suggestion slot
    // keeps the final card height so the composer never jumps.
    renderCarousel({ isLoading: true });
    expect(document.querySelector('.skeleton')).toBeInTheDocument();
    expect(
      screen.getByTestId('suggested-profiles-loading')
    ).toBeInTheDocument();
  });

  it('renders nothing when there are no suggestions', () => {
    const { container: empty } = renderCarousel({ suggestions: [], total: 0 });
    expect(empty).toBeEmptyDOMElement();
  });

  it('renders canonical confirm/reject actions for a suggestion', () => {
    renderCarousel();
    expect(
      screen.getByRole('button', { name: /that's me/i })
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /not me/i })).toBeInTheDocument();
  });

  it('disables all actions while an action is pending', () => {
    renderCarousel({ isActioning: true });
    expect(screen.getByRole('button', { name: /that's me/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /not me/i })).toBeDisabled();
  });

  it('disables previous/next at the carousel bounds', () => {
    renderCarousel({
      suggestions: [baseSuggestion, { ...baseSuggestion, id: 'sug-2' }],
      total: 2,
      currentIndex: 0,
    });
    expect(
      screen.getByRole('button', { name: 'Previous Suggestion' })
    ).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'Next Suggestion' })
    ).toBeEnabled();
  });

  it('renders the Dismiss control with its accessible name', () => {
    render(
      <SuggestedProfilesCarousel
        suggestions={[profileReadySuggestion]}
        isLoading={false}
        currentIndex={0}
        total={1}
        next={vi.fn()}
        prev={vi.fn()}
        confirm={vi.fn()}
        reject={vi.fn()}
        isActioning={false}
        username='artist'
        displayName='Test Artist'
        avatarUrl={null}
      />
    );

    expect(screen.getByRole('button', { name: 'Dismiss' })).toBeInTheDocument();
  });

  it('calls reject when the Dismiss control is clicked', async () => {
    const user = userEvent.setup();
    const reject = vi.fn();

    render(
      <SuggestedProfilesCarousel
        suggestions={[profileReadySuggestion]}
        isLoading={false}
        currentIndex={0}
        total={1}
        next={vi.fn()}
        prev={vi.fn()}
        confirm={vi.fn()}
        reject={reject}
        isActioning={false}
        username='artist'
        displayName='Test Artist'
        avatarUrl={null}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Dismiss' }));

    expect(reject).toHaveBeenCalledTimes(1);
  });

  it('disables the Dismiss control while an action is in flight', () => {
    render(
      <SuggestedProfilesCarousel
        suggestions={[profileReadySuggestion]}
        isLoading={false}
        currentIndex={0}
        total={1}
        next={vi.fn()}
        prev={vi.fn()}
        confirm={vi.fn()}
        reject={vi.fn()}
        isActioning
        username='artist'
        displayName='Test Artist'
        avatarUrl={null}
      />
    );

    expect(screen.getByRole('button', { name: 'Dismiss' })).toBeDisabled();
  });
});

// JOV-8137: incomplete profiles get nudge cards instead of the live claim.
describe('SuggestedProfilesCarousel nudges (JOV-8137)', () => {
  const nudgeSuggestion: ProfileSuggestion = {
    id: '__nudge_photo__',
    type: 'profile_nudge',
    platform: '',
    platformLabel: '',
    title: 'Set a profile photo',
    subtitle: 'Complete this essential so fans can find you.',
    imageUrl: null,
    externalUrl: '/app/settings/profile',
    confidence: null,
  };

  function renderNudgeCarousel(
    overrides: Partial<
      React.ComponentProps<typeof SuggestedProfilesCarousel>
    > = {}
  ) {
    return render(
      <SuggestedProfilesCarousel
        suggestions={[nudgeSuggestion]}
        isLoading={false}
        currentIndex={0}
        total={1}
        next={vi.fn()}
        prev={vi.fn()}
        confirm={vi.fn()}
        reject={vi.fn()}
        isActioning={false}
        {...overrides}
      />
    );
  }

  it('renders the nudge title, heading, and a continue-setup link', () => {
    renderNudgeCarousel();

    expect(screen.getByText('Finish your profile')).toBeInTheDocument();
    expect(screen.getByText('Set a profile photo')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Continue setup' })
    ).toHaveAttribute('href', '/app/settings/profile');
  });

  it('dismisses the nudge via the Dismiss control', async () => {
    const user = userEvent.setup();
    const reject = vi.fn();
    renderNudgeCarousel({ reject });

    await user.click(screen.getByRole('button', { name: 'Dismiss' }));

    expect(reject).toHaveBeenCalledTimes(1);
  });
});

describe('SuggestedProfilesCarousel scale tokens', () => {
  it('uses the 16px text-base step instead of the text-lg alias', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const source = readFileSync(
      join(import.meta.dirname, 'SuggestedProfilesCarousel.tsx'),
      'utf8'
    );

    expect(source).not.toMatch(/(?<![\w-])text-lg\b/);
    expect(source).toContain('text-base');
  });
});
describe('SuggestedProfilesCarousel certificate', () => {
  it('has no axe violations for the suggestion carousel', async () => {
    const { container } = renderCarousel();
    await expectNoA11yViolations(container);
  });

  it('has no axe violations for the profile-ready card', async () => {
    const { container } = renderCarousel({
      suggestions: [profileReadySuggestion],
      username: 'artist',
      displayName: 'Test Artist',
    });
    await expectNoA11yViolations(container);
  });
});
