'use client';

import { DemoClientProviders } from '@/components/features/demo/DemoClientProviders';
import { getIvoProfileFixture } from '@/components/features/demo/demo-ivo-profile-fixture';
import { ProfileSurfacePreview } from '@/features/profile/ProfileSurfacePreview';

const PROFILE = getIvoProfileFixture(false);

/** The shared demo artist's profile, live, as a fan first sees it. */
export function ArtistProfileHeroScreen() {
  return (
    <DemoClientProviders>
      <ProfileSurfacePreview
        artist={PROFILE.artist}
        socialLinks={PROFILE.socialLinks}
        latestRelease={PROFILE.latestRelease}
        releases={PROFILE.releases}
        genres={PROFILE.artist.genres}
        profileHref={`/${PROFILE.artist.handle}`}
      />
    </DemoClientProviders>
  );
}
