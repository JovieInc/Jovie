import {
  DEMO_ARTIST_PUBLIC_RELEASES,
  INTERNAL_DJ_DEMO_PERSONA,
} from '@/lib/demo-personas';
import type { TourDateViewModel } from '@/lib/tour-dates/types';
import {
  DEMO_PUBLIC_ARTIST,
  DEMO_PUBLIC_SOCIAL_LINKS,
} from './DemoPublicProfileSurface';
import { makeDemoRelease, TIMESTAMP } from './demo-release-record';
import { showcaseArtwork } from './showcase-artwork';

/**
 * The shared synthetic artist (lib/demo-artist.ts) on the full public
 * profile: Night Ferry out now, Paper Satellites coming up, real modes.
 */
export function getIvoProfileFixture(beforeRelease: boolean) {
  const slug = beforeRelease ? 'paper-satellites' : 'night-ferry';
  const release = INTERNAL_DJ_DEMO_PERSONA.releases.find(
    entry => entry.slug === slug
  );
  if (!release) throw new Error(`Demo catalog is missing ${slug}`);

  return {
    artist: DEMO_PUBLIC_ARTIST,
    socialLinks: [...DEMO_PUBLIC_SOCIAL_LINKS],
    contacts: [],
    latestRelease: {
      ...makeDemoRelease({
        title: release.title,
        slug: release.slug,
        artworkUrl: showcaseArtwork(release.artworkUrl),
        releaseDate: release.releaseDate,
        ...(beforeRelease && {
          revealDate: TIMESTAMP.toISOString(),
        }),
        releaseType: release.releaseType,
      }),
      id: release.id,
      creatorProfileId: DEMO_PUBLIC_ARTIST.id,
      genres: [...release.genres],
    },
    releases: DEMO_ARTIST_PUBLIC_RELEASES.map(item => ({
      ...item,
      artworkUrl: showcaseArtwork(item.artworkUrl),
    })),
    tourDates: INTERNAL_DJ_DEMO_PERSONA.tourDates.map(
      (tourDate): TourDateViewModel => ({
        ...tourDate,
        id: tourDate.externalId,
        profileId: DEMO_PUBLIC_ARTIST.id,
        eventType: 'tour',
        confirmationStatus: 'confirmed',
        reviewedAt: null,
        lastSyncedAt: null,
        createdAt: TIMESTAMP.toISOString(),
        updatedAt: TIMESTAMP.toISOString(),
      })
    ),
    showPayButton: true,
    showTourButton: true,
  };
}
