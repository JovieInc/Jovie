'use client';

import { useMemo } from 'react';
import { buildSongBio } from '@/lib/profile/song-bio';
import { useReleasesQuery } from './useReleasesQuery';

/**
 * What the public page says while no bio was ever saved. Same songs and same
 * builder as the page, so the owner edits exactly what visitors read.
 */
export function useSongBio(
  selected: { readonly id: string } | null | undefined,
  profile: { readonly displayName: string; readonly bio: string | null } | null,
  openTab: string
): string | null {
  const neverWritten = profile !== null && typeof profile.bio !== 'string';
  const { data: releases } = useReleasesQuery(selected?.id ?? '', {
    enabled: openTab === 'about' && neverWritten,
  });
  const artistName = profile?.displayName ?? '';
  return useMemo(
    () =>
      neverWritten && releases
        ? buildSongBio({
            artistName,
            releases: releases.filter(release => release.status === 'released'),
          })
        : null,
    [artistName, neverWritten, releases]
  );
}
