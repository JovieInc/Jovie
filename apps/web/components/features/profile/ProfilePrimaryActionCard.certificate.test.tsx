import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ProfilePrimaryActionCard } from './ProfilePrimaryActionCard';
import { PROFILE_STORY_ARTIST } from './profile-story-fixture';

vi.mock('@/hooks/useUserLocation', () => ({
  useUserLocation: () => ({ location: null, isLoading: false, error: null }),
}));

describe('ProfilePrimaryActionCard certificate', () => {
  it('runs the play handler from the preview action', async () => {
    const user = userEvent.setup();
    const onPlayClick = vi.fn();
    render(
      <ProfilePrimaryActionCard
        artist={PROFILE_STORY_ARTIST}
        latestRelease={{
          title: 'Never Say A Word',
          slug: 'never-say-a-word',
          artworkUrl: '/images/avatars/tim-white.jpg',
          releaseDate: '2026-08-01T00:00:00.000Z',
          releaseType: 'single',
        }}
        tourDates={[]}
        hasPlayableDestinations
        renderMode='preview'
        previewActionLabel='Play'
        onPlayClick={onPlayClick}
      />
    );

    await user.click(screen.getByRole('button', { name: /Play/i }));
    expect(onPlayClick).toHaveBeenCalledTimes(1);
  });

  it('links the release card to its smart link', () => {
    render(
      <ProfilePrimaryActionCard
        artist={PROFILE_STORY_ARTIST}
        latestRelease={{
          title: 'Never Say A Word',
          slug: 'never-say-a-word',
          artworkUrl: '/images/avatars/tim-white.jpg',
          releaseDate: '2026-08-01T00:00:00.000Z',
          releaseType: 'single',
        }}
        tourDates={[]}
        hasPlayableDestinations
      />
    );

    expect(screen.getByRole('link')).toHaveAttribute(
      'href',
      '/timwhite/listen'
    );
  });

  it('has no axe violations for the release card', async () => {
    const { container } = render(
      <ProfilePrimaryActionCard
        artist={PROFILE_STORY_ARTIST}
        latestRelease={{
          title: 'Never Say A Word',
          slug: 'never-say-a-word',
          artworkUrl: '/images/avatars/tim-white.jpg',
          releaseDate: '2026-08-01T00:00:00.000Z',
          releaseType: 'single',
        }}
        tourDates={[]}
        hasPlayableDestinations
        size='showcase'
      />
    );

    await expectNoA11yViolations(container);
  });

  it('has no axe violations for the listen fallback card', async () => {
    const { container } = render(
      <ProfilePrimaryActionCard
        artist={PROFILE_STORY_ARTIST}
        tourDates={[]}
        hasPlayableDestinations
      />
    );

    await expectNoA11yViolations(container);
  });
});
