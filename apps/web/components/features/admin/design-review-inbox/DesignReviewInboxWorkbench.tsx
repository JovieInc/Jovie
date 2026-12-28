'use client';

import { Badge, Button } from '@jovie/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { AdminDataTable } from '@/components/features/admin/table/AdminDataTable';
import { ContentSurfaceCard } from '@/components/molecules/ContentSurfaceCard';
import type { DesignReviewInboxItem } from '@/lib/ovie/design-review-inbox/contract';
import { DESIGN_REVIEW_FEEDBACK_CONTRACT } from '@/lib/ovie/design-review-inbox/contract';
import { postInboxDecision } from '@/lib/ovie/post-inbox-decision';
import type { ReviewInboxCandidate } from '@/lib/ovie/review-inbox/contract';
import { FREQUENT_CACHE } from '@/lib/queries/cache-strategies';
import { type ColumnDef, createColumnHelper } from '@/lib/tanstack-table';
import {
  ReviewCanvas,
  type ReviewCanvasDraft,
} from '../review-inbox/ReviewCanvas';

interface DesignReviewListResponse {
  readonly items: readonly DesignReviewInboxItem[];
  readonly selected: DesignReviewInboxItem | null;
}

async function fetchDesignReview(
  selectedId: string | null,
  signal?: AbortSignal
) {
  const query = selectedId ? `?item=${encodeURIComponent(selectedId)}` : '';
  const response = await fetch(`/api/ovie/design-review${query}`, {
    cache: 'no-store',
    signal,
  });
  if (!response.ok) throw new Error('Design review inbox could not load.');
  return (await response.json()) as DesignReviewListResponse;
}

async function postFeedback(body: Record<string, unknown>) {
  const response = await postInboxDecision({
    url: '/api/ovie/design-review',
    body,
  });
  const json = await response.json();
  if (!response.ok) {
    throw new Error(
      typeof json.message === 'string' ? json.message : 'Feedback failed.'
    );
  }
  return json;
}

const columnHelper = createColumnHelper<DesignReviewInboxItem>();

function toCandidate(item: DesignReviewInboxItem): ReviewInboxCandidate {
  return {
    revision: item.revision,
    label: item.captureLabel,
    src: item.src,
    width: item.width,
    height: item.height,
    contentDigest: item.contentDigest,
  };
}

export function DesignReviewInboxWorkbench({
  initialItemId,
}: Readonly<{ initialItemId?: string | null }>) {
  const [selectedId, setSelectedId] = useState<string | null>(
    initialItemId ?? null
  );

  const query = useQuery({
    queryKey: ['ovie', 'design-review-inbox', selectedId],
    queryFn: ({ signal }) => fetchDesignReview(selectedId, signal),
    ...FREQUENT_CACHE,
  });

  const mutation = useMutation({ mutationFn: postFeedback });

  const items = query.data?.items ?? [];
  const activeId =
    selectedId ?? query.data?.selected?.id ?? items[0]?.id ?? null;
  const selected =
    items.find(item => item.id === activeId) ?? query.data?.selected ?? null;

  const columns = useMemo(
    () =>
      [
        columnHelper.accessor('title', {
          header: 'Surface',
          cell: ({ row }) => (
            <span className='font-medium text-primary-token'>
              {row.original.title}
            </span>
          ),
        }),
        columnHelper.accessor('viewport', {
          header: 'Viewport',
          cell: ({ getValue }) => (
            <span className='capitalize text-secondary-token'>
              {getValue()}
            </span>
          ),
        }),
        columnHelper.accessor(row => row.linear.identifier, {
          id: 'linear',
          header: 'Linear',
          cell: ({ row }) => (
            <a
              href={row.original.linear.url}
              className='text-secondary-token hover:text-primary-token'
              target='_blank'
              rel='noreferrer'
              onClick={event => event.stopPropagation()}
            >
              {row.original.linear.identifier}
            </a>
          ),
        }),
        columnHelper.accessor(row => row.pr?.number ?? null, {
          id: 'pr',
          header: 'PR',
          cell: ({ row }) =>
            row.original.pr ? (
              <a
                href={row.original.pr.url}
                className='tabular-nums text-secondary-token hover:text-primary-token'
                target='_blank'
                rel='noreferrer'
                onClick={event => event.stopPropagation()}
              >
                #{row.original.pr.number}
              </a>
            ) : (
              <span className='text-tertiary-token'>Not linked</span>
            ),
        }),
        columnHelper.accessor('source', {
          header: 'Source',
          cell: ({ getValue }) => (
            <Badge size='sm' variant='secondary'>
              {getValue() === 'pr-visual-review' ? 'PR capture' : 'Storybook'}
            </Badge>
          ),
        }),
      ] as ColumnDef<DesignReviewInboxItem>[],
    []
  );

  async function sendFeedback(draft: ReviewCanvasDraft) {
    if (!selected) return;
    await mutation.mutateAsync({
      contract: DESIGN_REVIEW_FEEDBACK_CONTRACT,
      itemId: selected.id,
      actionId: crypto.randomUUID(),
      pins: draft.pins,
      strokes: draft.strokes,
      ...(draft.comment ? { notes: draft.comment } : {}),
    });
  }

  if (query.isPending) {
    return (
      <p className='text-sm text-secondary-token'>Loading design captures…</p>
    );
  }
  if (query.isError) {
    return (
      <div role='alert' className='space-y-2 text-sm text-error'>
        <p>{query.error.message}</p>
        <Button
          type='button'
          variant='secondary'
          size='sm'
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          Retry
        </Button>
      </div>
    );
  }

  return (
    <section
      className='grid gap-4 lg:grid-cols-2'
      data-testid='design-review-inbox-workbench'
      aria-busy={mutation.isPending}
    >
      <ContentSurfaceCard className='min-w-0' intent='collection'>
        <div className='p-3'>
          <AdminDataTable
            data={[...items]}
            columns={columns}
            getRowId={row => row.id}
            onRowClick={row => setSelectedId(row.id)}
            rowSelection={activeId ? { [activeId]: true } : {}}
            aria-label='Design Review Captures'
            emptyState={
              <p className='p-4 text-sm text-secondary-token'>
                No code-rendered captures are queued.
              </p>
            }
          />
        </div>
      </ContentSurfaceCard>

      <div className='min-w-0 space-y-3'>
        {mutation.isError ? (
          <p className='text-xs text-error' role='alert'>
            {mutation.error.message}
          </p>
        ) : null}
        {mutation.isSuccess && mutation.data?.receipt ? (
          <p className='text-xs text-secondary-token' role='status'>
            Feedback sent. Linear:{' '}
            {mutation.data.receipt.delivery.linear === 'sent'
              ? 'posted'
              : mutation.data.receipt.delivery.linear}
            . PR:{' '}
            {mutation.data.receipt.delivery.pr === 'sent'
              ? 'posted'
              : mutation.data.receipt.delivery.pr}
            .
          </p>
        ) : null}
        {selected ? (
          <ContentSurfaceCard intent='selectable'>
            <div className='space-y-3 p-3'>
              <div className='space-y-1'>
                <h2 className='text-balance text-sm font-semibold text-primary-token'>
                  {selected.title}
                </h2>
                <p className='text-xs text-secondary-token'>
                  {selected.captureLabel} · {selected.route}
                </p>
              </div>
              <ReviewCanvas
                key={`${selected.id}:${selected.contentDigest}`}
                asset={toCandidate(selected)}
                marks={{ pins: [], strokes: [] }}
                busy={mutation.isPending}
                saveLabel='Send to Linear & PR'
                onSave={sendFeedback}
              />
            </div>
          </ContentSurfaceCard>
        ) : (
          <p className='text-sm text-secondary-token'>
            Select a capture to annotate.
          </p>
        )}
      </div>
    </section>
  );
}
