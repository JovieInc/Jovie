// @coverage-via apps/web/tests/unit/demo/DemoTimWhiteProfileSurface.test.tsx
'use client';

import Image from 'next/image';
import { useSearchParams } from 'next/navigation';
import { useMemo } from 'react';
import { HomePhoneFrame } from '@/features/home/HomePhoneFrame';
import { HomeProfileShowcase } from '@/features/home/HomeProfileShowcase';
import {
  HOMEPAGE_PROFILE_PREVIEW_ARTIST,
  HOMEPAGE_PROFILE_PREVIEW_CONTACTS,
  HOMEPAGE_PROFILE_PREVIEW_DRAWER_RELEASES,
  HOMEPAGE_PROFILE_PREVIEW_PLAYLIST_FALLBACK,
  HOMEPAGE_PROFILE_PREVIEW_RELEASES,
  HOMEPAGE_PROFILE_PREVIEW_SOCIAL_LINKS,
  HOMEPAGE_PROFILE_PREVIEW_TOUR_DATES,
  HOMEPAGE_PROFILE_SHOWCASE_STATES,
  HOMEPAGE_TEMPLATE_PROFILE_ARTIST,
  HOMEPAGE_TEMPLATE_PROFILE_RELEASE,
  HOMEPAGE_TEMPLATE_PROFILE_SOCIAL_LINKS,
  homepageTemplateReleaseDate,
} from '@/features/home/homepage-profile-preview-fixture';
import {
  type ProfileMode,
  type ProfileShowcaseStateId,
} from '@/features/profile/contracts';
import {
  ProfilePrimaryActionCard,
  type ProfilePrimaryActionCardRelease,
} from '@/features/profile/ProfilePrimaryActionCard';
import { isProfileMode } from '@/features/profile/registry';
import {
  StaticArtistPage,
  type StaticArtistPageProps,
} from '@/features/profile/StaticArtistPage';
import { ProfileCompactSurface } from '@/features/profile/templates/ProfileCompactSurface';
import type { UserLocation } from '@/hooks/useUserLocation';
import {
  DEMO_ARTIST_PUBLIC_RELEASES,
  INTERNAL_DJ_DEMO_PERSONA,
} from '@/lib/demo-personas';
import type { ConfirmedFeaturedPlaylistFallback } from '@/lib/profile/featured-playlist-fallback';
import {
  buildProfileAccentCssVars,
  readProfileAccentTheme,
} from '@/lib/profile/profile-theme';
import type { TourDateViewModel } from '@/lib/tour-dates/types';
import { DemoClientProviders } from './DemoClientProviders';
import {
  DEMO_PUBLIC_ARTIST,
  DEMO_PUBLIC_SOCIAL_LINKS,
} from './DemoPublicProfileSurface';
import { isProfileShowcaseStateId } from './demo-profile-showcase-states';

const DEMO_PRESS_PHOTOS = [
  {
    id: 'press-photo-1',
    blobUrl: '/images/avatars/tim-white.jpg',
    smallUrl: '/images/avatars/tim-white.jpg',
    mediumUrl: '/images/avatars/tim-white.jpg',
    largeUrl: '/images/avatars/tim-white.jpg',
    originalFilename: 'tim-white-portrait.avif',
    width: 1200,
    height: 1500,
    status: 'ready',
    sortOrder: 0,
  },
  {
    id: 'press-photo-2',
    blobUrl: '/images/hero/tim-profile.avif',
    smallUrl: '/images/hero/tim-profile.avif',
    mediumUrl: '/images/hero/tim-profile.avif',
    largeUrl: '/images/hero/tim-profile.avif',
    originalFilename: 'tim-white-editorial.avif',
    width: 1200,
    height: 1500,
    status: 'ready',
    sortOrder: 1,
  },
  {
    id: 'press-photo-3',
    blobUrl: '/images/avatars/tim-white.jpg',
    smallUrl: '/images/avatars/tim-white.jpg',
    mediumUrl: '/images/avatars/tim-white.jpg',
    largeUrl: '/images/avatars/tim-white.jpg',
    originalFilename: 'tim-white-live.jpg',
    width: 1200,
    height: 1500,
    status: 'ready',
    sortOrder: 2,
  },
] as const;

type DemoRelease = NonNullable<StaticArtistPageProps['latestRelease']>;
type ReleaseVariant = 'presave' | 'live' | 'video';
type DemoReleaseVariant = {
  readonly title: string;
  readonly slug: string;
  readonly artworkUrl: string;
  readonly releaseDate: string;
  readonly revealDate?: string;
  readonly releaseType: string;
};

const TIMESTAMP = new Date('2026-01-01T00:00:00.000Z');
const RELEASE_VARIANT_KEYS = ['presave', 'live', 'video'] as const;
const MS_PER_DAY = 24 * 60 * 60 * 1000;
const SHOWCASE_VIEWER_LOCATION = {
  latitude: 34.0522,
  longitude: -118.2437,
} as const;
const SHOWCASE_NOW = new Date('2026-04-20T12:00:00.000Z');
const DEMO_TIM_WHITE_SHOWCASE_MODES = ['cards', 'subscribe'] as const;
const DEMO_PROFILE_ARCHETYPE_KEYS = [
  'tim',
  'mainstream',
  'sparse',
  'template',
  'ivo',
] as const;
const SUBSCRIBE_SHOWCASE_STATE_IDS = [
  'fans-opt-in',
  'subscribe-email',
  'subscribe-otp',
  'subscribe-otp-error',
  'subscribe-name',
  'subscribe-birthday',
  'subscribe-done',
] as const satisfies readonly ProfileShowcaseStateId[];
const SHOWCASE_PROFILE_SETTINGS = { showOldReleases: true } as const;
const SHOWCASE_ACTION_CARD_CLASS_NAME = 'w-full';

type DemoTimWhiteShowcaseMode = (typeof DEMO_TIM_WHITE_SHOWCASE_MODES)[number];
type DemoProfileArchetype = (typeof DEMO_PROFILE_ARCHETYPE_KEYS)[number];
type ActionCardPreviewConfig = {
  readonly dataTestId: string;
  readonly latestRelease?: ProfilePrimaryActionCardRelease | null;
  readonly featuredPlaylistFallback?: ConfirmedFeaturedPlaylistFallback | null;
  readonly tourDates: readonly TourDateViewModel[];
  readonly hasPlayableDestinations: boolean;
  readonly previewActionLabel?: string;
  readonly viewerLocation?: UserLocation | null;
  readonly resolveNearbyTour?: boolean;
};

function getReleaseVariants(
  nowMs: number
): Record<ReleaseVariant, DemoReleaseVariant> {
  return {
    presave: {
      title: HOMEPAGE_PROFILE_PREVIEW_RELEASES.presave.title,
      slug: HOMEPAGE_PROFILE_PREVIEW_RELEASES.presave.slug,
      artworkUrl: HOMEPAGE_PROFILE_PREVIEW_RELEASES.presave.artworkUrl,
      releaseDate: new Date(nowMs + 30 * MS_PER_DAY).toISOString(),
      revealDate: new Date(nowMs - 7 * MS_PER_DAY).toISOString(),
      releaseType: HOMEPAGE_PROFILE_PREVIEW_RELEASES.presave.releaseType,
    },
    live: {
      title: HOMEPAGE_PROFILE_PREVIEW_RELEASES.live.title,
      slug: HOMEPAGE_PROFILE_PREVIEW_RELEASES.live.slug,
      artworkUrl: HOMEPAGE_PROFILE_PREVIEW_RELEASES.live.artworkUrl,
      releaseDate: HOMEPAGE_PROFILE_PREVIEW_RELEASES.live.releaseDate,
      releaseType: HOMEPAGE_PROFILE_PREVIEW_RELEASES.live.releaseType,
    },
    video: {
      title: 'Never Say a Word',
      slug: 'never-say-a-word',
      artworkUrl: '/img/releases/never-say-a-word.jpg',
      releaseDate: '2025-08-15T07:00:00.000Z',
      releaseType: 'music_video',
    },
  };
}

function makeDemoRelease(base: DemoReleaseVariant): DemoRelease {
  return {
    id: `demo-${base.slug}`,
    creatorProfileId: 'demo-tim-white-profile',
    title: base.title,
    slug: base.slug,
    releaseType: base.releaseType,
    releaseDate: new Date(base.releaseDate),
    status: 'released',
    revealDate:
      'revealDate' in base ? new Date(base.revealDate as string) : null,
    deletedAt: null,
    label: null,
    upc: null,
    totalTracks: 1,
    isExplicit: false,
    genres: HOMEPAGE_PROFILE_PREVIEW_ARTIST.genres ?? null,
    targetPlaylists: null,
    copyrightLine: null,
    distributor: null,
    artworkUrl: base.artworkUrl,
    spotifyPopularity: null,
    sourceType: 'manual',
    metadata: {},
    generatedPitches: null,
    createdAt: TIMESTAMP,
    updatedAt: TIMESTAMP,
  } as DemoRelease;
}

function remapDemoSocialLinks(
  artistId: string,
  links: readonly (typeof HOMEPAGE_PROFILE_PREVIEW_SOCIAL_LINKS)[number][],
  prefix: string
) {
  return links.map(link => ({
    ...link,
    id: `${prefix}-${link.id}`,
    artist_id: artistId,
  }));
}

/**
 * The shared synthetic artist (lib/demo-artist.ts) on the full public
 * profile: Night Ferry out now, Paper Satellites coming up, real modes.
 */
function getIvoProfileFixture(releaseKey: ReleaseVariant) {
  const slug = releaseKey === 'presave' ? 'paper-satellites' : 'night-ferry';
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
        artworkUrl: release.artworkUrl,
        releaseDate: release.releaseDate,
        ...(releaseKey === 'presave' && {
          revealDate: TIMESTAMP.toISOString(),
        }),
        releaseType: release.releaseType,
      }),
      id: release.id,
      creatorProfileId: DEMO_PUBLIC_ARTIST.id,
      genres: [...release.genres],
    },
    releases: [...DEMO_ARTIST_PUBLIC_RELEASES],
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

function getDemoProfileFixture(params: {
  readonly archetype: DemoProfileArchetype;
  readonly releaseKey: ReleaseVariant;
  readonly latestRelease: DemoRelease;
  readonly nowMs: number;
}) {
  const { archetype, releaseKey, latestRelease, nowMs } = params;

  if (archetype === 'template') {
    // The homepage hero's template profile: no person, no real act. Its one
    // release is dated relative to the capture clock so it always reads as new.
    const artist = HOMEPAGE_TEMPLATE_PROFILE_ARTIST;
    return {
      artist,
      socialLinks: [...HOMEPAGE_TEMPLATE_PROFILE_SOCIAL_LINKS],
      contacts: [],
      latestRelease: {
        ...makeDemoRelease({
          ...HOMEPAGE_TEMPLATE_PROFILE_RELEASE,
          releaseDate: homepageTemplateReleaseDate(nowMs),
        }),
        id: `demo-template-${HOMEPAGE_TEMPLATE_PROFILE_RELEASE.slug}`,
        creatorProfileId: artist.id,
        genres: null,
      },
      releases: [],
      tourDates: [],
      showPayButton: false,
      showTourButton: false,
    };
  }

  if (archetype === 'ivo') {
    return getIvoProfileFixture(releaseKey);
  }

  if (archetype === 'mainstream') {
    const artist = {
      ...HOMEPAGE_PROFILE_PREVIEW_ARTIST,
      id: 'demo-mainstream-profile',
      handle: 'mayavale',
      spotify_id: 'demo-mainstream-spotify',
      name: 'Maya Vale',
      image_url: '/images/hero/tim-profile.avif',
      tagline: 'Late-night pop built for rooms that know every word.',
      settings: {
        heroRoleLabel: 'Singer / Producer',
      },
      theme: {
        profileAccent: {
          version: 1,
          primaryHex: '#6ee7b7',
          sourceUrl: '/images/hero/tim-profile.avif',
        },
      },
      spotify_url: 'https://open.spotify.com/artist/mayavale',
      apple_music_url: 'https://music.apple.com/us/artist/maya-vale/123',
      youtube_url: 'https://www.youtube.com/@mayavale',
      venmo_handle: undefined,
      genres: ['Alt Pop', 'Electronic', 'Dance'],
      career_highlights:
        'Festival main stages, late-night TV, and global radio.',
    } satisfies StaticArtistPageProps['artist'];

    return {
      artist,
      socialLinks: remapDemoSocialLinks(
        artist.id,
        HOMEPAGE_PROFILE_PREVIEW_SOCIAL_LINKS.filter(
          link => link.platform !== 'venmo'
        ),
        'mainstream'
      ),
      contacts: [...HOMEPAGE_PROFILE_PREVIEW_CONTACTS],
      latestRelease,
      releases: [...HOMEPAGE_PROFILE_PREVIEW_DRAWER_RELEASES],
      tourDates: [...HOMEPAGE_PROFILE_PREVIEW_TOUR_DATES],
      showPayButton: false,
      showTourButton: true,
    };
  }

  if (archetype === 'sparse') {
    const artist = {
      ...HOMEPAGE_PROFILE_PREVIEW_ARTIST,
      id: 'demo-sparse-profile',
      handle: 'northwindow',
      spotify_id: '',
      name: 'North Window',
      image_url: undefined,
      tagline: '',
      settings: {
        heroRoleLabel: 'Songwriter',
      },
      theme: {
        profileAccent: {
          version: 1,
          primaryHex: '#9ca3af',
          sourceUrl: '',
        },
      },
      spotify_url: undefined,
      apple_music_url: undefined,
      youtube_url: undefined,
      deezer_id: undefined,
      tidal_id: undefined,
      soundcloud_id: undefined,
      venmo_handle: undefined,
      location: null,
      hometown: null,
      active_since_year: null,
      genres: ['Singer-Songwriter'],
      career_highlights: null,
      target_playlists: null,
      is_verified: false,
      is_featured: false,
    } satisfies StaticArtistPageProps['artist'];

    return {
      artist,
      socialLinks: [],
      contacts: [],
      latestRelease: null,
      releases: [],
      tourDates: [],
      showPayButton: false,
      showTourButton: false,
    };
  }

  return {
    artist: HOMEPAGE_PROFILE_PREVIEW_ARTIST,
    socialLinks: [...HOMEPAGE_PROFILE_PREVIEW_SOCIAL_LINKS],
    contacts: [...HOMEPAGE_PROFILE_PREVIEW_CONTACTS],
    latestRelease,
    releases: [...HOMEPAGE_PROFILE_PREVIEW_DRAWER_RELEASES],
    tourDates:
      releaseKey === 'presave' ? [] : [...HOMEPAGE_PROFILE_PREVIEW_TOUR_DATES],
    showPayButton: true,
    showTourButton: true,
  };
}

function isValidRelease(value: string | null): value is ReleaseVariant {
  return RELEASE_VARIANT_KEYS.includes(value as ReleaseVariant);
}

function isDemoTimWhiteShowcaseMode(
  value: string | null
): value is DemoTimWhiteShowcaseMode {
  return DEMO_TIM_WHITE_SHOWCASE_MODES.includes(
    value as DemoTimWhiteShowcaseMode
  );
}

function isDemoProfileArchetype(
  value: string | null
): value is DemoProfileArchetype {
  return DEMO_PROFILE_ARCHETYPE_KEYS.includes(value as DemoProfileArchetype);
}

function DemoShowcaseShell({
  title,
  subtitle,
  testId,
  children,
}: Readonly<{
  title: string;
  subtitle: string;
  testId: string;
  children: React.ReactNode;
}>) {
  return (
    <DemoClientProviders>
      <div data-testid={testId}>
        <div className='min-h-screen bg-surface-0 px-5 py-8 text-white dark:text-white sm:px-6 lg:px-8'>
          <div className='mx-auto max-w-300'>
            <div className='max-w-[42rem]'>
              <p className='text-2xs font-semibold tracking-[0.14em] text-white/42 dark:text-white/42'>
                Tim White Showcase
              </p>
              <h1 className='mt-3 text-[clamp(2rem,4vw,3.2rem)] font-[630] tracking-[-0.06em] text-white dark:text-white'>
                {title}
              </h1>
              <p className='mt-3 max-w-[38rem] text-sm leading-[1.7] text-white/62 dark:text-white/62'>
                {subtitle}
              </p>
            </div>
            <div className='mt-8'>{children}</div>
          </div>
        </div>
      </div>
    </DemoClientProviders>
  );
}

function ShowcaseBoardCard({
  title,
  description,
  children,
}: Readonly<{
  title: string;
  description?: string;
  children: React.ReactNode;
}>) {
  return (
    <article className='rounded-3xl border border-white/8 bg-white/[0.03] p-4 shadow-[0_28px_84px_rgba(0,0,0,0.32)]'>
      <div className='mb-4'>
        <h2 className='text-lg font-[620] tracking-[-0.04em] text-white dark:text-white'>
          {title}
        </h2>
        {description ? (
          <p className='mt-1 text-xs leading-[1.55] text-white/56 dark:text-white/56'>
            {description}
          </p>
        ) : null}
      </div>
      <div className='rounded-3xl border border-white/8 bg-surface-1 p-3'>
        {children}
      </div>
    </article>
  );
}

function renderActionCardPreview({
  dataTestId,
  latestRelease = null,
  featuredPlaylistFallback,
  tourDates,
  hasPlayableDestinations,
  previewActionLabel,
  viewerLocation,
  resolveNearbyTour,
}: Readonly<ActionCardPreviewConfig>) {
  return (
    <ProfilePrimaryActionCard
      artist={HOMEPAGE_PROFILE_PREVIEW_ARTIST}
      latestRelease={latestRelease}
      profileSettings={SHOWCASE_PROFILE_SETTINGS}
      featuredPlaylistFallback={featuredPlaylistFallback}
      tourDates={tourDates}
      hasPlayableDestinations={hasPlayableDestinations}
      renderMode='preview'
      previewActionLabel={previewActionLabel}
      viewerLocation={viewerLocation}
      resolveNearbyTour={resolveNearbyTour}
      size='showcase'
      now={SHOWCASE_NOW}
      className={SHOWCASE_ACTION_CARD_CLASS_NAME}
      dataTestId={dataTestId}
    />
  );
}

function formatSubscribeStateLabel(
  stateId: (typeof SUBSCRIBE_SHOWCASE_STATE_IDS)[number]
) {
  return stateId
    .replace('subscribe-', '')
    .replace('fans-opt-in', 'button')
    .replaceAll('-', ' ')
    .replaceAll(/\b\w/g, match => match.toUpperCase());
}

function ActionCardShowcaseBoard() {
  const nextTourViewerLocation = {
    latitude: 40.7128,
    longitude: -74.006,
  } as const;

  const cardShowcaseItems = [
    {
      id: 'release-live',
      label: 'Latest Release',
      description:
        'Real release metadata with album art and collaborator copy.',
      card: renderActionCardPreview({
        dataTestId: 'tim-white-cards-release-live',
        latestRelease: HOMEPAGE_PROFILE_PREVIEW_RELEASES.live,
        tourDates: [],
        hasPlayableDestinations: true,
        previewActionLabel: 'Listen',
      }),
    },
    {
      id: 'release-countdown',
      label: 'Countdown',
      description: 'Future release state with the countdown card leading.',
      card: renderActionCardPreview({
        dataTestId: 'tim-white-cards-release-countdown',
        latestRelease: HOMEPAGE_PROFILE_PREVIEW_RELEASES.presave,
        tourDates: [],
        hasPlayableDestinations: true,
        previewActionLabel: 'Listen',
      }),
    },
    {
      id: 'tour-nearby',
      label: 'Nearby Tour',
      description: 'Geo-aware nearby date when there is no release to feature.',
      card: renderActionCardPreview({
        dataTestId: 'tim-white-cards-tour-nearby',
        tourDates: HOMEPAGE_PROFILE_PREVIEW_TOUR_DATES,
        hasPlayableDestinations: false,
        viewerLocation: SHOWCASE_VIEWER_LOCATION,
      }),
    },
    {
      id: 'tour-next',
      label: 'Next Tour',
      description:
        'Fallback upcoming date when the viewer is not near a venue.',
      card: renderActionCardPreview({
        dataTestId: 'tim-white-cards-tour-next',
        tourDates: HOMEPAGE_PROFILE_PREVIEW_TOUR_DATES,
        hasPlayableDestinations: false,
        viewerLocation: nextTourViewerLocation,
        resolveNearbyTour: false,
      }),
    },
    {
      id: 'playlist-fallback',
      label: 'Playlist Fallback',
      description: 'Real playlist fallback when there is no release or tour.',
      card: renderActionCardPreview({
        dataTestId: 'tim-white-cards-playlist-fallback',
        featuredPlaylistFallback: HOMEPAGE_PROFILE_PREVIEW_PLAYLIST_FALLBACK,
        tourDates: [],
        hasPlayableDestinations: false,
      }),
    },
  ] as const;

  return (
    <DemoShowcaseShell
      testId='demo-showcase-tim-white-profile-cards'
      title='Primary Action Card States'
      subtitle='These are the exact Tim White card states the live profile and the marketing proof now share.'
    >
      <div className='grid gap-4 md:grid-cols-2 xl:grid-cols-3'>
        {cardShowcaseItems.map(item => (
          <ShowcaseBoardCard
            key={item.id}
            title={item.label}
            description={item.description}
          >
            {item.card}
          </ShowcaseBoardCard>
        ))}
      </div>
    </DemoShowcaseShell>
  );
}

function SubscribeShowcaseBoard() {
  return (
    <DemoShowcaseShell
      testId='demo-showcase-tim-white-profile-subscribe'
      title='Inline Notifications Flow'
      subtitle='Each step keeps the same footprint so the subscribe flow can be reviewed without layout shift.'
    >
      <div className='grid gap-4 md:grid-cols-2 xl:grid-cols-3'>
        {SUBSCRIBE_SHOWCASE_STATE_IDS.map(stateId => (
          <ShowcaseBoardCard
            key={stateId}
            title={formatSubscribeStateLabel(stateId)}
          >
            <div className='flex items-center justify-center'>
              <HomeProfileShowcase
                stateId={stateId}
                presentation='full-phone'
                compact
                hideJovieBranding
                hideMoreMenu
                className='scale-90 origin-top'
              />
            </div>
          </ShowcaseBoardCard>
        ))}
      </div>
    </DemoShowcaseShell>
  );
}

function SingleStatePhonePreview({
  stateId,
  referenceImageSrc,
}: Readonly<{
  stateId: ProfileShowcaseStateId;
  referenceImageSrc?: string;
}>) {
  return (
    <DemoShowcaseShell
      testId='demo-showcase-tim-white-profile-state'
      title='Single Profile State'
      subtitle='Use the state query param to pin one Tim White profile state for screenshots or focused review.'
    >
      <div className='flex items-center justify-center'>
        <HomeProfileShowcase
          stateId={stateId}
          presentation='full-phone'
          hideJovieBranding
          hideMoreMenu
          phoneClassName='[--homepage-phone-frame-width:24rem]'
          referenceImageSrc={referenceImageSrc}
        />
      </div>
    </DemoShowcaseShell>
  );
}

function DrawerPhonePreview({
  stateId,
}: Readonly<{ stateId: 'more-menu' | 'share' }>) {
  const state = HOMEPAGE_PROFILE_SHOWCASE_STATES[stateId];
  const profileAccentStyle = buildProfileAccentCssVars(
    readProfileAccentTheme(HOMEPAGE_PROFILE_PREVIEW_ARTIST.theme)
  );

  return (
    <DemoClientProviders>
      <DemoShowcaseShell
        testId='demo-showcase-tim-white-profile-state'
        title='Single Profile State'
        subtitle='Use the state query param to pin one Tim White profile state for screenshots or focused review.'
      >
        <div className='flex items-center justify-center'>
          <HomePhoneFrame className='homepage-showcase-phone-frame [--homepage-phone-frame-width:24rem]'>
            <div
              className='homepage-showcase-surface relative h-full w-full bg-black/96'
              style={profileAccentStyle}
            >
              <ProfileCompactSurface
                dataTestId='homepage-profile-preview'
                renderMode='interactive'
                presentation='embedded'
                artist={HOMEPAGE_PROFILE_PREVIEW_ARTIST}
                socialLinks={[...HOMEPAGE_PROFILE_PREVIEW_SOCIAL_LINKS]}
                contacts={[...HOMEPAGE_PROFILE_PREVIEW_CONTACTS]}
                latestRelease={HOMEPAGE_PROFILE_PREVIEW_RELEASES.live}
                profileSettings={{ showOldReleases: true }}
                genres={HOMEPAGE_PROFILE_PREVIEW_ARTIST.genres ?? []}
                photoDownloadSizes={[]}
                pressPhotos={[]}
                allowPhotoDownloads={false}
                tourDates={[...HOMEPAGE_PROFILE_PREVIEW_TOUR_DATES]}
                releases={[...HOMEPAGE_PROFILE_PREVIEW_DRAWER_RELEASES]}
                showSubscriptionConfirmedBanner={
                  state.showSubscriptionConfirmedBanner
                }
                drawerOpen
                drawerView={state.drawerView ?? 'menu'}
                activeMode='profile'
                onDrawerOpenChange={() => {}}
                onDrawerViewChange={() => {}}
                onModeSelect={() => {}}
                onBack={() => {}}
                onOpenMenu={() => {}}
                onPlayClick={() => {}}
                onShare={() => {}}
                profileHref={`/${HOMEPAGE_PROFILE_PREVIEW_ARTIST.handle}`}
                isSubscribed={false}
                onTogglePref={() => {}}
                onUnsubscribe={() => {}}
                onManageNotifications={() => {}}
                onRegisterReveal={() => {}}
                onRevealNotifications={() => {}}
                previewNotificationsState={state.notifications}
                previewReleaseActionLabel={state.releaseActionLabel}
                hideJovieBranding
                hideMoreMenu
              />
            </div>
          </HomePhoneFrame>
        </div>
      </DemoShowcaseShell>
    </DemoClientProviders>
  );
}

export function DemoTimWhiteProfileSurface() {
  const searchParams = useSearchParams();
  const modeParam = searchParams.get('mode');
  const releaseParam = searchParams.get('release');
  const captureMode = searchParams.get('capture');
  const showcaseParam = searchParams.get('showcase');
  const stateParam = searchParams.get('state');
  const archetypeParam = searchParams.get('archetype');

  const mode: ProfileMode = isProfileMode(modeParam) ? modeParam : 'profile';
  const releaseKey: ReleaseVariant = isValidRelease(releaseParam)
    ? releaseParam
    : 'live';
  const showcaseMode = isDemoTimWhiteShowcaseMode(showcaseParam)
    ? showcaseParam
    : null;
  const archetype = isDemoProfileArchetype(archetypeParam)
    ? archetypeParam
    : 'tim';
  const showcaseState = isProfileShowcaseStateId(stateParam)
    ? stateParam
    : null;
  const nowMs = useMemo(() => Date.now(), []);
  const releaseVariants = useMemo(() => getReleaseVariants(nowMs), [nowMs]);
  const latestRelease = makeDemoRelease(releaseVariants[releaseKey]);
  const fixture = getDemoProfileFixture({
    archetype,
    releaseKey,
    latestRelease,
    nowMs,
  });
  const seededPressPhotos =
    captureMode === 'press-assets' ? [...DEMO_PRESS_PHOTOS] : [];

  if (captureMode === 'press-assets') {
    return (
      <DemoClientProviders>
        <div data-testid='demo-showcase-tim-white-profile'>
          <div className='flex min-h-screen items-center justify-center bg-surface-0 px-5 py-10'>
            <div
              className='w-full max-w-90 rounded-3xl border border-white/8 bg-surface-1 p-4 shadow-[0_32px_100px_rgba(0,0,0,0.46)]'
              data-testid='demo-press-assets-capture'
            >
              <div className='rounded-3xl border border-white/8 bg-white/[0.04] p-4'>
                <div className='flex items-start justify-between gap-3'>
                  <div>
                    <p className='text-xs font-semibold text-white/50 dark:text-white/50'>
                      About
                    </p>
                    <h2 className='mt-1 text-xl font-semibold tracking-[-0.03em] text-white dark:text-white'>
                      Share Press Photos
                    </h2>
                  </div>
                  <div className='rounded-2xl border border-white/8 bg-surface-0 p-2 shadow-[0_12px_40px_rgba(0,0,0,0.35)]'>
                    <div className='rounded-xl bg-white/[0.04] px-3 py-2 text-xs font-semibold text-white dark:text-white'>
                      Download press photos
                    </div>
                  </div>
                </div>

                <div className='mt-4 grid grid-cols-2 gap-3'>
                  {DEMO_PRESS_PHOTOS.slice(0, 2).map(photo => (
                    <div
                      key={photo.id}
                      className='overflow-hidden rounded-2xl bg-white/[0.04]'
                    >
                      <div className='relative aspect-[4/5]'>
                        <Image
                          src={photo.mediumUrl}
                          alt={photo.originalFilename}
                          fill
                          sizes='160px'
                          className='object-cover'
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </DemoClientProviders>
    );
  }

  if (showcaseMode === 'cards') {
    return <ActionCardShowcaseBoard />;
  }

  if (showcaseMode === 'subscribe') {
    return <SubscribeShowcaseBoard />;
  }

  if (showcaseState) {
    if (showcaseState === 'more-menu' || showcaseState === 'share') {
      return <DrawerPhonePreview stateId={showcaseState} />;
    }

    return (
      <SingleStatePhonePreview
        stateId={showcaseState}
        referenceImageSrc={
          captureMode === 'reference' && showcaseState === 'mock-home'
            ? '/images/mock-profile/tim-white-mock-home-full.png'
            : undefined
        }
      />
    );
  }

  // Homepage hero crop: the top of the template profile (identity, links,
  // and the featured release) without the empty run above the tab bar.
  const heroCrop = archetype === 'template' && captureMode === 'hero';

  return (
    <DemoClientProviders>
      <div
        data-testid='demo-showcase-tim-white-profile'
        className={heroCrop ? 'relative' : undefined}
      >
        {heroCrop ? (
          <div
            aria-hidden='true'
            data-testid='demo-template-hero-capture'
            className='pointer-events-none absolute inset-x-0 top-0 z-30 h-158'
          />
        ) : null}
        <StaticArtistPage
          presentation={
            searchParams.get('presentation') === 'compact-preview'
              ? 'compact-preview'
              : 'full-public'
          }
          mode={mode}
          artist={fixture.artist}
          subtitle='Official artist profile'
          socialLinks={fixture.socialLinks}
          contacts={fixture.contacts}
          pressPhotos={seededPressPhotos}
          allowPhotoDownloads={captureMode === 'press-assets'}
          tourDates={fixture.tourDates}
          latestRelease={fixture.latestRelease}
          genres={fixture.artist.genres}
          showBackButton={false}
          showFooter
          showPayButton={fixture.showPayButton}
          showTourButton={fixture.showTourButton}
          showSubscriptionConfirmedBanner={false}
          profileSettings={SHOWCASE_PROFILE_SETTINGS}
          releases={fixture.releases}
          hideJovieBranding
          hideMoreMenu
        />
      </div>
    </DemoClientProviders>
  );
}
