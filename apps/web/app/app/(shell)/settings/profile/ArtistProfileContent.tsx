'use client';

import { Button, Skeleton } from '@jovie/ui';
import { ExternalLink, PanelRight } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { usePreviewPanelState } from '@/app/app/(shell)/dashboard/PreviewPanelContext';
import { ArtistRulesSheet } from '@/app/app/(shell)/library/ArtistRulesSheet';
import { SettingsPanel } from '@/components/molecules/settings/SettingsPanel';
import { ArtistProfileRailToggle } from '@/components/shell/ArtistProfileRailToggle';
import { SHELL_RAIL_MOTION_MS } from '@/components/shell/rail-motion';
import { SettingsPaySection } from '@/features/dashboard/organisms/SettingsPaySection';
import { SettingsSection } from '@/features/dashboard/organisms/SettingsSection';
import { SettingsProfileSection } from '@/features/dashboard/organisms/settings-profile-section';
import { ProfilePublicationPanel } from '@/features/dashboard/organisms/settings-profile-section/ProfilePublicationPanel';
import {
  ShopifyStoreCard,
  ShopifyStoreCardSkeleton,
} from '@/features/dashboard/organisms/shopify/ShopifyStoreCard';
import { useSettingsContext } from '@/features/dashboard/organisms/useSettingsContext';
import type { ArtistRuleView } from '@/lib/artist-rules/types';
import { SettingsRiderSection } from './SettingsRiderSection';

function MobileProfilePanelTrigger() {
  const { isOpen, open } = usePreviewPanelState();

  return (
    <Button
      onClick={open}
      aria-label='Open Links And Music Preview Panel'
      aria-controls='shell-artist-profile-rail'
      aria-expanded={isOpen}
      data-rail-toggle='right'
      data-rail-preview-trigger='false'
      variant='secondary'
      className='h-auto min-h-16 w-full justify-between px-3 py-3 text-left lg:hidden'
    >
      <div>
        <p className='text-sm font-caption text-primary-token'>
          Links, music &amp; more
        </p>
        <p className='mt-0.5 text-app text-secondary-token'>
          Manage social links, music, tips, and about info
        </p>
      </div>
      <PanelRight
        className='h-4 w-4 shrink-0 text-tertiary-token'
        aria-hidden='true'
      />
    </Button>
  );
}

/**
 * Reserve the automatic companion from the server paint until its first
 * opening settles. The rail pushes the route, so once it is open its own
 * width holds the space; keeping the marker longer would double-narrow the
 * pane. A manual close before it settles releases the reservation too, and
 * a later reopen is the rail's own animated push. Transient previews never
 * change the pane or its control's hit target.
 */
function CompanionRailReservation() {
  const { isPinned } = usePreviewPanelState();
  const [released, setReleased] = useState(false);
  const pinnedOnceRef = useRef(false);
  useEffect(() => {
    if (released) return;
    if (!isPinned) {
      if (pinnedOnceRef.current) setReleased(true);
      return;
    }
    pinnedOnceRef.current = true;
    const timer = setTimeout(() => setReleased(true), SHELL_RAIL_MOTION_MS);
    return () => clearTimeout(timer);
  }, [isPinned, released]);

  return (
    <span hidden data-settings-companion-rail={released ? undefined : 'true'} />
  );
}

export function ArtistProfileContent({
  creatorProfileId = 'unavailable',
  initialArtistRules = [],
  defaultRulesOpen = false,
  publicationProfileId,
}: {
  readonly creatorProfileId?: string;
  readonly initialArtistRules?: readonly ArtistRuleView[];
  readonly defaultRulesOpen?: boolean;
  readonly publicationProfileId?: string;
} = {}) {
  const router = useRouter();
  const { artist, setArtist, avatarQuality } = useSettingsContext();

  if (!artist) {
    return (
      <>
        <CompanionRailReservation />
        <SettingsSection id='artist-profile' title='Profile'>
          <div
            className='space-y-4'
            role='status'
            aria-label='Loading Profile Settings'
          >
            <SettingsPanel
              title='Identity'
              description='Display name, username, image, and place details fans see.'
              bodyClassName='space-y-4 px-4 py-4 sm:px-5'
            >
              <Skeleton className='h-12 w-12' rounded='full' />
              {[0, 1, 2, 3, 4, 5].map(index => (
                <Skeleton key={index} className='h-10 w-full' rounded='lg' />
              ))}
            </SettingsPanel>
            <SettingsPanel
              title='Payments'
              description='Let fans support you directly from your profile.'
              bodyClassName='space-y-3 px-4 py-4 sm:px-5'
            >
              <Skeleton className='h-6 w-28' rounded='full' />
              <Skeleton className='h-4 w-full' rounded='md' />
              <Skeleton className='h-4 w-3/4' rounded='md' />
              <Skeleton className='h-8 w-60' rounded='lg' />
            </SettingsPanel>
            <ShopifyStoreCardSkeleton />
          </div>
        </SettingsSection>
        <Skeleton
          className='min-h-16 w-full lg:hidden'
          rounded='lg'
          data-testid='mobile-profile-trigger-skeleton'
        />
      </>
    );
  }

  const showPublication =
    publicationProfileId === artist.id && Boolean(artist.handle);

  return (
    <>
      <CompanionRailReservation />
      <SettingsSection
        id='artist-profile'
        title='Profile'
        headerAction={
          <div className='flex shrink-0 items-center gap-2'>
            {artist.handle && artist.published && !showPublication ? (
              <Button asChild variant='secondary' size='sm'>
                <a
                  href={`/${artist.handle}`}
                  target='_blank'
                  rel='noopener noreferrer'
                >
                  View as Visitor
                  <ExternalLink className='h-3.5 w-3.5' aria-hidden='true' />
                </a>
              </Button>
            ) : null}
            <span className='hidden lg:inline-flex'>
              <ArtistProfileRailToggle previewTrigger={false} />
            </span>
          </div>
        }
      >
        <div className='space-y-4'>
          {showPublication ? (
            <ProfilePublicationPanel
              key={`${artist.id}:${artist.handle}`}
              profileId={artist.id}
              username={artist.handle}
              isPublic={artist.published}
              onVisibilityConfirmed={() => router.refresh()}
            />
          ) : null}
          <SettingsProfileSection
            artist={artist}
            avatarQuality={avatarQuality}
            onArtistUpdate={setArtist}
            onRefresh={() => router.refresh()}
          />
          <SettingsPaySection />
          <ShopifyStoreCard />
          <SettingsRiderSection
            profileId={artist.id}
            username={artist.handle}
          />
          <SettingsPanel
            title='Artist rules'
            description='Confirmed rules guide every draft. Memory can suggest a rule, but it cannot activate one.'
            bodyClassName='px-4 py-4 sm:px-5'
          >
            <div id='artist-rules'>
              <ArtistRulesSheet
                creatorProfileId={creatorProfileId}
                initialRules={initialArtistRules}
                defaultOpen={defaultRulesOpen}
              />
            </div>
          </SettingsPanel>
        </div>
      </SettingsSection>
      <MobileProfilePanelTrigger />
    </>
  );
}
