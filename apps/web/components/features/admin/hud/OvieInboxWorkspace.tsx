'use client';
// @coverage-via apps/web/components/features/admin/hud/OvieInbox.workspace.test.tsx

import { type ReactNode, useState } from 'react';
import { DrawerButton } from '@/components/molecules/drawer';
import { evidenceLabel } from '@/lib/ovie/decision-card-view';
import type { OvieInboxCase } from '@/lib/ovie/inbox';
import { cn } from '@/lib/utils';
import { OvieInboxQueueList } from './OvieInboxQueueList';

/**
 * The full Inbox: every case on the left, the selected document on the right.
 * Narrow screens show one pane at a time; a deep link opens its document.
 */
export function OvieInboxWorkspace({
  cases,
  item,
  now,
  busy,
  loading,
  countLabel,
  issueHref,
  initiallyOpen,
  listFooter,
  sourceIssues,
  notices,
  actions,
  children,
  onSelect,
  onSkip,
  onRefresh,
}: {
  readonly cases: readonly OvieInboxCase[];
  readonly item?: OvieInboxCase;
  readonly now: number;
  readonly busy: boolean;
  readonly loading: boolean;
  readonly countLabel?: string;
  readonly issueHref: string | null;
  readonly initiallyOpen: boolean;
  readonly listFooter?: ReactNode;
  readonly sourceIssues?: ReactNode;
  readonly notices?: ReactNode;
  readonly actions?: ReactNode;
  readonly children: ReactNode;
  readonly onSelect: (id: string) => void;
  readonly onSkip: () => void;
  readonly onRefresh: () => void;
}) {
  const [documentOpen, setDocumentOpen] = useState(initiallyOpen);
  const empty = cases.length === 0;
  const reading = documentOpen || empty;
  return (
    <div
      data-testid='ovie-inbox'
      className='flex min-h-0 flex-1 flex-col lg:flex-row'
    >
      <section
        aria-label='Inbox List'
        data-testid='ovie-inbox-list-pane'
        className={cn(
          'min-h-0 min-w-0 flex-1 flex-col lg:flex lg:w-80 lg:flex-none lg:border-r lg:border-subtle lg:pr-2 xl:w-96',
          reading ? 'hidden' : 'flex'
        )}
      >
        <div className='flex h-10 shrink-0 items-center justify-between gap-3 px-3'>
          <p
            role='status'
            className='text-pretty text-xs tabular-nums text-secondary-token'
          >
            {countLabel}
          </p>
          <DrawerButton
            type='button'
            tone='ghost'
            disabled={busy}
            onClick={onRefresh}
          >
            Refresh
          </DrawerButton>
        </div>
        <div className='min-h-0 flex-1 overflow-y-auto overscroll-contain'>
          {empty ? null : (
            <OvieInboxQueueList
              cases={cases}
              selectedId={item?.id}
              now={now}
              onSelect={onSelect}
              onOpen={id => {
                onSelect(id);
                setDocumentOpen(true);
              }}
            />
          )}
        </div>
        <div className='shrink-0 space-y-2 px-3 py-2'>{listFooter}</div>
      </section>
      <section
        aria-label='Inbox Document'
        data-testid='ovie-inbox-document-pane'
        className={cn(
          'min-h-0 min-w-0 flex-1 flex-col lg:flex',
          reading ? 'flex' : 'hidden'
        )}
      >
        <div className='flex h-10 shrink-0 items-center gap-2 px-4'>
          <DrawerButton
            type='button'
            tone='ghost'
            className='lg:hidden'
            disabled={empty && busy}
            onClick={empty ? onRefresh : () => setDocumentOpen(false)}
          >
            {empty ? 'Refresh' : 'Back'}
          </DrawerButton>
          {issueHref ? (
            <a
              href={issueHref}
              target='_blank'
              rel='noopener noreferrer'
              className='text-xs text-tertiary-token hover:text-primary-token'
            >
              {evidenceLabel(issueHref)}
            </a>
          ) : null}
          {item && cases.length > 1 ? (
            <DrawerButton
              type='button'
              tone='ghost'
              className='ml-auto'
              disabled={busy}
              onClick={onSkip}
            >
              Skip
            </DrawerButton>
          ) : null}
        </div>
        <div
          // A new case starts at its top, not where the last one was left.
          key={item?.id}
          data-testid='ovie-inbox-scrollport'
          className='min-h-0 flex-1 overflow-y-auto overscroll-contain'
        >
          <div
            className='mx-auto w-full max-w-3xl space-y-3 px-4 pb-10 pt-4'
            aria-busy={loading}
          >
            {children}
            {empty ? <div className='lg:hidden'>{sourceIssues}</div> : null}
          </div>
        </div>
        {/* Outside the scroller: a long document never hides the decision. */}
        <div className='shrink-0 space-y-2 px-4 py-3 empty:hidden'>
          {notices}
          {actions}
        </div>
      </section>
    </div>
  );
}
