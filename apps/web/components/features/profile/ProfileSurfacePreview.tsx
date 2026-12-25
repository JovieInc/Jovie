'use client';

import type { PublicRelease } from '@/features/profile/releases/types';
import { ProfileCompactSurface } from '@/features/profile/templates/ProfileCompactSurface';
import type { Artist, LegacySocialLink } from '@/types/db';
import type { ProfilePrimaryActionCardRelease } from './ProfilePrimaryActionCard';

export interface ProfileSurfacePreviewProps {
  readonly artist: Artist;
  readonly socialLinks: LegacySocialLink[];
  readonly profileHref: string;
  readonly latestRelease?: ProfilePrimaryActionCardRelease | null;
  readonly releases?: readonly PublicRelease[];
  readonly genres?: string[] | null;
  /** Whether the preview visitor already follows the artist. */
  readonly isSubscribed?: boolean;
  /** Leave the social icons out of the profile header. */
  readonly hideHeaderSocialLinks?: boolean;
  readonly dataTestId?: string;
}

const noop = () => {};

/**
 * The live public profile as a still preview: always the home view, with no
 * menus, overlays, page heading or visitor lookups.
 */
export function ProfileSurfacePreview({
  artist,
  socialLinks,
  profileHref,
  latestRelease,
  releases,
  genres,
  isSubscribed = false,
  hideHeaderSocialLinks = false,
  dataTestId,
}: Readonly<ProfileSurfacePreviewProps>) {
  return (
    <ProfileCompactSurface
      renderMode='preview'
      presentation='embedded'
      artist={artist}
      socialLinks={socialLinks}
      contacts={[]}
      latestRelease={latestRelease}
      releases={releases}
      genres={genres}
      showPayButton={false}
      profileHref={profileHref}
      isSubscribed={isSubscribed}
      headerSocialLinksOverride={hideHeaderSocialLinks ? [] : undefined}
      dataTestId={dataTestId}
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
  );
}
