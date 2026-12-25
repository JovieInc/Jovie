'use client';

import { Button } from '@jovie/ui';
import { memo } from 'react';
import { z } from 'zod';
import {
  ExportCSVButton,
  PageToolbar,
  PageToolbarSelect,
  type PageToolbarSelectOption,
} from '@/components/organisms/table';
import { AudienceWorkspaceSwitch } from '@/features/dashboard/molecules/AudienceWorkspaceSwitch';
import {
  type SubscriberExportRow,
  subscriberExportRowSchema,
} from '@/lib/notifications/subscriber-export';
import type { CSVColumn } from '@/lib/utils/csv';
import type { AudienceMember } from '@/types';
import { AudienceFilterDropdown } from './AudienceFilterDropdown';
import type { AudienceFilters, AudienceView } from './types';
import {
  AUDIENCE_CSV_COLUMNS,
  getAudienceForExport,
} from './utils/exportAudience';

interface AudienceTableSubheaderProps {
  readonly onSortLast?: () => void;
  readonly direction?: string;
  readonly counts?: import('@/lib/audience/overview').AudienceOverviewSummary['counts'];
  readonly mode?: 'members' | 'subscribers';
  readonly profileId?: string;
  /** Current active view filter */
  readonly view: AudienceView;
  /** Callback when audience view changes */
  readonly onViewChange: (view: AudienceView) => void;
  /** Current filter state */
  readonly filters: AudienceFilters;
  /** Callback when filters change */
  readonly onFiltersChange: (filters: AudienceFilters) => void;
  /** Current rows for CSV export */
  readonly rows: AudienceMember[];
  /** Selected row IDs for filtered export */
  readonly selectedIds: Set<string>;
  /** Total identified count. Null when the COUNT query was skipped for performance (JOV-1262). */
  readonly subscriberCount: number | null;
  /** Total row count for the current view. Null when the COUNT query was skipped (JOV-1262, JOV-1264). */
  readonly total: number | null;
  /** Total audience members across all views. Null when the COUNT query was skipped (JOV-1262). */
  readonly totalAudienceCount?: number | null;
}

function identityMenuLabel(
  name: string,
  count: number | null
): string | undefined {
  if (count === null) return undefined;
  return `${name} (${count.toLocaleString('en-US')})`;
}

function identityOptions(
  allCount: number | null,
  identifiedCount: number | null,
  anonymousCount: number | null
): readonly PageToolbarSelectOption<AudienceView>[] {
  return [
    {
      value: 'all',
      label: 'All People',
      menuLabel: identityMenuLabel('All People', allCount),
    },
    {
      value: 'identified',
      label: 'Identified',
      menuLabel: identityMenuLabel('Identified', identifiedCount),
    },
    {
      value: 'anonymous',
      label: 'Anonymous',
      menuLabel: identityMenuLabel('Anonymous', anonymousCount),
    },
  ];
}

/**
 * AudienceTableSubheader - One workspace tab row, then identity, filter and export.
 */
export const AudienceTableSubheader = memo(function AudienceTableSubheader({
  counts,
  onSortLast,
  direction,
  mode = 'members',
  profileId,
  view,
  onViewChange,
  filters,
  onFiltersChange,
  rows,
  selectedIds,
  subscriberCount,
  total,
  totalAudienceCount,
}: AudienceTableSubheaderProps) {
  const allCount = totalAudienceCount ?? null;
  const anonymousCount =
    allCount !== null && subscriberCount !== null
      ? Math.max(allCount - subscriberCount, 0)
      : null;
  const hasData = rows.length > 0;
  const exportTooltipLabel =
    selectedIds.size > 0 ? `Export ${selectedIds.size}` : 'Export';
  const getSubscriberData = async (): Promise<SubscriberExportRow[]> => {
    if (!profileId)
      throw new Error('Select a profile before exporting subscribers.');
    const response = await fetch('/api/dashboard/audience/subscribers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        profileId,
        selectedIds: selectedIds.size ? [...selectedIds] : undefined,
      }),
    });
    const body: unknown = await response.json();
    if (!response.ok) {
      const error = z.object({ error: z.string() }).safeParse(body);
      throw new Error(
        error.success ? error.data.error : 'Unable to export subscribers.'
      );
    }
    const result = z
      .object({ rows: z.array(subscriberExportRowSchema) })
      .safeParse(body);
    if (!result.success)
      throw new Error('Unable to prepare subscriber export.');
    return result.data.rows;
  };

  const options = identityOptions(allCount, subscriberCount, anonymousCount);
  const tabs = {
    identified: 'Identified',
    all: 'All People',
    contacts: 'Contacts',
  };
  const anonymous = counts && (
    <Button
      variant='ghost'
      size='sm'
      type='button'
      aria-pressed={view === 'anonymous'}
      onClick={() => onViewChange(view === 'anonymous' ? 'all' : 'anonymous')}
    >
      Anonymous {counts.anonymous.toLocaleString('en-US')}
    </Button>
  );
  return (
    <PageToolbar
      data-testid='audience-table-toolbar'
      className={counts ? 'px-5 md:px-7' : 'max-sm:flex-wrap'}
      startClassName={counts ? undefined : 'max-sm:basis-full'}
      endClassName='max-sm:ml-0'
      start={
        counts ? (
          <div className='flex items-center gap-2 md:gap-4 text-app'>
            {(Object.keys(tabs) as (keyof typeof tabs)[]).map(id => (
              <Button
                variant='link'
                size='sm'
                key={id}
                aria-label={`${tabs[id]} ${counts[id].toLocaleString('en-US')}`}
                type='button'
                aria-pressed={view === id}
                onClick={() => onViewChange(id)}
              >
                <span
                  className={
                    view === id ? 'text-primary-token' : 'text-secondary-token'
                  }
                >
                  {tabs[id]}
                </span>
                <span className='tabular-nums text-tertiary-token'>
                  {counts[id].toLocaleString('en-US')}
                </span>
              </Button>
            ))}
          </div>
        ) : (
          <AudienceWorkspaceSwitch value='audience' />
        )
      }
      end={
        <AudienceFilterDropdown
          filters={filters}
          onFiltersChange={onFiltersChange}
          leading={
            anonymous ?? (
              <PageToolbarSelect
                label='Identity'
                value={view}
                defaultValue='all'
                onValueChange={onViewChange}
                options={options}
                data-testid='audience-identity-select'
              />
            )
          }
          mobileActions={
            onSortLast && (
              <Button variant='ghost' onClick={onSortLast}>
                Last Seen {direction === 'desc' ? '↓' : '↑'}
              </Button>
            )
          }
        >
          {mode === 'subscribers' ? (
            <ExportCSVButton
              key={profileId ?? 'missing-profile'}
              getData={getSubscriberData}
              revalidateBeforeDownload
              columns={SUBSCRIBER_EXPORT_COLUMNS}
              filename='subscribers'
              label='Export'
              tooltipLabel={exportTooltipLabel}
              disabled={!profileId || (!hasData && subscriberCount === 0)}
              variant='ghost'
              size='sm'
              chrome='page-toolbar'
              iconOnly
            />
          ) : (
            <ExportCSVButton
              getData={() => getAudienceForExport(rows, selectedIds)}
              columns={AUDIENCE_CSV_COLUMNS}
              filename='audience'
              label='Export'
              tooltipLabel={exportTooltipLabel}
              disabled={!hasData && subscriberCount === 0}
              variant='ghost'
              size='sm'
              chrome='page-toolbar'
              iconOnly
            />
          )}
        </AudienceFilterDropdown>
      }
    />
  );
});

const SUBSCRIBER_EXPORT_COLUMNS: CSVColumn<SubscriberExportRow>[] = [
  { header: 'Name', accessor: 'name' },
  { header: 'Email', accessor: 'email' },
  { header: 'Country', accessor: 'countryCode' },
  { header: 'Consented At', accessor: 'consentedAt' },
];
