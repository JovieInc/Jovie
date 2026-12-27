'use client';
import { PROFILE_DRAWER_MENU_ITEM_CLASS } from '@/features/profile/profile-drawer-classes';

/**
 * SoundsLandingPage Component
 *
 * A public-facing landing page for the "Use this sound" feature.
 * Uses SmartLinkShell for the shared profile card layout.
 */

import { Headphones, Share2 } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { VIDEO_LOGO_CONFIG } from '@/components/atoms/DspLogo';
import { ProfileDrawerShell } from '@/features/profile/ProfileDrawerShell';
import { SmartLinkPoweredByFooter } from '@/features/release/SmartLinkPagePrimitives';
import { SmartLinkProviderButton } from '@/features/release/SmartLinkProviderButton';
import {
  SMART_LINK_HERO_ARTIST_CLASS,
  SMART_LINK_HERO_TITLE_CLASS,
  SMART_LINK_MENU_ICON_CLASS,
  SmartLinkShell,
} from '@/features/release/SmartLinkShell';
import { PublicShareActionList } from '@/features/share/PublicShareMenu';
import type { VideoProviderKey } from '@/lib/discography/types';
import { buildReleaseShareContext } from '@/lib/share/context';
import { postJsonBeacon } from '@/lib/tracking/json-beacon';
import {
  appendUTMParamsToUrl,
  extractUTMParams,
  type PartialUTMParams,
} from '@/lib/utm';

export interface VideoProvider {
  key: VideoProviderKey;
  label: string;
  cta: string;
  accent: string;
  url: string;
}

interface SoundsLandingPageProps {
  readonly release: {
    readonly title: string;
    readonly artworkUrl: string | null;
  };
  readonly artist: {
    readonly name: string;
    readonly handle: string | null;
  };
  readonly videoProviders: VideoProvider[];
  readonly smartLinkPath: string;
  readonly utmParams?: PartialUTMParams;
  readonly tracking?: {
    readonly contentType: 'release' | 'track';
    readonly contentId: string;
    readonly smartLinkSlug?: string | null;
  };
}

export function SoundsLandingPage({
  release,
  artist,
  videoProviders,
  smartLinkPath,
  utmParams = {},
  tracking,
}: Readonly<SoundsLandingPageProps>) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const resolvedUtmParams = useMemo(() => {
    if (globalThis.window === undefined) {
      return utmParams;
    }

    const currentUtmParams = extractUTMParams(
      new URLSearchParams(globalThis.location.search)
    );

    return Object.keys(currentUtmParams).length > 0
      ? currentUtmParams
      : utmParams;
  }, [utmParams]);

  const handleProviderClick = useCallback(
    (providerKey: VideoProviderKey) => {
      if (!artist.handle || !tracking?.contentId || !tracking?.contentType)
        return;
      postJsonBeacon(
        '/api/track',
        {
          handle: artist.handle,
          linkType: 'listen',
          target: providerKey,
          source: 'sounds',
          context: {
            contentType: tracking.contentType,
            contentId: tracking.contentId,
            provider: providerKey,
            smartLinkSlug: tracking.smartLinkSlug ?? undefined,
          },
        },
        () => {}
      );
    },
    [artist.handle, tracking]
  );

  useEffect(() => {
    if (!artist.handle || !tracking?.contentId || !tracking?.contentType) {
      return;
    }

    postJsonBeacon(
      '/api/track',
      {
        handle: artist.handle,
        linkType: 'listen',
        target: 'sounds_page',
        source: 'sounds',
        context: {
          contentType: tracking.contentType,
          contentId: tracking.contentId,
          smartLinkSlug: tracking.smartLinkSlug ?? undefined,
        },
      },
      () => {}
    );
  }, [artist.handle, tracking]);

  const shareContext = useMemo(() => {
    const slug = smartLinkPath.split('/').at(-1) ?? 'release';
    return buildReleaseShareContext({
      username: artist.handle ?? 'r',
      slug,
      title: release.title,
      artistName: artist.name,
      artworkUrl: release.artworkUrl,
      pathname: artist.handle
        ? `/${artist.handle}/${slug}/sounds`
        : smartLinkPath,
      storyQueryParams: artist.handle
        ? undefined
        : {
            slug,
            title: release.title,
            artistName: artist.name,
            pathname: smartLinkPath,
            artworkUrl: release.artworkUrl,
          },
    });
  }, [
    artist.handle,
    artist.name,
    release.artworkUrl,
    release.title,
    smartLinkPath,
  ]);

  return (
    <SmartLinkShell
      artworkUrl={release.artworkUrl}
      artworkAlt={`${release.title} artwork`}
      onMenuOpen={() => setMenuOpen(true)}
      returnHref={artist.handle ? `/${artist.handle}` : null}
      returnLabel={`Back to ${artist.name}`}
      heroMeta={
        <div>
          <h1 className={SMART_LINK_HERO_TITLE_CLASS}>{release.title}</h1>
          {artist.handle ? (
            <Link
              href={`/${artist.handle}`}
              className={SMART_LINK_HERO_ARTIST_CLASS}
            >
              {artist.name}
            </Link>
          ) : (
            <p className={SMART_LINK_HERO_ARTIST_CLASS}>{artist.name}</p>
          )}
        </div>
      }
    >
      {/* Content — video platform buttons (scrollable) */}
      <div className='relative z-10 flex min-h-0 flex-1 flex-col px-5 pt-3'>
        <div className='min-h-0 flex-1 overflow-y-auto overscroll-contain scrollbar-hide'>
          <div className='space-y-2'>
            {videoProviders.map(provider => {
              const logoConfig = VIDEO_LOGO_CONFIG[provider.key];
              return (
                <SmartLinkProviderButton
                  key={provider.key}
                  href={appendUTMParamsToUrl(provider.url, resolvedUtmParams)}
                  onClick={() => handleProviderClick(provider.key)}
                  label={logoConfig?.name ?? provider.label}
                  iconPath={logoConfig?.iconPath}
                  iconColor={logoConfig?.color}
                />
              );
            })}
          </div>
        </div>

        <div className='shrink-0 pb-[max(env(safe-area-inset-bottom),8px)]'>
          <SmartLinkPoweredByFooter reportTarget={smartLinkPath} />
        </div>
      </div>
      {/* Menu drawer */}
      <ProfileDrawerShell
        open={menuOpen}
        onOpenChange={setMenuOpen}
        title='Menu'
      >
        <div className='flex flex-col'>
          <button
            type='button'
            className={PROFILE_DRAWER_MENU_ITEM_CLASS}
            onClick={() => {
              setMenuOpen(false);
              setShareOpen(true);
            }}
          >
            <Share2 className={SMART_LINK_MENU_ICON_CLASS} />
            Share
          </button>
          <Link
            href={appendUTMParamsToUrl(smartLinkPath, resolvedUtmParams)}
            className={PROFILE_DRAWER_MENU_ITEM_CLASS}
            onClick={() => setMenuOpen(false)}
          >
            <Headphones className={SMART_LINK_MENU_ICON_CLASS} />
            Listen
          </Link>
        </div>
      </ProfileDrawerShell>
      <ProfileDrawerShell
        open={shareOpen}
        onOpenChange={setShareOpen}
        title='Share'
        subtitle='Share this page'
      >
        <PublicShareActionList
          context={shareContext}
          onActionComplete={() => setShareOpen(false)}
        />
      </ProfileDrawerShell>
    </SmartLinkShell>
  );
}
