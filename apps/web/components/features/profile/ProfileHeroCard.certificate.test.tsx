import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ProfileHeroCard } from './ProfileHeroCard';
import {
  PROFILE_STORY_ARTIST,
  profileStoryNoop,
} from './profile-story-fixture';

vi.mock('@/components/atoms/ImageWithFallback', () => ({
  ImageWithFallback: ({
    alt,
    src,
  }: {
    readonly alt: string;
    readonly src?: string | null;
  }) => <img alt={alt} src={src ?? undefined} />,
}));

function renderHero(overrides: Record<string, unknown> = {}) {
  return render(
    <ProfileHeroCard
      artist={PROFILE_STORY_ARTIST}
      heroImageUrl='/images/avatars/tim-white.jpg'
      onPlayClick={profileStoryNoop}
      onBellClick={profileStoryNoop}
      {...overrides}
    />
  );
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('ProfileHeroCard certificate', () => {
  it('runs the play and notify handlers from the hero pearls', async () => {
    const user = userEvent.setup();
    const onPlayClick = vi.fn();
    const onBellClick = vi.fn();
    renderHero({ onPlayClick, onBellClick });

    await user.click(
      screen.getByRole('button', { name: 'Play — Listen to Tim White' })
    );
    await user.click(
      screen.getByRole('button', {
        name: 'Notify — Manage alerts for Tim White',
      })
    );

    expect(onPlayClick).toHaveBeenCalledTimes(1);
    expect(onBellClick).toHaveBeenCalledTimes(1);
  });

  it('copies the profile link and announces the copied state', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    renderHero();

    await user.click(
      screen.getByRole('button', { name: "Share Tim White's profile" })
    );

    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: "Copied Tim White's profile link" })
      ).toBeInTheDocument()
    );
    expect(writeText).toHaveBeenCalledWith(
      expect.stringContaining('/timwhite')
    );
  });

  it('runs the primary action for an in-app CTA', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    renderHero({
      primaryAction: {
        label: 'Get tickets',
        onClick,
        ariaLabel: 'Get tickets for Tim White',
      },
      primaryActionKind: 'tickets',
    });

    await user.click(
      screen.getByRole('button', {
        name: 'Get tickets — Get tickets for Tim White',
      })
    );

    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('has no axe violations with a release and primary action', async () => {
    const { container } = renderHero({
      latestRelease: {
        title: 'Never Say A Word',
        artworkUrl: null,
        releaseDate: '2099-09-04T16:00:00.000Z',
        releaseType: 'single',
      },
      primaryAction: {
        label: 'Get tickets',
        href: '/timwhite/tour',
        ariaLabel: 'Get tickets for Tim White',
      },
      primaryActionKind: 'tickets',
      spotlightLabel: 'Next show',
      spotlightValue: 'Brooklyn Steel',
    });

    await expectNoA11yViolations(container);
  });

  it('has no axe violations with no optional content', async () => {
    const { container } = renderHero({
      heroImageUrl: null,
      artist: { ...PROFILE_STORY_ARTIST, image_url: null },
      latestRelease: null,
      primaryAction: null,
    });

    await expectNoA11yViolations(container);
  });
});
