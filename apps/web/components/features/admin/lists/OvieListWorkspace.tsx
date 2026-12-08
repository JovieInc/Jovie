'use client';

import { Button } from '@jovie/ui';
import { AlertTriangle, Sparkles, Users } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import { toast } from '@/components/feedback';
import { PageShell } from '@/components/organisms/PageShell';
import {
  PageToolbarActionButton,
  PageToolbarTabButton,
  TableEmptyState,
  TableSearchBar,
} from '@/components/organisms/table';
import { AdminTableSubheader } from '@/features/admin/table/AdminTableHeader';
import {
  pendingSuggestions,
  suggestionPrecision,
} from '@/lib/ovie/lists/model';
import type { ListCreator } from '@/lib/ovie/lists/types';
import {
  type ClientListAction,
  getListErrorMessage,
  useOvieListActionsMutation,
  useOvieListCreatorSearchQuery,
  useOvieListDetailQuery,
  useSuggestOvieListMutation,
} from '@/lib/queries/useOvieListsQuery';
import { OvieListMembersTable } from './OvieListMembersTable';
import { buildOvieListMemberRows } from './ovie-list-member-rows';
import { OvieListSuggestionsCaption } from './ovie-list-table-columns';
import { TriageDeck } from './TriageDeck';

type Mode = 'list' | 'triage';

function precisionLabel(precision: ReturnType<typeof suggestionPrecision>) {
  if (precision.precision === null) return 'No suggestion decisions yet';
  const percent = Math.round(precision.precision * 100);
  return `${percent}% of suggestions kept (${precision.accepted} of ${precision.accepted + precision.rejected})`;
}

function AddCreatorSearch({
  memberIds,
  busy,
  onAdd,
}: {
  readonly memberIds: ReadonlySet<string>;
  readonly busy: boolean;
  readonly onAdd: (creator: ListCreator) => void;
}) {
  const [query, setQuery] = useState('');
  const results = useOvieListCreatorSearchQuery(query);
  const creators = (results.data?.creators ?? []).filter(
    creator => !memberIds.has(creator.id)
  );
  return (
    <div className='border-b border-subtle px-4 py-2'>
      <TableSearchBar
        value={query}
        onChange={setQuery}
        placeholder='Find a creator to add'
        className='max-w-md'
      />
      {query.trim().length >= 2 ? (
        <ul aria-label='Creator Search Results' className='mt-2 space-y-1'>
          {results.isError ? (
            <li className='text-xs text-secondary-token'>
              Search failed. Edit the query to retry.
            </li>
          ) : null}
          {results.isSuccess && creators.length === 0 ? (
            <li className='text-xs text-tertiary-token'>No creators match.</li>
          ) : null}
          {creators.slice(0, 6).map(creator => (
            <li
              key={creator.id}
              className='flex min-h-8 items-center justify-between gap-3'
            >
              <span className='min-w-0 truncate text-app text-primary-token'>
                {creator.displayName?.trim() || `@${creator.username}`}
              </span>
              <Button
                size='sm'
                variant='ghost'
                disabled={busy}
                onClick={() => onAdd(creator)}
              >
                Add
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/**
 * /app/ov/lists/[id]: one list on the shared data grid with ratings, favorites,
 * Jovie suggestions, and triage mode for training labels.
 */
export function OvieListWorkspace({ listId }: { readonly listId: string }) {
  const query = useOvieListDetailQuery(listId);
  const actions = useOvieListActionsMutation();
  const suggest = useSuggestOvieListMutation(listId);
  const [mode, setMode] = useState<Mode>('list');
  const detail = query.data;

  const creatorsById = useMemo(
    () => new Map((detail?.creators ?? []).map(c => [c.id, c])),
    [detail?.creators]
  );
  const members = useMemo(
    () => (detail?.list.members ?? []).filter(m => m.state === 'member'),
    [detail?.list.members]
  );
  const suggestions = useMemo(
    () => (detail ? pendingSuggestions(detail.list) : []),
    [detail]
  );
  const memberIds = useMemo(
    () => new Set((detail?.list.members ?? []).map(m => m.creatorId)),
    [detail?.list.members]
  );

  const run = useCallback(
    (batch: readonly ClientListAction[]) =>
      actions.mutate(
        { listId, actions: batch },
        { onError: error => toast.error(getListErrorMessage(error)) }
      ),
    [actions, listId]
  );

  const requestSuggestions = () =>
    suggest.mutate(undefined, {
      onSuccess: ({ list }) => {
        const count = pendingSuggestions(list).length;
        if (count === 0) {
          toast.info(
            'Rate or favorite at least two creators so Jovie can learn this list.'
          );
        } else {
          setMode('triage');
        }
      },
      onError: error => toast.error(getListErrorMessage(error)),
    });

  const memberRows = useMemo(
    () =>
      buildOvieListMemberRows({
        listId,
        members,
        creatorsById,
      }),
    [creatorsById, listId, members]
  );

  const suggestionRows = useMemo(
    () =>
      buildOvieListMemberRows({
        listId,
        members: suggestions,
        creatorsById,
      }),
    [creatorsById, listId, suggestions]
  );

  if (query.isPending) {
    return (
      <PageShell frame='none' contentPadding='none' surfaceMode='table'>
        <OvieListMembersTable
          rows={[]}
          busy={false}
          isLoading
          onRunActions={() => undefined}
          emptyState={null}
        />
      </PageShell>
    );
  }

  if (!detail) {
    return (
      <PageShell frame='none' contentPadding='none' surfaceMode='table'>
        <TableEmptyState
          icon={<AlertTriangle className='h-5 w-5' aria-hidden='true' />}
          heading='List unavailable'
          description='This list could not load. It may have been deleted.'
          variant='error'
          action={{ label: 'Retry', onClick: () => void query.refetch() }}
        />
      </PageShell>
    );
  }

  const busy = actions.isPending;
  const suggestBatchKey = detail.list.labels.filter(
    label => label.signal === 'suggest'
  ).length;
  const precision = suggestionPrecision(detail.list);

  const listToolbarStart = (
    <div className='flex items-center gap-0.5'>
      <PageToolbarTabButton
        label={`List ${members.length}`}
        active={mode === 'list'}
        onClick={() => setMode('list')}
      />
      <PageToolbarTabButton
        label={`Triage ${suggestions.length}`}
        active={mode === 'triage'}
        onClick={() => setMode('triage')}
      />
    </div>
  );

  return (
    <PageShell
      frame='none'
      contentPadding='none'
      surfaceMode='table'
      data-testid='ovie-list-page'
      contentClassName='flex min-h-0 flex-col'
    >
      <AdminTableSubheader
        className='shrink-0 border-b border-(--app-shell-frame-seam)'
        start={listToolbarStart}
        end={
          <div className='flex items-center gap-2'>
            <span
              className='text-xs tabular-nums text-tertiary-token'
              data-testid='suggestion-precision'
            >
              {precisionLabel(precision)}
            </span>
            <PageToolbarActionButton
              label={suggest.isPending ? 'Suggesting' : 'Suggest More'}
              icon={<Sparkles className='h-3.5 w-3.5' aria-hidden='true' />}
              disabled={suggest.isPending}
              onClick={requestSuggestions}
            />
          </div>
        }
      />
      <div className='min-h-0 flex-1 overflow-y-auto'>
        {mode === 'triage' ? (
          suggestions.length > 0 ? (
            <TriageDeck
              key={suggestBatchKey}
              suggestions={suggestions}
              creatorsById={creatorsById}
              busy={busy}
              onDecide={run}
            />
          ) : (
            <TableEmptyState
              icon={<Sparkles className='h-5 w-5' aria-hidden='true' />}
              heading='Nothing to triage'
              description='Jovie suggests creators once you rate or favorite at least two on this list.'
              action={{ label: 'Suggest More', onClick: requestSuggestions }}
            />
          )
        ) : (
          <>
            <AddCreatorSearch
              memberIds={memberIds}
              busy={busy}
              onAdd={creator => run([{ type: 'add', creatorId: creator.id }])}
            />
            {members.length === 0 ? (
              <TableEmptyState
                icon={<Users className='h-5 w-5' aria-hidden='true' />}
                heading={`${detail.list.name} is empty`}
                description='Add creators above. Rate and favorite a few so Jovie can learn what belongs here.'
              />
            ) : (
              <OvieListMembersTable
                rows={memberRows}
                busy={busy}
                onRunActions={(id, batch) => run(batch)}
                emptyState={
                  <TableEmptyState
                    icon={<Users className='h-5 w-5' aria-hidden='true' />}
                    heading='No creators match your search'
                  />
                }
              />
            )}
            {suggestions.length > 0 ? (
              <>
                <OvieListSuggestionsCaption>
                  Suggested By Jovie
                </OvieListSuggestionsCaption>
                <OvieListMembersTable
                  rows={suggestionRows}
                  busy={busy}
                  enableRemove={false}
                  onRunActions={(_id, batch) => run(batch)}
                  testId='ovie-list-suggestions-table'
                  emptyState={null}
                />
              </>
            ) : null}
          </>
        )}
      </div>
    </PageShell>
  );
}
