'use client';

import { DemoClientProviders } from '@/components/features/demo/DemoClientProviders';
import { getIvoProfileFixture } from '@/components/features/demo/demo-ivo-profile-fixture';
import { ProfileCompactSurface } from '@/features/profile/templates/ProfileCompactSurface';

const PROFILE = getIvoProfileFixture(false);
const noop = () => {};

/** The shared demo artist's profile, live, as a fan first sees it. */
export function ArtistProfileHeroProfile({
  label,
}: Readonly<{ label: string }>) {
  return (
    <div role='img' aria-label={label} className='ap-hero__profile'>
      <div inert className='ap-hero__profile-surface'>
        <DemoClientProviders>
          <ProfileCompactSurface
            renderMode='preview'
            presentation='embedded'
            artist={PROFILE.artist}
            socialLinks={PROFILE.socialLinks}
            contacts={PROFILE.contacts}
            latestRelease={PROFILE.latestRelease}
            releases={PROFILE.releases}
            genres={PROFILE.artist.genres}
            showPayButton={false}
            profileHref={`/${PROFILE.artist.handle}`}
            drawerOpen={false}
            drawerView='menu'
            activeMode='profile'
            onDrawerOpenChange={noop}
            onDrawerViewChange={noop}
            onModeSelect={noop}
            onBack={noop}
            onOpenMenu={noop}
            onPlayClick={noop}
            onShare={noop}
            hideBackButton
            hideJovieBranding
            hideMoreMenu
            renderInteractiveOverlays={false}
            renderSemanticHeading={false}
            resolveNearbyTour={false}
          />
        </DemoClientProviders>
      </div>
    </div>
  );
}
