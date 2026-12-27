import '@/styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { withDashboardProviders } from '@/.storybook/dashboard-fixtures';
import { OnboardingCheckoutClient } from '@/app/onboarding/checkout/OnboardingCheckoutClient';
import { OnboardingProfileReviewStep } from '@/components/features/dashboard/organisms/onboarding/OnboardingProfileReviewStep';
import { ShellReleaseRow } from '@/components/features/dashboard/organisms/release-provider-matrix/shell-releases/ShellReleaseRow';
import { ProfileIdentityHeader } from '@/components/features/profile/ProfileIdentityHeader';
import { contentFixture } from '@/lib/agent-os/design-taste-jury/content-fixture';
import {
  ONBOARDING_CATALOG_PREVIEW_LIMIT,
  toPreviewPublicReleases,
} from '@/lib/onboarding/catalog-preview';

type Props = {
  readonly state: Parameters<typeof contentFixture>[0];
  readonly surface: 'onboarding' | 'checkout' | 'releases' | 'profile';
};

function ContentStress({ state, surface }: Props) {
  const { artist, media, bio, followers, releases } = contentFixture(state);
  const handle = 'nightfall';
  const profileId = '00000000-0000-4000-8000-000000000001';
  switch (surface) {
    case 'onboarding':
      return (
        <OnboardingProfileReviewStep
          title='Review your profile'
          prompt="Here's what fans will see first."
          enrichedProfile={{
            name: artist,
            imageUrl: media,
            bio,
            genres: [],
            followers,
          }}
          handle={handle}
          onGoToDashboard={() => {}}
          isEnriching={false}
          isStepResume
        />
      );
    case 'checkout':
      return (
        <OnboardingCheckoutClient
          plan='pro'
          profileId={profileId}
          monthlyPriceId='price_monthly_pro'
          annualPriceId='price_annual_pro'
          monthlyAmount={1900}
          annualAmount={18000}
          spotifyFollowers={followers}
          isDefaultUpsell
          profileLive
          proofPending={false}
          preview={{
            artist: {
              id: profileId,
              username: handle,
              displayName: artist,
              avatarUrl: media,
              bio: null,
              isVerified: false,
            },
            releases: toPreviewPublicReleases(
              {
                total: releases.length,
                releases: releases.slice(0, ONBOARDING_CATALOG_PREVIEW_LIMIT),
              },
              artist
            ),
          }}
        />
      );
    case 'profile':
      return (
        <div className='profile-viewport mx-auto max-w-sm p-4'>
          <ProfileIdentityHeader
            name={artist}
            handle={handle}
            imageUrl={media}
            profileHref='/nightfall'
            listenHref='/nightfall/listen'
          />
        </div>
      );
    case 'releases':
      return (
        <ul aria-label='Releases' className='mx-auto max-w-4xl p-3'>
          {releases.map(release => (
            <ShellReleaseRow
              key={release.id}
              release={{
                ...release,
                profileId,
                artworkUrl: media ?? undefined,
                artistNames: [artist],
                status: 'released',
                slug: release.id,
                smartLinkPath: `/${release.id}`,
                providers: [],
                isExplicit: false,
                totalTracks: 1,
                totalDurationMs: 214000,
                weeklyStreams: followers,
                previewUrl: null,
                primaryIsrc: null,
                upc: null,
              }}
              isSelected={false}
              onSelect={() => {}}
            />
          ))}
        </ul>
      );
  }
}

const meta = {
  title: 'Design System/Content Stress',
  component: ContentStress,
  render: args => (
    <main data-surface={args.surface} data-content-state={args.state}>
      <ContentStress {...args} />
    </main>
  ),
  decorators: [withDashboardProviders],
  parameters: { layout: 'fullscreen', nextjs: { appDirectory: true } },
  args: { state: 'long', surface: 'profile' },
} satisfies Meta<typeof ContentStress>;
export default meta;
export const Matrix: StoryObj<typeof meta> = {};
