'use client';

import { Badge, PlainButton } from '@jovie/ui';
import { ShoppingBag, Ticket, TrendingUp } from 'lucide-react';
import type { RefObject } from 'react';
import { EmptyCell } from '@/components/atoms/EmptyCell';
import { SocialIcon } from '@/components/atoms/SocialIcon';
import { TruncatedText } from '@/components/atoms/TruncatedText';
import { TableActionMenu } from '@/components/atoms/table-action-menu/TableActionMenu';
import {
  type ContextMenuItemType,
  convertContextMenuItems,
  DateCell,
  TableCheckboxCell,
} from '@/components/organisms/table';
import { PersonCell } from '@/components/organisms/table/atoms/PersonCell';
import { SpotifyAccountIdentity } from '@/features/admin/SpotifyAccountIdentity';
import type { WaitlistEntryRow } from '@/lib/admin/types';
import type { CellContext, HeaderContext, Table } from '@/lib/tanstack-table';
import {
  PLATFORM_LABELS,
  PRIMARY_GOAL_LABELS,
  STATUS_LABELS,
  STATUS_VARIANTS,
} from '../constants';

/**
 * Renders the waitlist person on the shared one-line people row
 */
export function renderNameCell(value: string) {
  return <PersonCell name={value} />;
}

/**
 * Renders an email cell as a mailto link
 */
export function renderEmailCell(value: string) {
  return (
    <a
      href={`mailto:${value}`}
      className='inline-block py-1 leading-5 text-secondary-token hover:underline'
    >
      {value}
    </a>
  );
}

/**
 * Renders a date cell using the DateCell component
 */
export function renderDateCellWrapper(date: Date | null) {
  return <DateCell date={date} />;
}

/**
 * Renders the primary goal cell with appropriate icon and badge
 */
export function renderPrimaryGoalCell(value: string | null) {
  const primaryGoalLabel = value ? (PRIMARY_GOAL_LABELS[value] ?? value) : null;

  // Icon mapping for primary goals
  const GOAL_ICONS: Record<string, typeof TrendingUp> = {
    streams: TrendingUp,
    merch: ShoppingBag,
    tickets: Ticket,
  };
  const GoalIcon = value ? (GOAL_ICONS[value] ?? null) : null;

  return primaryGoalLabel ? (
    <Badge size='sm' variant='secondary'>
      {GoalIcon && <GoalIcon className='h-3 w-3' />}
      {primaryGoalLabel}
    </Badge>
  ) : (
    <EmptyCell />
  );
}

/**
 * Extracts username from a social media URL
 */
function extractUsername(url: string): string {
  const urlWithoutProtocol = url.replace(/^https?:\/\//, '');
  return urlWithoutProtocol.split('/').pop() || urlWithoutProtocol;
}

/**
 * Renders the primary social platform cell
 */
export function renderPrimarySocialCell(entry: WaitlistEntryRow) {
  const platformLabel =
    PLATFORM_LABELS[entry.primarySocialPlatform] ?? entry.primarySocialPlatform;
  const username = extractUsername(entry.primarySocialUrlNormalized);

  return (
    <PlainButton
      className='inline-flex max-w-full min-w-0 items-center gap-1.5 rounded text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
      aria-label={`${platformLabel}: @${username}`}
      onClick={() =>
        globalThis.open(entry.primarySocialUrlNormalized, '_blank')
      }
    >
      <SocialIcon
        platform={entry.primarySocialPlatform?.toLowerCase() ?? ''}
        className='size-3 shrink-0'
        aria-hidden
      />
      <span className='truncate'>@{username}</span>
    </PlainButton>
  );
}

/**
 * Renders the Spotify platform cell
 */
export function renderSpotifyCell(entry: WaitlistEntryRow) {
  const spotifyUrl = entry.spotifyUrlNormalized;
  if (!spotifyUrl) {
    return <EmptyCell />;
  }

  const displayName = entry.spotifyArtistName || 'Spotify';

  return <SpotifyAccountIdentity displayName={displayName} href={spotifyUrl} />;
}

/**
 * Renders the "Heard About" cell with truncation and tooltip for long text
 */
export function renderHeardAboutCell(value: string | null) {
  if (!value) {
    return <EmptyCell />;
  }

  return (
    <TruncatedText lines={1} className='text-secondary-token'>
      {value}
    </TruncatedText>
  );
}

/**
 * Renders the status badge cell
 */
export function renderStatusCell(status: WaitlistEntryRow['status']) {
  return (
    <Badge size='sm' variant={STATUS_VARIANTS[status]}>
      {STATUS_LABELS[status]}
    </Badge>
  );
}

/**
 * Creates a header renderer for the checkbox column.
 * Uses a ref for headerCheckboxState to read current value at render time,
 * preventing column recreation on every selection change.
 */
export function createSelectHeaderRenderer(
  headerCheckboxStateRef: RefObject<boolean | 'indeterminate'>,
  onToggleSelectAll: () => void
) {
  return function SelectHeader({
    table,
  }: HeaderContext<WaitlistEntryRow, unknown>) {
    return (
      <TableCheckboxCell
        table={table as Table<WaitlistEntryRow>}
        headerCheckboxState={headerCheckboxStateRef.current ?? false}
        onToggleSelectAll={onToggleSelectAll}
      />
    );
  };
}

/**
 * Creates a cell renderer for the checkbox column.
 * Uses a ref for selectedIds to read current value at render time,
 * preventing column recreation on every selection change.
 */
export function createSelectCellRenderer(
  selectedIdsRef: RefObject<Set<string>>,
  onToggleSelect: (id: string) => void
) {
  return function SelectCell({ row }: CellContext<WaitlistEntryRow, unknown>) {
    const entry = row.original;
    const isChecked = selectedIdsRef.current?.has(entry.id) ?? false;
    const rowNumber = row.index + 1;

    return (
      <TableCheckboxCell
        row={row}
        rowNumber={rowNumber}
        isChecked={isChecked}
        onToggleSelect={() => onToggleSelect(entry.id)}
      />
    );
  };
}

/**
 * Creates a cell renderer for the actions column
 */
export function createActionsCellRenderer(
  getContextMenuItems: (entry: WaitlistEntryRow) => ContextMenuItemType[]
) {
  return function ActionsCell({ row }: CellContext<WaitlistEntryRow, unknown>) {
    const entry = row.original;
    const contextMenuItems = getContextMenuItems(entry);
    const actionMenuItems = convertContextMenuItems(contextMenuItems);

    return (
      <div className='flex items-center justify-end'>
        <TableActionMenu items={actionMenuItems} align='end' />
      </div>
    );
  };
}
