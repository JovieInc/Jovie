'use client';

import { Button } from '@jovie/ui';
import { Check } from 'lucide-react';
import Link from 'next/link';
import { type PreviewPanelData } from '@/app/app/(shell)/dashboard/PreviewPanelContext';
import {
  DrawerSurfaceCard,
  EntityHeader,
  EntityHeaderThumbnail,
} from '@/components/molecules/drawer';
import { DrawerHeaderActions } from '@/components/molecules/drawer-header/DrawerHeaderActions';
import { VisitorNotice } from '@/components/molecules/VisitorNotice';
import { useProfileHeaderParts } from '@/components/organisms/profile-sidebar/ProfileSidebarHeader';
import { PRODUCT_ONTOLOGY } from '@/data/productOntology';
import { type VisitorBlocker } from '@/lib/profile/visitor-link';
import { ProfileRailActivity } from './ProfileRailActivity';
import { ProfileRailDetails } from './ProfileRailDetails';
import {
  ProfileSmartLinkAnalytics,
  ProfileSmartLinkControl,
} from './ProfileSmartLinkAnalytics';

/** One inset for every block of the summary, shared with its skeleton. */
export const PROFILE_SUMMARY_CLASSNAME =
  'flex min-h-0 flex-1 flex-col gap-5 overflow-x-hidden overflow-y-auto -mx-3 lg:-mx-4 lg:px-4 px-3 pb-4 pt-4';

/**
 * Read-only profile summary for the explicitly opened chat rail. Profile
 * editing and public-profile monitoring live in the Identity workspace; chat
 * gets a calm, Linear-style inspector: identity, share link and hand-off on
 * one inset, then stats and property sections from data the rail already has.
 */
export function ProfileBentoView({
  previewData,
  blocker,
  profileUrl,
  onManageConnections,
  onEditProfile: _onEditProfile,
}: Readonly<{
  previewData: PreviewPanelData;
  blocker?: VisitorBlocker | null;
  profileUrl: string;
  onManageConnections?: (destination: string) => void;
  /** Legacy callback retained while the editing rail is retired from chat. */
  onEditProfile?: () => void;
}>) {
  const title = previewData.displayName || `@${previewData.username}`;
  const identity = PRODUCT_ONTOLOGY.identity;
  const destination = identity.canonicalRoute;
  const actionLabel = `Manage In ${identity.label}`;

  return (
    <div
      className={PROFILE_SUMMARY_CLASSNAME}
      data-testid='profile-preview-summary'
    >
      <div className='space-y-3'>
        <EntityHeader
          thumbnail={
            <EntityHeaderThumbnail
              variant='person'
              src={previewData.avatarUrl}
              name={title}
              size={40}
              verified={previewData.isVerified}
            />
          }
          title={title}
          subtitle={
            previewData.displayName ? `@${previewData.username}` : undefined
          }
          meta={
            previewData.bio ? (
              <span className='line-clamp-2 text-2xs leading-4 text-secondary-token'>
                {previewData.bio}
              </span>
            ) : undefined
          }
          titleLineClamp={1}
          subtitleLineClamp={1}
          metaOverflow='wrap'
          data-testid='profile-preview-entity-header'
        />
        <div
          className='flex items-center gap-2'
          data-testid='profile-preview-share-row'
        >
          {blocker ? (
            <VisitorNotice blocker={blocker} />
          ) : (
            <ProfileSmartLinkControl
              profileUrl={profileUrl}
              className='min-w-0 flex-1'
            />
          )}
          {onManageConnections ? (
            <Button
              type='button'
              variant='secondary'
              size='sm'
              className='shrink-0 self-stretch'
              onClick={() => onManageConnections(destination)}
            >
              {actionLabel}
            </Button>
          ) : (
            <Button
              asChild
              variant='secondary'
              size='sm'
              className='shrink-0 self-stretch'
            >
              <Link href={destination}>{actionLabel}</Link>
            </Button>
          )}
        </div>
      </div>
      <ProfileRailActivity />
      <ProfileRailDetails previewData={previewData} />
    </div>
  );
}

export function ProfileSidebarHeaderCard({
  previewData,
  blocker,
  profileUrl,
  onClose,
  onDone,
  overflowActions,
}: Readonly<{
  previewData: PreviewPanelData;
  blocker?: VisitorBlocker | null;
  profileUrl: string;
  onClose: () => void;
  onDone?: () => void;
  overflowActions: ReturnType<typeof useProfileHeaderParts>['overflowActions'];
}>) {
  const primaryLabel =
    previewData.displayName?.trim() || `@${previewData.username}`;
  const secondaryLabel =
    previewData.displayName?.trim() &&
    previewData.displayName !== previewData.username
      ? `@${previewData.username}`
      : previewData.profilePath;
  const detailChips = [
    previewData.location?.trim() || null,
    `${previewData.links.length} link${previewData.links.length === 1 ? '' : 's'}`,
  ].filter(Boolean);

  return (
    <DrawerSurfaceCard
      className='overflow-hidden'
      testId='profile-contact-header-card'
    >
      <div className='relative'>
        <div className='absolute right-2.5 top-2.5 z-10'>
          <DrawerHeaderActions
            primaryActions={
              onDone
                ? [
                    {
                      id: 'done',
                      label: 'Done',
                      icon: Check,
                      onClick: onDone,
                    },
                  ]
                : []
            }
            overflowActions={overflowActions}
            onClose={onClose}
          />
        </div>
        <EntityHeader
          title={primaryLabel}
          subtitle={secondaryLabel}
          stableLayout
          titleLineClamp={1}
          subtitleLineClamp={1}
          reserveSubtitleSlot
          reserveMetaSlot
          metaOverflow='scroll'
          thumbnail={
            <EntityHeaderThumbnail
              variant='person'
              src={previewData.avatarUrl}
              name={primaryLabel}
              size={44}
              verified={previewData.isVerified}
            />
          }
          meta={
            <div className='flex items-center gap-2 text-2xs text-tertiary-token'>
              {detailChips.map(detail => (
                <span key={detail}>{detail}</span>
              ))}
            </div>
          }
          className='[&_h2]:pr-9'
        />
        {blocker ? (
          <VisitorNotice blocker={blocker} />
        ) : (
          <ProfileSmartLinkAnalytics profileUrl={profileUrl} variant='flat' />
        )}
      </div>
    </DrawerSurfaceCard>
  );
}
