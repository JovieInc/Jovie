'use client';
import { ConfirmDialog } from '@jovie/ui';
import { useCallback, useState } from 'react';
import { useDashboardData } from '@/app/app/(shell)/dashboard/DashboardDataContext';
import type { DspPresenceItem } from '@/app/app/(shell)/dashboard/presence/actions';
import { toast } from '@/components/feedback';
import { defineEntityRail, EntityRail } from '@/components/molecules/drawer';
import { convertToCommonDropdownItems } from '@/components/organisms/table';
import {
  DspProviderIcon,
  PROVIDER_LABELS,
} from '@/features/dashboard/atoms/DspProviderIcon';
import { MATCH_STATUS_BADGE_STYLES } from '@/features/dashboard/atoms/dashboard-status-badge-semantic-contract';
import { useDspMatchActions } from '@/features/dashboard/organisms/dsp-matches/hooks';
import { buildMatchActions } from './match-actions';

const sourceLabels: Record<string, string> = {
  manual: 'Linked manually',
  musicfetch: 'Discovered via Spotify',
  isrc_discovery: 'Verified by ISRC matching',
  backfill: 'Imported from profile',
};
const dateFormat = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

export const matchRail = defineEntityRail<{
  item: DspPresenceItem;
  actions: ReturnType<typeof buildMatchActions>;
}>()(({ item, actions }) => {
  const service = PROVIDER_LABELS[item.providerId];
  const date = item.confirmedAt ? new Date(item.confirmedAt) : null;
  return {
    identity: {
      title: item.externalArtistName?.trim() || service,
      who: item.externalArtistName ? service : undefined,
      facts: MATCH_STATUS_BADGE_STYLES[item.status].label,
      picture: <DspProviderIcon provider={item.providerId} size='lg' />,
    },
    keyValues: [
      { label: 'Tracks Verified', value: item.matchingIsrcCount },
      {
        label: 'Confidence',
        value:
          item.confidenceScore == null
            ? null
            : Math.round(item.confidenceScore * 100) + '%',
      },
    ],
    primary: item.externalArtistUrl
      ? {
          kind: 'item',
          title: 'View On ' + service,
          url: item.externalArtistUrl,
        }
      : undefined,
    tabs: [
      {
        id: 'details',
        label: 'Details',
        sections: [
          {
            kind: 'properties',
            items: [
              {
                label: 'Source',
                value: item.matchSource
                  ? (sourceLabels[item.matchSource] ?? 'Linked')
                  : null,
              },
              {
                label: 'Confirmed',
                value:
                  date && Number.isFinite(date.getTime())
                    ? dateFormat.format(date)
                    : null,
              },
              {
                label: 'Profile Image',
                value: item.externalArtistImageUrl ? null : 'Missing',
              },
            ],
          },
        ],
      },
    ],
    actions: convertToCommonDropdownItems(actions),
    nextStep: item.status === 'suggested' ? 'confirm' : undefined,
  };
});

export function useMatchMenu(profileId: string) {
  const [removing, setRemoving] = useState<DspPresenceItem | null>(null);
  const provider = removing ? PROVIDER_LABELS[removing.providerId] : '';
  const { confirmMatch, rejectMatch, isConfirming, isRejecting } =
    useDspMatchActions({
      profileId,
      onRejectSuccess: id => {
        if (removing?.matchId === id) {
          setRemoving(null);
          toast.success(provider + ' removed');
        }
      },
      onError: () => {
        if (removing)
          toast.error('Failed to remove ' + provider + '. Please try again.');
      },
    });
  const getActions = useCallback(
    (item: DspPresenceItem) =>
      buildMatchActions(item, {
        enabled: !!profileId,
        busy: isConfirming || isRejecting,
        confirm: confirmMatch,
        reject: rejectMatch,
        remove: setRemoving,
      }),
    [profileId, isConfirming, isRejecting, confirmMatch, rejectMatch]
  );
  const dialog = removing ? (
    <ConfirmDialog
      open
      onOpenChange={open => {
        if (!open && !isRejecting) setRemoving(null);
      }}
      title={'Remove ' + provider + '?'}
      description='Removing this platform link stops sync updates until you add it again.'
      confirmLabel='Remove'
      variant='destructive'
      onConfirm={() => {
        if (!isRejecting) rejectMatch(removing.matchId, 'user_disconnected');
      }}
    />
  ) : null;
  return { getActions, dialog };
}

export function DspPresenceSidebar({
  item,
  onClose,
  actions,
}: {
  readonly actions?: ReturnType<typeof buildMatchActions>;
  readonly item: DspPresenceItem | null;
  readonly onClose: () => void;
}) {
  const { selectedProfile } = useDashboardData();
  const { getActions, dialog } = useMatchMenu(selectedProfile?.id ?? '');
  return (
    <>
      <EntityRail
        entityType='dsp-match'
        itemId={item?.matchId}
        isOpen={!!item}
        onClose={onClose}
        data={
          item
            ? matchRail({ item, actions: actions ?? getActions(item) })
            : null
        }
      />
      {dialog}
    </>
  );
}
