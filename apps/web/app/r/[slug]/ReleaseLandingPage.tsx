'use client';
import { PROFILE_DRAWER_MENU_ITEM_CLASS } from '@/features/profile/profile-drawer-classes';

/**
 * ReleaseLandingPage Component
 *
 * Uses the same visual shell as artist profiles: full-width artwork hero,
 * menu button top-right, streaming platform buttons below.
 */

import { PlainButton } from '@jovie/ui';
import { Download, Share2, Sparkles, UserPlus, Users } from 'lucide-react';
import Link from 'next/link';
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  ViewTransition,
} from 'react';
import type { SmartLinkCreditGroup } from '@/app/[username]/[slug]/_lib/data';
import { Icon } from '@/components/atoms/Icon';
import { CreditList } from '@/components/molecules/CreditList';
import { APP_ROUTES } from '@/constants/routes';
import {
  buildVerifiedProfileClaimHref,
  VERIFIED_PROFILE_CLAIM_SUPPORT,
} from '@/data/marketingCtaIntents';
import { ProfileDrawerShell } from '@/features/profile/ProfileDrawerShell';
import {
  AlbumArtworkContextMenu,
  buildArtworkSizes,
} from '@/features/release/AlbumArtworkContextMenu';
import { MusicServiceDial } from '@/features/release/MusicServiceDial';
import { ReleaseAlerts } from '@/features/release/ReleaseAlerts';
import { ReleaseCreditsDrawer } from '@/features/release/ReleaseCreditsDrawer';
import { rememberListen } from '@/features/release/release-listen-memory';
import { buildSmartLinkReportHref } from '@/features/release/SmartLinkPagePrimitives';
import {
  SMART_LINK_HERO_TITLE_CLASS,
  SMART_LINK_MENU_ICON_CLASS,
  SmartLinkShell,
} from '@/features/release/SmartLinkShell';
import { PublicShareActionList } from '@/features/share/PublicShareMenu';
import { Mark } from '@/lib/brand/primitives';
import type { ProviderKey } from '@/lib/discography/types';
import {
  type StorefrontProvider as Provider,
  useStorefrontProviders,
} from '@/lib/discography/useStorefrontProviders';
import { viaJovieHref } from '@/lib/growth/loop-links';
import {
  artistTitleTransitionName,
  releaseCoverTransitionName,
  releaseTitleTransitionName,
} from '@/lib/motion/view-transition-names';
import { canonicalizeReleaseArtistHandle } from '@/lib/profile/opaque-internal-profile-handle';
import {
  type SmartLinkTracking,
  trackSmartLinkTap,
} from '@/lib/tracking/smart-link-tap';
import {
  appendUTMParamsToUrl,
  type PartialUTMParams,
  SMART_LINK_DEFAULT_UTM_PARAMS,
} from '@/lib/utm';
import type { Artist } from '@/types/db';
import { type AlbumDetails, AlbumSleeve } from './AlbumSleeve';
import {
  resolveReleaseUtmParams,
  useReleaseShare,
} from './release-landing-share';
import './ReleaseLandingPage.surface.css';

export interface FeaturedArtist {
  readonly name: string;
  readonly handle: string | null;
}

interface ReleaseLandingPageProps
  extends Readonly<{
    readonly release: {
      readonly album?: AlbumDetails;
      readonly title: string;
      readonly artworkUrl: string | null;
      readonly releaseDate: string | null;
    };
    readonly artist: {
      readonly name: string;
      readonly handle: string | null;
      readonly avatarUrl: string | null;
    };
    readonly primaryArtists?: readonly FeaturedArtist[];
    readonly featuredArtists?: readonly FeaturedArtist[];
    readonly providers: Provider[];
    readonly credits?: SmartLinkCreditGroup[];
    readonly artworkSizes?: Record<string, string> | null;
    readonly allowDownloads?: boolean;
    readonly soundsUrl?: string | null;
    readonly tracking?: SmartLinkTracking;
    readonly utmParams?: PartialUTMParams;
    readonly parentRelease?: {
      readonly title: string;
      readonly url: string;
    } | null;
    readonly claimMenuHref?: string;
    readonly claimBanner?: {
      readonly linkCode?: string;
      readonly profileId: string;
      readonly username: string;
      /** Defaults to the verified `/{handle}/claim` path, never bare signup. */
      readonly claimHref?: string;
    } | null;
    /** URL to the promo download gate page, shown when promo files exist */
    readonly downloadUrl?: string | null;
    readonly initialMenuOpen?: boolean;
    /**
     * The artist a fan can get alerts from. Required so no route forgets it:
     * pass null only for an unclaimed artist or music that isn't out.
     */
    readonly alertsArtist: Artist | null;
  }> {}

function SmartLinkClaimBanner({
  profileId,
  linkCode,
  username,
  claimHref,
}: Readonly<NonNullable<ReleaseLandingPageProps['claimBanner']>>) {
  const dismissalKey = useMemo(
    () => `smartlink:claim-banner:dismissed:${linkCode ?? profileId}`,
    [linkCode, profileId]
  );
  const [isDismissed, setIsDismissed] = useState(false);

  useEffect(() => {
    try {
      setIsDismissed(globalThis.localStorage?.getItem(dismissalKey) === '1');
    } catch {
      setIsDismissed(false);
    }
  }, [dismissalKey]);

  const handleDismiss = useCallback(() => {
    try {
      globalThis.localStorage?.setItem(dismissalKey, '1');
    } catch {
      // Storage may be unavailable in private/sandboxed browsing contexts.
    }
    setIsDismissed(true);
  }, [dismissalKey]);

  if (isDismissed) return null;

  return (
    <div
      className='rounded-2xl bg-surface-1 p-3 text-left ring-1 ring-inset ring-on-media/10 backdrop-blur-sm'
      data-testid='smartlink-claim-banner'
    >
      <div className='flex items-start justify-between gap-3'>
        <div>
          <p className='text-foreground text-xs font-medium'>
            Is this your music?
          </p>
          <p className='text-muted-foreground mt-1 text-2xs leading-relaxed'>
            {VERIFIED_PROFILE_CLAIM_SUPPORT}
          </p>
          <Link
            href={claimHref ?? buildVerifiedProfileClaimHref(username)}
            className='text-foreground/90 hover:text-foreground relative mt-2 inline-flex items-center gap-1 rounded-sm text-2xs font-semibold transition-colors focus-ring-themed before:absolute before:left-1/2 before:top-1/2 before:h-11 before:min-w-11 before:w-full before:-translate-x-1/2 before:-translate-y-1/2 before:content-empty'
          >
            Claim profile
            <Icon name='ArrowRight' className='h-3 w-3' aria-hidden='true' />
          </Link>
        </div>
        <PlainButton
          onClick={handleDismiss}
          className='release-landing-dismiss relative inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md focus-ring-themed before:absolute before:left-1/2 before:top-1/2 before:h-11 before:w-11 before:-translate-x-1/2 before:-translate-y-1/2 before:content-empty'
          aria-label='Dismiss Claim Profile Banner'
        >
          <Icon name='X' className='h-3.5 w-3.5' aria-hidden='true' />
        </PlainButton>
      </div>
    </div>
  );
}

function SmartLinkCreditName({
  name,
  handle,
  ownerHandle,
  ownerName,
}: Readonly<{
  name: string;
  handle: string | null;
  ownerHandle: string | null;
  ownerName: string;
}>) {
  const hrefHandle = canonicalizeReleaseArtistHandle({
    handle,
    name,
    ownerHandle,
    ownerName,
  });
  if (hrefHandle) {
    return (
      <Link
        href={`/${hrefHandle}`}
        className='text-on-media/70 transition-colors hover:text-on-media/90'
      >
        {name}
      </Link>
    );
  }

  return <span className='text-on-media/70'>{name}</span>;
}

function creditHandlesByName(artists: readonly FeaturedArtist[]) {
  const handles = new Map<string, string | null>();
  for (const artist of artists) {
    const name = artist.name.trim();
    if (name && !handles.has(name)) handles.set(name, artist.handle ?? null);
  }
  return handles;
}

function SmartLinkArtistLine({
  artist,
  primaryArtists,
  featuredArtists,
}: Readonly<{
  artist: { name: string; handle: string | null };
  primaryArtists?: readonly FeaturedArtist[];
  featuredArtists?: readonly FeaturedArtist[];
}>) {
  const hasFeatured = featuredArtists && featuredArtists.length > 0;
  const bylineArtists =
    primaryArtists && primaryArtists.length > 0 ? primaryArtists : [artist];
  const bylineHandleByName = creditHandlesByName(bylineArtists);
  const featuredHandleByName = creditHandlesByName(featuredArtists ?? []);

  return (
    <p
      className='mt-1 text-sm font-book [text-shadow:0_1px_8px_rgba(0,0,0,0.3)]'
      data-testid='smart-link-artist-byline'
    >
      <CreditList
        names={bylineArtists.map(entry => entry.name)}
        renderName={name => (
          <SmartLinkCreditName
            name={name}
            handle={bylineHandleByName.get(name) ?? null}
            ownerHandle={artist.handle}
            ownerName={artist.name}
          />
        )}
        literalClassName='text-on-media/70'
      />
      {hasFeatured ? (
        <>
          <span className='text-on-media/70'> feat. </span>
          <CreditList
            names={featuredArtists.map(entry => entry.name)}
            renderName={name => (
              <SmartLinkCreditName
                name={name}
                handle={featuredHandleByName.get(name) ?? null}
                ownerHandle={artist.handle}
                ownerName={artist.name}
              />
            )}
            literalClassName='text-on-media/70'
          />
        </>
      ) : null}
    </p>
  );
}
export function ReleaseLandingPage({
  release,
  artist,
  primaryArtists,
  featuredArtists,
  providers,
  credits,
  artworkSizes,
  allowDownloads = false,
  soundsUrl,
  tracking,
  utmParams = SMART_LINK_DEFAULT_UTM_PARAMS,
  parentRelease = null,
  claimMenuHref,
  claimBanner = null,
  downloadUrl = null,
  initialMenuOpen = false,
  alertsArtist,
}: Readonly<ReleaseLandingPageProps>) {
  const [menuOpen, setMenuOpen] = useState(initialMenuOpen);
  const [shareOpen, setShareOpen] = useState(false);
  const [creditsOpen, setCreditsOpen] = useState(false);

  useEffect(() => {
    setMenuOpen(initialMenuOpen);
  }, [initialMenuOpen]);

  const clickableProviders = useStorefrontProviders(providers);
  const resolvedUtmParams = useMemo(
    () => resolveReleaseUtmParams(utmParams),
    [utmParams]
  );
  const sizes = buildArtworkSizes(artworkSizes, release.artworkUrl);
  const hasCredits = credits?.some(group => group.entries.length > 0);
  const { reportAt, shareContext } = useReleaseShare({
    release,
    artist,
    primaryArtists,
    parentRelease,
    smartLinkSlug: tracking?.smartLinkSlug,
  });
  const handleProviderClick = useCallback(
    (providerKey: ProviderKey) => {
      rememberListen();
      trackSmartLinkTap(artist.handle, tracking, providerKey, 'link');
    },
    [artist.handle, tracking]
  );

  return (
    <SmartLinkShell
      centeredRelease
      showMenuButton={false}
      showBrandMark={false}
      artworkUrl={release.artworkUrl}
      artworkAlt={`${release.title} artwork`}
      compactWhenShort={Boolean(alertsArtist)}
      returnHref={artist.handle ? `/${artist.handle}` : null}
      returnLabel={`Back to ${artist.name}`}
      artworkViewTransitionName={
        tracking?.smartLinkSlug
          ? releaseCoverTransitionName(tracking.smartLinkSlug)
          : undefined
      }
      artworkWrapper={
        allowDownloads
          ? img => (
              <AlbumArtworkContextMenu
                title={release.title}
                sizes={sizes}
                allowDownloads={allowDownloads}
              >
                <div className='relative h-full w-full'>{img}</div>
              </AlbumArtworkContextMenu>
            )
          : undefined
      }
      heroMeta={
        <div className='min-w-0'>
          {tracking?.smartLinkSlug ? (
            <ViewTransition
              name={releaseTitleTransitionName(tracking.smartLinkSlug)}
              share='jovie-morph'
              default='none'
            >
              <h1 className={SMART_LINK_HERO_TITLE_CLASS}>{release.title}</h1>
            </ViewTransition>
          ) : (
            <h1 className={SMART_LINK_HERO_TITLE_CLASS}>{release.title}</h1>
          )}
          {artist.handle ? (
            <ViewTransition
              name={artistTitleTransitionName(artist.handle)}
              share='jovie-morph'
              default='none'
            >
              <SmartLinkArtistLine
                artist={artist}
                primaryArtists={primaryArtists}
                featuredArtists={featuredArtists}
              />
            </ViewTransition>
          ) : (
            <SmartLinkArtistLine
              artist={artist}
              primaryArtists={primaryArtists}
              featuredArtists={featuredArtists}
            />
          )}
          {release.album && (
            <AlbumSleeve
              album={release.album}
              href={
                artist.handle && tracking?.smartLinkSlug
                  ? `/${artist.handle}/${tracking.smartLinkSlug}`
                  : undefined
              }
            />
          )}
        </div>
      }
    >
      <div className='release-actions'>
        {parentRelease ? (
          <p className='sr-only'>From {parentRelease.title}.</p>
        ) : null}
        <div>
          {claimBanner && <SmartLinkClaimBanner {...claimBanner} />}

          {clickableProviders.length > 0 && (
            <MusicServiceDial
              providers={clickableProviders}
              utmParams={resolvedUtmParams}
              onStream={handleProviderClick}
            />
          )}
          {clickableProviders.length === 1 && (
            <p className='release-destination'>
              Opens in {clickableProviders[0].label}
            </p>
          )}

          {clickableProviders.length === 0 && (
            <div
              className='px-1 py-6 text-center'
              data-testid='smartlink-empty-dial'
            >
              <p className='text-sm text-muted-foreground'>
                No streaming links available yet.
              </p>
              <div className='mt-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-sm'>
                {downloadUrl ? (
                  <Link
                    href={appendUTMParamsToUrl(downloadUrl, resolvedUtmParams)}
                    className='text-primary-token underline-offset-2 hover:underline focus-ring-themed'
                  >
                    Download files
                  </Link>
                ) : null}
                {artist.handle ? (
                  <Link
                    href={`/${artist.handle}`}
                    className='text-secondary-token underline-offset-2 hover:underline focus-ring-themed'
                  >
                    Visit artist profile
                  </Link>
                ) : null}
                <PlainButton
                  onClick={() => setShareOpen(true)}
                  aria-haspopup='dialog'
                  className='release-landing-text-action text-secondary-token underline-offset-2 focus-ring-themed'
                >
                  Share release
                </PlainButton>
              </div>
            </div>
          )}

          {alertsArtist ? (
            <ReleaseAlerts
              artist={alertsArtist}
              releaseId={tracking?.contentId}
            />
          ) : null}
        </div>
      </div>
      <footer className='release-footer'>
        <PlainButton
          aria-label='Menu'
          aria-haspopup='dialog'
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen(true)}
          className='inline-flex h-11 items-center gap-2 focus-ring-themed'
        >
          <Mark size={16} /> Powered by Jovie
        </PlainButton>
        <Link
          className='inline-flex h-11 items-center focus-ring-themed'
          href={APP_ROUTES.LEGAL_PRIVACY}
        >
          Privacy
        </Link>
      </footer>

      {/* Menu drawer */}
      <ProfileDrawerShell
        open={menuOpen}
        onOpenChange={setMenuOpen}
        title='Menu'
        dataTestId='release-landing-menu-drawer'
      >
        <div className='flex flex-col'>
          <PlainButton
            className={PROFILE_DRAWER_MENU_ITEM_CLASS}
            onClick={() => {
              setMenuOpen(false);
              setShareOpen(true);
            }}
          >
            <Share2 className={SMART_LINK_MENU_ICON_CLASS} />
            Share
          </PlainButton>
          {claimMenuHref ? (
            <Link
              href={claimMenuHref}
              className={PROFILE_DRAWER_MENU_ITEM_CLASS}
              onClick={() => setMenuOpen(false)}
            >
              <UserPlus className={SMART_LINK_MENU_ICON_CLASS} />
              Claim this page
            </Link>
          ) : null}
          {hasCredits ? (
            <PlainButton
              className={PROFILE_DRAWER_MENU_ITEM_CLASS}
              onClick={() => {
                setMenuOpen(false);
                setCreditsOpen(true);
              }}
            >
              <Users className={SMART_LINK_MENU_ICON_CLASS} />
              Credits
            </PlainButton>
          ) : null}
          {downloadUrl ? (
            <Link
              href={appendUTMParamsToUrl(downloadUrl, resolvedUtmParams)}
              className={PROFILE_DRAWER_MENU_ITEM_CLASS}
              onClick={() => setMenuOpen(false)}
            >
              <Download className={SMART_LINK_MENU_ICON_CLASS} />
              Download
            </Link>
          ) : null}
          {soundsUrl ? (
            <Link
              href={appendUTMParamsToUrl(soundsUrl, resolvedUtmParams)}
              className={PROFILE_DRAWER_MENU_ITEM_CLASS}
              onClick={() => setMenuOpen(false)}
            >
              <Sparkles className={SMART_LINK_MENU_ICON_CLASS} />
              Use This Sound
            </Link>
          ) : null}
          {artist.handle && (
            <Link
              className={PROFILE_DRAWER_MENU_ITEM_CLASS}
              href={`/${artist.handle}`}
            >
              {artist.name}’s Page
            </Link>
          )}
          <Link
            className={PROFILE_DRAWER_MENU_ITEM_CLASS}
            href={viaJovieHref('footer', APP_ROUTES.START)}
          >
            Get Your Own Page
          </Link>
          <Link
            className={PROFILE_DRAWER_MENU_ITEM_CLASS}
            href={buildSmartLinkReportHref(
              tracking?.smartLinkSlug ? reportAt : null
            )}
          >
            Report
          </Link>
        </div>
      </ProfileDrawerShell>

      <ProfileDrawerShell
        open={shareOpen}
        onOpenChange={setShareOpen}
        title='Share'
        subtitle='Share this release'
      >
        <PublicShareActionList
          context={shareContext}
          onActionComplete={() => setShareOpen(false)}
        />
      </ProfileDrawerShell>

      {/* Credits drawer */}
      <ReleaseCreditsDrawer
        open={creditsOpen}
        onOpenChange={setCreditsOpen}
        credits={credits}
      />
    </SmartLinkShell>
  );
}
