'use client';

import { MarketingDevice } from '@/components/marketing/device/MarketingDevice';
import { PaySection } from '@/components/organisms/PaySection';
import { HomeProfileShowcaseSurface } from '@/features/home/HomeProfileShowcase';
import {
  HOMEPAGE_PROFILE_PREVIEW_ARTIST,
  HOMEPAGE_PROFILE_PREVIEW_SOCIAL_LINKS,
} from '@/features/home/homepage-profile-preview-fixture';
import { ProfileDrawerShell } from '@/features/profile/ProfileDrawerShell';
import { extractVenmoUsername } from '@/features/profile/utils/venmo';

const fixtureArtist = HOMEPAGE_PROFILE_PREVIEW_ARTIST;
// Same derivation as the profile's pay drawer (ProfileUnifiedDrawer).
const VENMO_LINK =
  HOMEPAGE_PROFILE_PREVIEW_SOCIAL_LINKS.find(link => link.platform === 'venmo')
    ?.url ?? null;
const noop = () => {};

/**
 * The /pay hero: the real public profile with its pay sheet open (the
 * `?mode=pay` state), built from the canonical Tim White fixture. Every part
 * is the shipped component; the sheet renders still, so it never locks the
 * page, traps focus, or calls the checkout API.
 */
export function PayHeroDevice() {
  return (
    <MarketingDevice
      decorative
      label={`Pay sheet on a Jovie profile: pick an amount and pay ${fixtureArtist.name} with Venmo`}
      testId='pay-hero-product'
      className='md:mr-0'
    >
      <HomeProfileShowcaseSurface
        stateId='tips-open'
        hideJovieBranding
        hideMoreMenu
      />
      <ProfileDrawerShell
        open
        still
        onOpenChange={noop}
        presentation='embedded'
        navigationLevel='direct'
        title={`Pay ${fixtureArtist.name}`}
        dataTestId='pay-hero-sheet'
      >
        <PaySection
          handle={fixtureArtist.handle}
          venmoLink={VENMO_LINK ?? undefined}
          venmoUsername={extractVenmoUsername(VENMO_LINK)}
        />
      </ProfileDrawerShell>
    </MarketingDevice>
  );
}
