'use client';

import { DemoClientProviders } from '@/components/features/demo/DemoClientProviders';
import { getIvoProfileFixture } from '@/components/features/demo/demo-ivo-profile-fixture';
import { ProfileIllustration } from '@/features/profile/ProfileIllustration';
import { ProfileSurfacePreview } from '@/features/profile/ProfileSurfacePreview';

const PROFILE = getIvoProfileFixture(false);

// Undated, so the picture never depends on the visitor's clock.
const NIGHT_FERRY = PROFILE.releases
  .filter(release => release.slug === PROFILE.latestRelease.slug)
  .map(release => ({ ...release, releaseDate: null }));

/** The shared demo artist's profile, live, as a fan first sees it. */
export function ArtistProfileHeroScreen() {
  return (
    <DemoClientProviders>
      <ProfileIllustration value>
        <ProfileSurfacePreview
          artist={PROFILE.artist}
          socialLinks={PROFILE.socialLinks}
          releases={NIGHT_FERRY}
          genres={PROFILE.artist.genres}
          profileHref={`/${PROFILE.artist.handle}`}
        />
      </ProfileIllustration>
    </DemoClientProviders>
  );
}
