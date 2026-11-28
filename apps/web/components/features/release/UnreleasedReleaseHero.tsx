// @coverage-via apps/web/tests/unit/release/release-artist-link.test.tsx
'use client';

/**
 * UnreleasedReleaseHero Component
 *
 * Uses SmartLinkShell for the visual shell: full-width artwork hero,
 * menu button top-right, content area below with notification signup.
 */

import { PlainButton } from '@jovie/ui';
import { Share2 } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState, ViewTransition } from 'react';
import { ProfileDrawerShell } from '@/features/profile/ProfileDrawerShell';
import { SmartLinkPoweredByFooter } from '@/features/release/SmartLinkPagePrimitives';
import {
  SMART_LINK_HERO_ARTIST_CLASS,
  SMART_LINK_HERO_TITLE_CLASS,
  SMART_LINK_MENU_ICON_CLASS,
  SMART_LINK_MENU_ITEM_CLASS,
  SmartLinkShell,
} from '@/features/release/SmartLinkShell';
import { PublicShareActionList } from '@/features/share/PublicShareMenu';
import { track } from '@/lib/analytics';
import {
  artistTitleTransitionName,
  releaseCoverTransitionName,
  releaseTitleTransitionName,
} from '@/lib/motion/view-transition-names';
import { buildReleaseShareContext } from '@/lib/share/context';
import type { Artist } from '@/types/db';
import { PreSaveActions } from './PreSaveActions';
import { ReleaseNotificationsProvider } from './ReleaseNotificationsProvider';

interface UnreleasedReleaseHeroProps {
  readonly release: {
    readonly slug: string;
    readonly title: string;
    readonly artworkUrl: string | null;
    readonly releaseDate: Date;
  };
  readonly artist: {
    readonly id: string;
    readonly name: string;
    readonly handle: string;
    readonly avatarUrl: string | null;
  };
}

function mapToArtistType(artist: UnreleasedReleaseHeroProps['artist']): Artist {
  return {
    id: artist.id,
    owner_user_id: '',
    handle: artist.handle,
    spotify_id: '',
    name: artist.name,
    image_url: artist.avatarUrl ?? undefined,
    published: true,
    is_verified: false,
    is_featured: false,
    marketing_opt_out: false,
    created_at: new Date().toISOString(),
  };
}

export function UnreleasedReleaseHero({
  release,
  artist,
}: UnreleasedReleaseHeroProps) {
  const artistData = mapToArtistType(artist);
  const [menuOpen, setMenuOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  // Golden-path funnel (docs/product/golden-path-funnel.json): the paid
  // pre-release promise reached a fan. No identifiers in the properties.
  useEffect(() => {
    track('prerelease_countdown_view');
  }, []);
  const shareContext = buildReleaseShareContext({
    username: artist.handle,
    slug: release.slug,
    title: release.title,
    artistName: artist.name,
    artworkUrl: release.artworkUrl,
  });

  return (
    <ReleaseNotificationsProvider artist={artistData}>
      <SmartLinkShell
        artworkUrl={release.artworkUrl}
        artworkAlt={`${release.title} artwork`}
        onMenuOpen={() => setMenuOpen(true)}
        returnHref={`/${artist.handle}`}
        returnLabel={`Back to ${artist.name}`}
        artworkViewTransitionName={releaseCoverTransitionName(release.slug)}
        heroMeta={
          <div>
            <ViewTransition
              name={releaseTitleTransitionName(release.slug)}
              share='jovie-morph'
              default='none'
            >
              <h1 className={SMART_LINK_HERO_TITLE_CLASS}>{release.title}</h1>
            </ViewTransition>
            <ViewTransition
              name={artistTitleTransitionName(artist.handle)}
              share='jovie-morph'
              default='none'
            >
              <Link
                href={`/${artist.handle}`}
                className={SMART_LINK_HERO_ARTIST_CLASS}
              >
                {artist.name}
              </Link>
            </ViewTransition>
          </div>
        }
      >
        {/* Content — countdown + notification signup */}
        <div className='relative z-10 flex min-h-0 flex-1 flex-col px-5 pt-3'>
          <p className='sr-only'>
            {release.title} by {artist.name} is coming soon. Get notified when
            it drops.
          </p>
          <div className='min-h-0 flex-1 overflow-y-auto overscroll-contain scrollbar-hide'>
            <PreSaveActions
              releaseDate={release.releaseDate}
              artistData={artistData}
            />
          </div>

          <div className='shrink-0 pb-[max(env(safe-area-inset-bottom),8px)]'>
            <SmartLinkPoweredByFooter
              reportTarget={`/${artist.handle}/${release.slug}`}
            />
          </div>
        </div>
      </SmartLinkShell>

      {/* Menu drawer */}
      <ProfileDrawerShell
        open={menuOpen}
        onOpenChange={setMenuOpen}
        title='Menu'
      >
        <div className='flex flex-col gap-0.5'>
          <PlainButton
            type='button'
            className={SMART_LINK_MENU_ITEM_CLASS}
            onClick={() => {
              setMenuOpen(false);
              setShareOpen(true);
            }}
          >
            <Share2 className={SMART_LINK_MENU_ICON_CLASS} />
            Share
          </PlainButton>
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
    </ReleaseNotificationsProvider>
  );
}
