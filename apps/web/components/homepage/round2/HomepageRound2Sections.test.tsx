import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { HOMEPAGE_ROUND2_COPY } from '@/data/homepageRound2Copy';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { HomepageRound2AskJovieSection } from './HomepageRound2AskJovieSection';
import { HomepageRound2ClaimSection } from './HomepageRound2ClaimSection';
import { HomepageRound2CroppedShot } from './HomepageRound2CroppedShot';
import { HomepageRound2EveryAssetSection } from './HomepageRound2EveryAssetSection';
import { HomepageRound2EveryReleaseSection } from './HomepageRound2EveryReleaseSection';
import { HomepageRound2Headline } from './HomepageRound2Headline';
import {
  HomepageRound2CopySection,
  HomepageRound2SectionFrame,
} from './HomepageRound2SectionFrame';
import { HomepageRound2Sections } from './HomepageRound2Sections';
import { HomepageRound2YourProfileSection } from './HomepageRound2YourProfileSection';

vi.mock('next/image', () => ({
  default: (props: Record<string, unknown>) => {
    const { fill, priority, quality, loading, ...rest } = props;
    void fill;
    void priority;
    void quality;
    void loading;
    return <img alt='' {...rest} />;
  },
}));

describe('HomepageRound2Sections', () => {
  it('mounts leaf building blocks for component coverage receipts', () => {
    const { unmount: unmountEveryRelease } = render(
      <HomepageRound2EveryReleaseSection />
    );
    expect(
      screen.getByTestId('homepage-round2-section-every-release')
    ).toBeInTheDocument();
    unmountEveryRelease();
    const { unmount: unmountEveryAsset } = render(
      <HomepageRound2EveryAssetSection />
    );
    unmountEveryAsset();
    const { unmount: unmountAskJovie } = render(
      <HomepageRound2AskJovieSection />
    );
    unmountAskJovie();
    const { unmount: unmountYourProfile } = render(
      <HomepageRound2YourProfileSection />
    );
    unmountYourProfile();
    const { unmount: unmountClaim } = render(<HomepageRound2ClaimSection />);
    unmountClaim();
    const { unmount: unmountHeadline } = render(
      <HomepageRound2Headline
        id='round2-headline-preview'
        text={HOMEPAGE_ROUND2_COPY.everyRelease.headline}
      />
    );
    unmountHeadline();
    const { unmount: unmountShell } = render(
      <HomepageRound2SectionFrame anchorId='shell-preview'>
        <p>Shell preview</p>
      </HomepageRound2SectionFrame>
    );
    unmountShell();
    const { unmount: unmountShot } = render(
      <HomepageRound2CroppedShot
        alt='Preview shot'
        device='phone'
        scenarioId='release-presave-mobile'
        sizes='390px'
      />
    );
    unmountShot();
  });

  it('renders the five sections with registry-backed visuals', async () => {
    const { container } = render(<HomepageRound2Sections />);

    expect(
      screen.getByRole('heading', {
        level: 2,
        name: new RegExp(HOMEPAGE_ROUND2_COPY.everyRelease.headline),
      })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', {
        level: 2,
        name: HOMEPAGE_ROUND2_COPY.claim.headline,
      })
    ).toBeInTheDocument();

    const stack = screen.getByTestId('homepage-round2-sections');
    expect(within(stack).getAllByRole('img').length).toBeGreaterThanOrEqual(7);
    expect(screen.getByTestId('homepage-round2-claim-entry')).toHaveAttribute(
      'method',
      'get'
    );
    await expectNoA11yViolations(container);
  });

  it('lays out copy sections from data, centering only when asked', () => {
    const copy = HOMEPAGE_ROUND2_COPY.askJovie;
    const { unmount } = render(
      <HomepageRound2CopySection
        align='center'
        copy={copy}
        visualClassName='homepage-r2-ask-shot'
        visualTestId='copy-section-visual'
      >
        <p>Visual</p>
      </HomepageRound2CopySection>
    );
    const section = screen.getByTestId(`homepage-round2-section-${copy.id}`);
    expect(section).toHaveAttribute('data-align', 'center');
    expect(section).toHaveAttribute(
      'aria-labelledby',
      `homepage-round2-${copy.id}-heading`
    );
    expect(
      section.querySelector('.homepage-r2-section__copy--center')
    ).not.toBeNull();
    expect(screen.getByText(copy.body)).toHaveClass(
      'homepage-r2-section__body'
    );
    expect(screen.getByTestId('copy-section-visual')).toHaveClass(
      'homepage-r2-ask-shot'
    );
    unmount();

    render(
      <HomepageRound2CopySection
        copy={HOMEPAGE_ROUND2_COPY.everyAsset}
        visualClassName='homepage-r2-asset-shot'
        visualTestId='copy-section-visual'
      >
        <p>Visual</p>
      </HomepageRound2CopySection>
    );
    const startSection = screen.getByTestId(
      `homepage-round2-section-${HOMEPAGE_ROUND2_COPY.everyAsset.id}`
    );
    expect(startSection).toHaveAttribute('data-align', 'start');
    expect(
      startSection.querySelector('.homepage-r2-section__copy--center')
    ).toBeNull();
  });
});
