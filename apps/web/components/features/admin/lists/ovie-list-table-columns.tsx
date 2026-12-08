'use client';
// @coverage-via apps/web/components/features/admin/lists/OvieListMembersTable.test.tsx

import { Button, IconButton } from '@jovie/ui';
import { Heart, X } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { PersonCell } from '@/components/organisms/table/atoms/PersonCell';
import { APP_ROUTES } from '@/constants/routes';
import { type ColumnDef, createColumnHelper } from '@/lib/tanstack-table';
import { cn } from '@/lib/utils';
import { creatorDisplayName, creatorFacts } from './CreatorSourcingRow';
import type { OvieListMemberRow } from './ovie-list-member-rows';
import { StarRating } from './StarRating';

const columnHelper = createColumnHelper<OvieListMemberRow>();

export interface OvieListTableHandlers {
  readonly busy: boolean;
  readonly onRate: (row: OvieListMemberRow, rating: number | null) => void;
  readonly onFavorite: (row: OvieListMemberRow, favorite: boolean) => void;
  readonly onRemove?: (row: OvieListMemberRow) => void;
  readonly onAccept?: (row: OvieListMemberRow) => void;
  readonly onReject?: (row: OvieListMemberRow) => void;
}

export function createOvieListTableColumns(
  handlers: OvieListTableHandlers,
  options?: { readonly showListName?: boolean }
): ColumnDef<OvieListMemberRow, unknown>[] {
  const cols: ColumnDef<OvieListMemberRow, unknown>[] = [
    columnHelper.display({
      id: 'person',
      header: 'Creator',
      size: 360,
      minSize: 240,
      cell: ({ row }) => {
        const { creator, member } = row.original;
        const name = creatorDisplayName(creator);
        const suggested = member.state === 'suggested';
        const why = member.suggestionReasons?.[0];
        const secondaryParts = [creatorFacts(creator)];
        if (suggested && why) secondaryParts.push(why);
        return (
          <PersonCell
            name={name}
            secondary={secondaryParts.filter(Boolean).join(' · ')}
            avatarUrl={creator?.avatarUrl ?? null}
            verified={Boolean(creator?.isVerified)}
          />
        );
      },
    }),
  ];

  if (options?.showListName) {
    cols.push(
      columnHelper.display({
        id: 'list',
        header: 'List',
        size: 140,
        cell: ({ row }) =>
          row.original.listName ? (
            <Link
              href={`${APP_ROUTES.ADMIN_LISTS}/${row.original.listId}`}
              className='truncate text-xs text-tertiary-token underline-offset-2 hover:text-secondary-token hover:underline'
              onClick={event => event.stopPropagation()}
            >
              {row.original.listName}
            </Link>
          ) : null,
      })
    );
  }

  cols.push(
    columnHelper.display({
      id: 'actions',
      header: 'Actions',
      size: 220,
      meta: { align: 'right' },
      cell: ({ row }) => (
        <OvieListActionsCell row={row.original} handlers={handlers} />
      ),
    })
  );

  return cols;
}

function OvieListActionsCell({
  row,
  handlers,
}: {
  readonly row: OvieListMemberRow;
  readonly handlers: OvieListTableHandlers;
}) {
  const name = creatorDisplayName(row.creator);
  const suggested = row.member.state === 'suggested';
  const { busy } = handlers;

  if (suggested) {
    return (
      <div className='flex items-center justify-end gap-1'>
        <Button
          size='sm'
          variant='ghost'
          disabled={busy}
          onClick={event => {
            event.stopPropagation();
            handlers.onReject?.(row);
          }}
          aria-label={`Skip ${name}`}
        >
          Skip
        </Button>
        <Button
          size='sm'
          variant='primary'
          disabled={busy}
          onClick={event => {
            event.stopPropagation();
            handlers.onAccept?.(row);
          }}
          aria-label={`Add ${name} to the list`}
        >
          Add
        </Button>
      </div>
    );
  }

  return (
    <div className='flex items-center justify-end gap-1'>
      <StarRating
        value={row.member.rating}
        onChange={rating => handlers.onRate(row, rating)}
        label={`Rating for ${name}`}
        disabled={busy}
      />
      <IconButton
        size='sm'
        variant='ghost'
        ariaLabel={
          row.member.favorite
            ? `Remove ${name} from favorites`
            : `Favorite ${name}`
        }
        aria-pressed={row.member.favorite}
        disabled={busy}
        onClick={event => {
          event.stopPropagation();
          handlers.onFavorite(row, !row.member.favorite);
        }}
      >
        <Heart
          aria-hidden='true'
          className={cn(
            row.member.favorite
              ? 'fill-current text-primary-token'
              : 'text-quaternary-token'
          )}
        />
      </IconButton>
      {handlers.onRemove ? (
        <IconButton
          size='sm'
          variant='ghost'
          ariaLabel={`Remove ${name} from the list`}
          disabled={busy}
          onClick={event => {
            event.stopPropagation();
            handlers.onRemove?.(row);
          }}
        >
          <X aria-hidden='true' className='text-tertiary-token' />
        </IconButton>
      ) : null}
    </div>
  );
}

export function OvieListSuggestionsCaption({
  children,
}: {
  readonly children: ReactNode;
}) {
  return (
    <h2 className='text-balance border-b border-subtle px-4 pb-1 pt-4 text-xs font-medium text-secondary-token'>
      {children}
    </h2>
  );
}
