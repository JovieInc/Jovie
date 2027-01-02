'use client';

import { Button, NativeSelect } from '@jovie/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { AdminStepUp } from '@/features/admin/AdminStepUp';
import {
  PICKS,
  type ScoutCommand,
  type ScoutRow,
  scoutScore,
} from '@/lib/leads/scout';
import type { AdminLead } from '@/lib/queries';
import { fetchWithTimeout, isForbiddenError } from '@/lib/queries/fetch';
import { queryKeys } from '@/lib/queries/keys';
import { ScoutReviewPanel } from './ScoutReviewPanel';

const route = '/api/admin/leads/scout';

async function load(ids: string[], signal: AbortSignal) {
  const rows: ScoutRow[] = [];
  for (let i = 0; i < ids.length; i += 20) {
    const params = new URLSearchParams();
    for (const id of ids.slice(i, i + 20)) params.append('id', id);
    const page = await fetchWithTimeout<{ rows: ScoutRow[] }>(
      `${route}?${params}`,
      { signal }
    );
    rows.push(...page.rows);
  }
  return rows;
}

function Score({
  label,
  value,
}: {
  readonly label: string;
  readonly value: number;
}) {
  return (
    <span className='flex items-center gap-1 text-app tabular-nums text-secondary-token'>
      <span>{label}</span>
      <strong className='text-primary-token'>{value}</strong>
      <span aria-hidden className='flex gap-0.5'>
        {[1, 2, 3, 4, 5].map(n => (
          <span
            key={n}
            className={`size-1.5 rounded-full ${n <= value ? 'bg-current' : 'bg-surface-3'}`}
          />
        ))}
      </span>
    </span>
  );
}

export default function LeadScout({
  leads,
  search,
  more,
  loadMore,
  loadingMore,
}: {
  readonly leads: AdminLead[];
  readonly search: string;
  readonly more: boolean;
  readonly loadMore: () => void;
  readonly loadingMore: boolean;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const [stage, setStage] = useState('review');
  const [purpose, setPurpose] = useState('');
  const ids = leads.map(lead => lead.id);
  const reviews = useQuery({
    queryKey: [...queryKeys.admin.leads.all(), 'scout', ids],
    queryFn: ({ signal }) => load(ids, signal),
    refetchOnWindowFocus: false,
    gcTime: 0,
    retry: false,
  });
  const save = useMutation({
    mutationFn: (command: ScoutCommand) =>
      fetchWithTimeout(route, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(command),
      }),
    retry: false,
    onSuccess: async () => {
      await reviews.refetch();
    },
  });
  if (reviews.isPending)
    return (
      <p className='p-4 text-app' role='status'>
        Loading evidence…
      </p>
    );
  if (reviews.isError)
    return (
      <div role='alert' className='space-y-2 p-4 text-app'>
        {isForbiddenError(reviews.error) ? (
          <AdminStepUp />
        ) : (
          <>
            <p>Could not load evidence.</p>
            <Button variant='secondary' onClick={() => reviews.refetch()}>
              Retry
            </Button>
          </>
        )}
      </div>
    );
  const byId = new Map(leads.map(lead => [lead.id, lead]));
  const term = search.trim().toLowerCase();
  const rows = reviews.data
    .flatMap(row => {
      const lead = byId.get(row.leadId);
      if (!lead || (purpose && row.pick?.purpose !== purpose)) return [];
      if (
        (stage === 'review' && row.excluded) ||
        (stage === 'out' && !row.excluded) ||
        (stage === 'drafted' && !row.lastDraft)
      )
        return [];
      if (
        ![lead.linktreeHandle, lead.displayName].some(value =>
          value?.toLowerCase().includes(term)
        )
      )
        return [];
      return [{ row, lead, ...scoutScore(row.facts, row.today) }];
    })
    .sort(
      (a, b) =>
        b.spending - a.spending ||
        b.momentum - a.momentum ||
        a.lead.linktreeHandle.localeCompare(b.lead.linktreeHandle)
    );
  const chosen = rows.find(item => item.row.leadId === selected);
  const current = chosen ?? rows[0];
  const busy = save.isPending || reviews.isFetching;
  return (
    <section aria-label='Artist Scout' className='text-sm text-primary-token'>
      <div className='flex flex-wrap items-end gap-3 border-b border-subtle p-4'>
        <div className='mr-auto'>
          <h2 className='text-balance text-base font-semibold'>
            {rows.length} {rows.length === 1 ? 'artist' : 'artists'}
            {stage === 'review' ? ' to review' : ''}
          </h2>
          <p className='text-pretty text-app text-secondary-token'>
            Loaded artists by Spending, then Momentum. Counts, not odds of
            paying.
          </p>
        </div>
        <NativeSelect
          label='Stage'
          placeholder='All'
          value={stage}
          onChange={e => setStage(e.target.value)}
          options={[
            { value: 'review', label: 'To Review' },
            { value: 'drafted', label: 'Drafted' },
            { value: 'out', label: 'Left Out' },
          ]}
        />
        <NativeSelect
          label='Picked For'
          placeholder='All tests'
          value={purpose}
          onChange={e => setPurpose(e.target.value)}
          options={PICKS.map(value => ({ value, label: value }))}
        />
      </div>
      <div className='grid lg:grid-cols-2'>
        <div
          className={`min-w-0 divide-y divide-subtle ${chosen ? 'hidden lg:block' : ''}`}
        >
          {!rows.length && (
            <p className='p-4 text-secondary-token'>No loaded artists match.</p>
          )}
          {rows.map(({ lead, row, spending, momentum }) => (
            <div
              key={lead.id}
              className={`flex items-center gap-3 p-4 ${current?.lead.id === lead.id ? 'lg:bg-surface-2' : ''}`}
            >
              <div className='min-w-0 flex-1'>
                <div className='truncate font-medium'>
                  {lead.displayName || lead.linktreeHandle}
                </div>
                <div className='truncate text-app text-secondary-token'>
                  @{lead.linktreeHandle} · {row.pick?.purpose ?? 'Not picked'}
                </div>
                <div className='mt-1 flex flex-wrap gap-x-3 gap-y-1'>
                  <Score label='Spending' value={spending} />
                  <Score label='Momentum' value={momentum} />
                </div>
              </div>
              <Button
                variant='secondary'
                disabled={busy}
                aria-pressed={selected === lead.id}
                onClick={() => {
                  save.reset();
                  setSelected(lead.id);
                }}
              >
                Review
                <span className='sr-only'>
                  {lead.displayName} @{lead.linktreeHandle}
                </span>
              </Button>
            </div>
          ))}
          {more && (
            <div className='p-3'>
              <Button
                variant='secondary'
                disabled={busy || loadingMore}
                onClick={loadMore}
              >
                {loadingMore ? 'Loading…' : 'Load more artists'}
              </Button>
            </div>
          )}
        </div>
        {current && (
          <div
            className={`min-w-0 p-4 lg:border-l lg:border-subtle ${chosen ? '' : 'hidden lg:block'}`}
          >
            <Button
              variant='ghost'
              className='mb-3 lg:hidden'
              onClick={() => setSelected(null)}
            >
              Back To Artists
            </Button>
            <ScoutReviewPanel
              key={`${current.lead.id}:${current.row.revision}`}
              lead={current.lead}
              row={current.row}
              save={save.mutate}
              busy={busy}
            />
            {save.isError && (
              <div role='alert' className='space-y-2 py-2 text-app text-error'>
                <p>{save.error.message}</p>
                <Button
                  variant='secondary'
                  onClick={() => {
                    save.reset();
                    void reviews.refetch();
                  }}
                >
                  Reload Review
                </Button>
              </div>
            )}
            <p role='status' className='text-app text-secondary-token'>
              {save.isPending
                ? 'Saving…'
                : save.isSuccess
                  ? 'Saved. Nothing was sent.'
                  : ''}
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
