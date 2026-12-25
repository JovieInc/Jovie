'use client';

import {
  type ColumnPriorityLayout,
  type ColumnPrioritySpec,
  columnPrioritySpecsFromDefs,
  resolveColumnPriorityLayout,
} from '@/components/organisms/table/column-priority';
import {
  describeAudienceLastAction,
  getAudiencePersonPlace,
} from '@/lib/audience/overview';
import { TABLE_MIN_WIDTHS } from '@/lib/constants/layout';
import {
  type ColumnDef,
  createColumnHelper,
  type VisibilityState,
} from '@/lib/tanstack-table';
import type { AudienceMember } from '@/types';
import {
  AudienceActionCell,
  AudienceAlertsCell,
  AudienceFanCell,
  AudienceLastCell,
} from './cells';
import { canMessageAudienceMember } from './row-contract';
import { SelectCell } from './utils/column-renderers';

function hasAudienceAlerts(member: AudienceMember): boolean {
  return (
    Boolean(member.hasActiveAlerts) &&
    (member.activeAlertChannels?.length ?? 0) > 0
  );
}

const memberColumnHelper = createColumnHelper<AudienceMember>();

export const AUDIENCE_TABLE_CLASS = [
  'text-app table-fixed [&_thead]:shadow-none [&_tr:not(:focus-visible)]:shadow-none [&_th]:shadow-none',
  '[&_tr]:border-0 [&_th]:border-0 [&_td]:border-0 [&_tr>:first-child]:px-0 [&_tr>:nth-child(2)]:ps-2',
  '[&_tr>:last-child]:pe-7 [&_th:last-child_button]:justify-end',
].join(' ');
export const AUDIENCE_TABLE_CONTAINER_CLASS = 'h-full';

export const AUDIENCE_TABLE_SKELETON_COLUMN_CONFIG: Array<{
  readonly width?: string;
  readonly variant?: 'text' | 'badge' | 'meta' | 'person';
}> = [
  { width: '1.25rem', variant: 'text' as const },
  { width: '14rem', variant: 'person' as const },
  { width: '4.5rem', variant: 'badge' as const },
  { width: '4.5rem', variant: 'badge' as const },
  { width: '4rem', variant: 'meta' as const },
  { width: '3rem', variant: 'meta' as const },
  // Actions fit the 32px compact content height; a taller button bar would shift.
  { width: '5.5rem', variant: 'badge' as const },
];

/** Fit budgets, not rendered sizes. Priority 2 appears at 720; priority 1 at 960. */
const AUDIENCE_FIT = {
  select: 40,
  fan: 220,
  action: 120,
  activity: 200,
  last: 140,
  alerts: 120,
  city: 120,
} as const;

export type AudienceTableLayout = 'narrow' | 'medium' | 'wide';

export const AUDIENCE_COLUMN_SPECS: readonly ColumnPrioritySpec[] =
  columnPrioritySpecsFromDefs(buildAudienceMemberColumns('members'));

export function buildAudienceMemberColumns(_mode: 'members' | 'subscribers') {
  return [
    memberColumnHelper.display({
      id: 'select',
      header: 'Select',
      cell: SelectCell,
      size: 20,
      enableSorting: false,
      meta: { minWidth: AUDIENCE_FIT.select, headerVisibility: 'sr-only' },
    }),
    memberColumnHelper.accessor('displayName', {
      id: 'fan',
      header: 'Name',
      cell: ({ row }) => <AudienceFanCell member={row.original} />,
      size: 200,
      enableSorting: false,
      meta: { primary: true, minWidth: AUDIENCE_FIT.fan },
    }),
    memberColumnHelper.display({
      id: 'city',
      header: 'City',
      cell: ({ row }) => (
        <span className='block truncate text-secondary-token'>
          {getAudiencePersonPlace(row.original)}
        </span>
      ),
      size: 140,
      enableSorting: false,
      meta: {
        priority: 1,
        minWidth: AUDIENCE_FIT.city,
        compact: member => getAudiencePersonPlace(member),
      },
    }),
    memberColumnHelper.display({
      id: 'activity',
      header: 'Activity',
      cell: ({ row }) => (
        <span className='block truncate text-secondary-token'>
          {describeAudienceLastAction(row.original.latestActions[0])}
        </span>
      ),
      size: 9999,
      enableSorting: false,
      meta: {
        priority: 2,
        minWidth: AUDIENCE_FIT.activity,
        compact: member => describeAudienceLastAction(member.latestActions[0]),
      },
    }),
    memberColumnHelper.display({
      id: 'alerts',
      header: 'Alerts',
      cell: ({ row }) => <AudienceAlertsCell member={row.original} />,
      size: 96,
      enableSorting: false,
      meta: {
        priority: 1,
        hideWhenEmpty: true,
        hasValue: hasAudienceAlerts,
        minWidth: AUDIENCE_FIT.alerts,
        compact: member =>
          hasAudienceAlerts(member) ? (
            <AudienceAlertsCell member={member} />
          ) : null,
      },
    }),
    memberColumnHelper.display({
      id: 'action',
      header: () => <div className='text-right'>Action</div>,
      cell: ({ row }) => <AudienceActionCell member={row.original} />,
      size: 56,
      enableSorting: false,
      meta: {
        className: 'text-right',
        minWidth: AUDIENCE_FIT.action,
        hideWhenEmpty: true,
        hasValue: canMessageAudienceMember,
        actionVisibility: 'contextual',
      },
    }),
    memberColumnHelper.accessor('lastSeenAt', {
      id: 'last',
      header: 'Last Seen',
      cell: ({ row }) => <AudienceLastCell member={row.original} />,
      size: 138,
      enableSorting: true,
      meta: {
        priority: 2,
        minWidth: AUDIENCE_FIT.last,
        compact: member => (
          <span className='inline-flex items-center'>
            <span className='sr-only'>Last seen </span>
            <AudienceLastCell lastSeenAt={member.lastSeenAt} />
          </span>
        ),
      },
    }),
  ] as Array<ColumnDef<AudienceMember, unknown>>;
}

export function audienceTableMinWidthForLayout(
  layout: ColumnPriorityLayout
): number {
  if (layout.hiddenIds.includes('activity')) return 480;
  if (layout.hiddenIds.includes('alerts')) return 640;
  return TABLE_MIN_WIDTHS.SMALL;
}

export function getAudienceTableLayout(width: number): AudienceTableLayout {
  const layout = resolveColumnPriorityLayout(AUDIENCE_COLUMN_SPECS, width);
  if (layout.hiddenIds.includes('activity')) return 'narrow';
  if (layout.hiddenIds.includes('alerts')) return 'medium';
  return 'wide';
}

export function getAudienceColumnVisibility(width: number): VisibilityState {
  return resolveColumnPriorityLayout(AUDIENCE_COLUMN_SPECS, width).visibility;
}

export function getAudienceTableMinWidth(width: number): number {
  return audienceTableMinWidthForLayout(
    resolveColumnPriorityLayout(AUDIENCE_COLUMN_SPECS, width)
  );
}
