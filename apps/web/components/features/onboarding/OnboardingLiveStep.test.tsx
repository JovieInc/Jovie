import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORY_PREVIEW } from '@/components/organisms/billing/upgrade-story-fixtures';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { renderWithQueryClient } from '@/tests/utils/test-utils';
import {
  OnboardingLiveStep,
  type OnboardingLiveStepProps,
  OnboardingPagePreview,
} from './OnboardingLiveStep';

const share = vi.hoisted(() => ({
  copied: false,
  run: vi.fn(async (_input: unknown) => 'clipboard'),
}));
const checkoutReturn = vi.hoisted(() => vi.fn());
const setup = vi.hoisted(() => vi.fn());
vi.mock('@/lib/analytics/signup-funnel-client', async original => ({
  ...(await original<typeof import('@/lib/analytics/signup-funnel-client')>()),
  trackSetupOnce: setup,
}));

vi.mock('@/hooks/useShareLink', () => ({
  useShareLink: () => ({ share: share.run, copied: share.copied }),
}));
vi.mock('@/lib/onboarding/use-onboarding-checkout-return', () => ({
  useOnboardingCheckoutReturn: checkoutReturn,
}));

const renderStep = (props: Partial<OnboardingLiveStepProps> = {}) =>
  renderWithQueryClient(
    <OnboardingLiveStep
      preview={STORY_PREVIEW}
      live
      doneHref='/app/chat?from=onboarding'
      {...props}
    />
  );
const { username, displayName } = STORY_PREVIEW.artist;

describe('OnboardingLiveStep', () => {
  beforeAll(async () => {
    await import('@/features/profile/ProfileSurfacePreview');
  }, 30_000);

  beforeEach(() => {
    share.copied = false;
    share.run.mockClear();
    checkoutReturn.mockClear();
  });

  it('shows the address, their page and the two things to do with it', async () => {
    const { container } = renderStep();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Your page is live' })
    ).toBeInTheDocument();
    expect(screen.getByText(`jov.ie/${username}`)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open Page' })).toHaveAttribute(
      'href',
      `/${username}`
    );
    expect(screen.getByRole('link', { name: 'Done' })).toHaveAttribute(
      'href',
      '/app/chat?from=onboarding'
    );
    await screen.findByTestId('onboarding-live-page');
    expect(
      container.querySelector('.system-b-onboarding-live-phone [inert]')
    ).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByTestId('onboarding-live-page')).toHaveTextContent(
      displayName
    );
    expect(screen.getByTitle(displayName)).toBeInTheDocument();
    await expectNoA11yViolations(container);

    await userEvent.click(screen.getByRole('button', { name: 'Share It' }));
    expect(share.run).toHaveBeenCalledExactlyOnceWith({
      title: displayName,
      url: expect.stringMatching(new RegExp(`/${username}$`)),
    });
  });

  it('leaves the photo slot empty when the artist has no photo', () => {
    renderStep({
      preview: {
        ...STORY_PREVIEW,
        releases: [],
        artist: { ...STORY_PREVIEW.artist, avatarUrl: null },
      },
    });
    const page = screen.getByTestId('onboarding-live-page');
    expect(page.querySelector('img')).toBeNull();
    expect(page).toHaveTextContent('Get Updates');
  });

  it('wraps a long artist name instead of cutting it off', () => {
    const longName =
      'Nora Vale and the Midnight Orchestra of the Coastal Shore';
    renderStep({
      preview: {
        ...STORY_PREVIEW,
        releases: [],
        artist: { ...STORY_PREVIEW.artist, displayName: longName },
      },
    });
    expect(screen.getByText(longName)).toHaveClass(
      'text-balance',
      'wrap-anywhere'
    );
    expect(screen.getByText(longName)).not.toHaveClass('truncate');
  });

  it('shows a released song even before the artist adds a photo', async () => {
    const song = {
      ...STORY_PREVIEW.releases[0]!,
      releaseDate: '2020-01-01',
      title: 'Late Ferry',
    };
    renderStep({
      preview: {
        ...STORY_PREVIEW,
        releases: [song],
        artist: { ...STORY_PREVIEW.artist, avatarUrl: null },
      },
    });
    const page = await screen.findByTestId('onboarding-live-page');
    expect(page).toHaveTextContent(song.title);
    expect(page.closest('figure')).toHaveAttribute('data-catalog');
    expect(screen.queryByTestId('upgrade-profile-preview')).toBeNull();
    expect(page).toHaveTextContent('Get Updates');
    expect(
      page.querySelector('[data-testid="profile-identity-portrait"] img')
    ).toBeNull();
    expect(page).not.toHaveTextContent('No information available yet.');
  });

  it('says when the link was copied', () => {
    share.copied = true;
    renderStep();
    expect(
      screen.getByRole('button', { name: 'Link Copied' })
    ).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Link copied');
  });

  it('never says live, or offers to share, while the page is private', () => {
    renderStep({ live: false });
    expect(setup).toHaveBeenLastCalledWith({
      step: 'page_shown',
      reason: 'held',
    });
    expect(
      screen.getByRole('heading', { level: 1, name: 'Your page is ready' })
    ).toBeInTheDocument();
    expect(
      screen.getByText('It goes live once we confirm it’s you')
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Confirm It’s You' })
    ).toHaveAttribute('href', '/claim?state=status');
    expect(screen.queryByRole('button', { name: 'Share It' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Open Page' })).toBeNull();
  });

  it('keeps the picture of the page out of the way of keyboards', async () => {
    renderStep();
    const page = await screen.findByTestId('onboarding-live-page');
    expect(page.closest('[inert]')).toHaveAttribute('aria-hidden', 'true');
  });

  it('keeps a cut address readable in full', () => {
    renderWithQueryClient(<OnboardingPagePreview preview={STORY_PREVIEW} />);
    expect(screen.getByTitle(`jov.ie/${username}`)).toHaveTextContent(
      `jov.ie/${username}`
    );
  });

  it('acknowledges a return from Stripe', () => {
    renderStep();
    expect(checkoutReturn).toHaveBeenCalledWith('/start');
  });
});
