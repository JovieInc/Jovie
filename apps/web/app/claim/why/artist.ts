import { getProfileAndLinks } from '@/app/[username]/_lib/public-profile-loader';
import { supportsDirectProfileClaim } from '@/lib/claim/visitor-state';
import { INTERNAL_DJ_DEMO_PERSONA } from '@/lib/demo-artist';
import { DEMO_ARTIST_RELEASES } from '@/lib/demo-artist-releases';
import { getCachedPublicReleasesForProfile } from '@/lib/releases/public-release-loader';
import { isUsernameFormatValid } from '@/lib/validation/username-core';

export const demo = {
  ...INTERNAL_DJ_DEMO_PERSONA.profile,
  releases: DEMO_ARTIST_RELEASES.slice(0, 4),
  href: '#find-artist',
};

export async function resolveArtist(handle?: string | string[]) {
  if (typeof handle !== 'string' || !isUsernameFormatValid(handle)) return demo;
  const { profile, status } = await getProfileAndLinks(handle, 'direct');
  if (
    status !== 'ok' ||
    !profile?.is_public ||
    profile.is_claimed !== false ||
    !supportsDirectProfileClaim({ spotifyId: profile.spotify_id })
  )
    return demo;

  const releases = await getCachedPublicReleasesForProfile(profile.id);
  return {
    handle: profile.username,
    displayName: profile.display_name || profile.username,
    avatarSrc: profile.avatar_url,
    releases: releases.slice(0, 4),
    href: `/${encodeURIComponent(profile.username)}/claim`,
  };
}
