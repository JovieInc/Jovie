'use client';

// @coverage-via apps/web/components/features/pay/PayHeroDevice.test.tsx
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
 * The screen inside the /pay hero device: the real public profile with its
 * pay sheet open (the `?mode=pay` state), from the canonical Tim White
 * fixture. The sheet renders still, so it never locks the page, traps focus,
 * or calls the checkout API. Loaded lazily by PayHeroDevice so the profile
 * code stays out of /pay's initial JS.
 */
export default function PayHeroScreen() {
  return (
    <>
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
    </>
  );
}
