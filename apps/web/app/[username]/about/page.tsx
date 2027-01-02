import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import {
  HOMEPAGE_PROFILE_PREVIEW_ARTIST,
  HOMEPAGE_PROFILE_PREVIEW_CONTACTS,
} from '@/components/features/home/homepage-profile-preview-fixture';
import { BASE_URL } from '@/constants/app';
import { AboutView } from '@/features/profile/views/AboutView';
import { buildViewMetadata } from '@/features/profile/views/metadata';
import { ProfileIntentPage } from '@/features/profile/views/ProfileIntentPage';
import { toPublicContacts } from '@/lib/contacts/mapper';
import {
  getCreditedArtistsWithProfiles,
  getStructuredReleaseCollaborators,
} from '@/lib/discography/artist-queries';
import { getReleasesForProfileLite } from '@/lib/discography/queries';
import { buildStructuredCollaboratorParagraph } from '@/lib/profile/aeo-content';
import {
  type EntityMentionContext,
  linkEntityMentions,
} from '@/lib/profile/entity-mentions';
import type { AboutFacts } from '@/lib/profile/person-facts/about';
import { getPublicAboutFacts } from '@/lib/profile/person-facts/person-facts.server';
import { toPublicArtist } from '@/lib/profile/public-profile-settings';
import { withSongBio } from '@/lib/profile/song-bio';
import { resolveSpotifyArtistIdentity } from '@/lib/spotify/artist-id';
import { logger } from '@/lib/utils/logger';
import { getProfileAndLinks } from '../_lib/public-profile-loader';

export const dynamic = 'force-dynamic';

const RESERVED_CAPTURE_HANDLE = 'unfazed';

interface Props {
  readonly params: Promise<{
    readonly username: string;
  }>;
}

function isReservedCaptureProfile(username: string): boolean {
  return username.toLowerCase() === RESERVED_CAPTURE_HANDLE;
}

function reservedCaptureAboutArtist() {
  return {
    ...HOMEPAGE_PROFILE_PREVIEW_ARTIST,
    name: 'Unfazed',
    handle: RESERVED_CAPTURE_HANDLE,
  };
}

function ReservedCaptureAboutPage() {
  const artist = reservedCaptureAboutArtist();
  return (
    <ProfileIntentPage
      mode='about'
      artistName={artist.name}
      artistHandle={artist.handle}
    >
      <AboutView
        artist={artist}
        genres={artist.genres}
        pressPhotos={[]}
        allowPhotoDownloads={false}
        contacts={[...HOMEPAGE_PROFILE_PREVIEW_CONTACTS]}
      />
    </ProfileIntentPage>
  );
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { username } = await params;

  // Same reserved handle as /unfazed. Metadata must not wait on a database
  // row that screenshot CI does not have, and must stay out of the index.
  if (isReservedCaptureProfile(username)) {
    return {
      ...buildViewMetadata('about', {
        artistName: 'Unfazed',
        artistHandle: RESERVED_CAPTURE_HANDLE,
        baseUrl: BASE_URL,
      }),
      robots: { index: false, follow: false },
    };
  }

  const result = await getProfileAndLinks(username);

  // Don't fabricate metadata for missing profiles — let notFound take over
  // in the default page handler.
  if (result.status !== 'ok' || !result.profile) {
    return {};
  }

  const artist = toPublicArtist(result.profile);
  return buildViewMetadata('about', {
    artistName: artist.name,
    artistHandle: artist.handle,
    baseUrl: BASE_URL,
  });
}

export default async function AboutPage({ params }: Props) {
  const { username } = await params;

  // /unfazed is the reserved capture profile. The profile root renders it
  // from a fixture with no database row; this about screen uses that same
  // fixture so a noop DATABASE_URL still returns the registered page.
  if (isReservedCaptureProfile(username)) {
    return <ReservedCaptureAboutPage />;
  }

  const result = await getProfileAndLinks(username);

  if (result.status !== 'ok' || !result.profile) {
    notFound();
  }

  const artist = toPublicArtist(result.profile);
  const profile = result.profile;
  const profileSettings =
    (profile.settings as Record<string, unknown> | null) ?? {};
  const allowPhotoDownloads =
    profileSettings.allowProfilePhotoDownloads === true;

  // Selected credits: exact structured release-credit edges only, resolved
  // against the owner's exact Spotify identity (same gate as the profile root).
  // Started here and awaited together with the bio below: the two groups are
  // independent, and this route renders per request.
  const creditSegmentsPromise = (async () => {
    try {
      const ownerSpotifyIdentity = resolveSpotifyArtistIdentity([
        profile.spotify_id,
        profile.spotify_url,
        ...result.links
          .filter(link => link.platform === 'spotify')
          .map(link => link.url),
      ]);
      if (!ownerSpotifyIdentity.spotifyArtistId) return undefined;
      const collaborators = await getStructuredReleaseCollaborators(
        profile.id,
        { ownerSpotifyId: ownerSpotifyIdentity.spotifyArtistId }
      );
      return (
        buildStructuredCollaboratorParagraph(
          artist.name,
          artist.handle,
          collaborators
        )?.segments ?? undefined
      );
    } catch (error) {
      logger.error(
        'Error building about selected-credits segments',
        { error, profileId: profile.id, route: '/[username]/about' },
        'public-profile'
      );
      return undefined;
    }
  })();

  const contacts = toPublicContacts(result.contacts, artist.name);

  // Entity-linked bio: resolve this profile's own releases + credited artists
  // with public Jovie profiles, then link mentions in the tagline. Failures
  // degrade to plain text.
  const bioSegmentsPromise = (async () => {
    const tagline = artist.tagline?.trim();
    if (!tagline) return undefined;
    try {
      const [releases, creditedArtists] = await Promise.all([
        getReleasesForProfileLite(profile.id),
        getCreditedArtistsWithProfiles(profile.id),
      ]);
      const context: EntityMentionContext = {
        ownHandle: artist.handle,
        releases: releases.map(release => ({
          title: release.title,
          slug: release.slug,
        })),
        artists: creditedArtists,
      };
      return linkEntityMentions(tagline, context);
    } catch (error) {
      logger.error(
        'Error building entity-linked bio segments',
        { error, profileId: profile.id, route: '/[username]/about' },
        'public-profile'
      );
      return undefined;
    }
  })();

  // No bio yet: say one true sentence from the songs already on the page.
  // A failed catalogue read leaves the bio out, never the page.
  const artistWithBioPromise = (async () => {
    if (typeof profile.bio === 'string' || !profile.is_claimed) return artist;
    try {
      return withSongBio(artist, {
        isClaimed: true,
        savedBio: profile.bio,
        releases: await getReleasesForProfileLite(profile.id),
      });
    } catch (error) {
      logger.error(
        'Error building the bio from songs',
        { error, profileId: profile.id, route: '/[username]/about' },
        'public-profile'
      );
      return artist;
    }
  })();

  // Role-specific About blocks read public facts only through
  // getPublicPersonFacts. Failures drop the blocks, never the page.
  const aboutFactsPromise = (async (): Promise<AboutFacts | null> => {
    try {
      const publicFacts = await getPublicAboutFacts(profile.id);
      if (!publicFacts) return null;
      return {
        ...publicFacts,
        unit:
          profileSettings.personFactsUnit === 'metric' ? 'metric' : 'imperial',
      };
    } catch (error) {
      logger.error(
        'Error loading public about facts',
        { error, profileId: profile.id, route: '/[username]/about' },
        'public-profile'
      );
      return null;
    }
  })();

  const [creditSegments, bioSegments, aboutFacts, artistWithBio] =
    await Promise.all([
      creditSegmentsPromise,
      bioSegmentsPromise,
      aboutFactsPromise,
      artistWithBioPromise,
    ]);

  return (
    <ProfileIntentPage
      mode='about'
      artistName={artist.name}
      artistHandle={artist.handle}
    >
      <AboutView
        artist={artistWithBio}
        genres={result.genres}
        pressPhotos={[...result.pressPhotos]}
        allowPhotoDownloads={allowPhotoDownloads}
        bioSegments={bioSegments}
        creditSegments={creditSegments}
        contacts={contacts}
        aboutFacts={aboutFacts}
      />
    </ProfileIntentPage>
  );
}
