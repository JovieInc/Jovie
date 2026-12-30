'use client';

import { Button } from '@jovie/ui';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
} from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { type KeyboardEvent, useState } from 'react';
import { APP_ROUTES } from '@/constants/routes';
import { openCurrentOvieInBrowser } from '@/lib/desktop/electron-bridge';
import {
  decisionCardThumbnail,
  decisionCardView,
} from '@/lib/ovie/decision-card-view';
import { discussDecisionHref } from '@/lib/ovie/discuss-decision';
import {
  activeInboxPreview,
  operatorInboxCount,
} from '@/lib/ovie/operator-inbox-preview';
import { useNowMinute } from './useNowMinute';
import {
  isOvieInboxAccessDenied,
  isSwipeDecision,
  useOvieInboxDecisions,
} from './useOvieInboxDecisions';

function Thumbnail({ src }: Readonly<{ readonly src: string }>) {
  const [broken, setBroken] = useState(false);
  if (broken) return null;
  return (
    <a
      href={src}
      target='_blank'
      rel='noopener noreferrer'
      aria-label='Open Screenshot'
      className='size-10 shrink-0 overflow-hidden rounded-md border border-subtle bg-surface-0'
    >
      <Image
        src={src}
        alt=''
        width={40}
        height={40}
        unoptimized
        className='size-full object-cover'
        data-testid='ovie-composer-dock-thumbnail'
        onError={() => setBroken(true)}
      />
    </a>
  );
}

/** The shared Operator queue, browsable without making a decision. */
export function OvieComposerDock() {
  const now = useNowMinute();
  const [collapsed, setCollapsed] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const { query, error, failure, decideNow } = useOvieInboxDecisions({
    includeOperatorAsks: true,
  });
  const pending = query.data?.cases ?? [];
  const index = activeInboxPreview(pending, selectedId);
  const item = pending[index];
  if (!item || isOvieInboxAccessDenied(query.error)) return null;
  if (selectedId === null) setSelectedId(item.id);

  function browse(delta: number) {
    const next = pending[(index + delta + pending.length) % pending.length];
    if (next) setSelectedId(next.id);
  }
  function browseWithKeyboard(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
      return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    browse(event.key === 'ArrowLeft' ? -1 : 1);
  }

  // Cases that need evidence, notes, or a written answer keep their Inbox UI.
  const inlineDecision =
    isSwipeDecision(item) &&
    !item.buyerScreenshot &&
    !query.isRefetchError &&
    item.decisionTarget?.kind !== 'design';
  // The asker already listed the answers, so one press can give one.
  const answers = query.isRefetchError ? [] : (item.answers ?? []);
  const inboxHref = `${APP_ROUTES.ADMIN_INBOX}?case=${encodeURIComponent(item.id)}`;
  const view = decisionCardView(item, now);
  const thumbnail =
    item.buyerScreenshot?.href ?? decisionCardThumbnail(item.evidence);
  const failed = failure?.item.id === item.id ? failure : null;
  // A card that asks Tim says plainly what each answer does (2026-11-22: the
  // dock showed only "Approves in 4m" over a bare Approve button).
  const approveDoes =
    (view.fallback?.decision === 'approve' ? view.fallback.summary : null) ??
    item.recommendation.trim();
  const deadline = view.fallback
    ? `If you don't answer, it ${view.fallback.decision === 'approve' ? 'approves' : 'rejects'} ${view.fallback.relative ?? 'now'}.`
    : null;
  const count = operatorInboxCount(query.data, query.isRefetchError);
  const openInBrowser = failed?.offerBrowser ? (
    <Button
      type='button'
      variant='ghost'
      size='sm'
      onClick={() => void openCurrentOvieInBrowser()}
    >
      Open In Browser
    </Button>
  ) : null;

  return (
    <section
      aria-label='Operator Inbox Preview'
      data-testid='ovie-composer-dock'
      data-collapsed={collapsed ? 'true' : undefined}
      className='mb-2 flex flex-col gap-2 rounded-xl border border-subtle bg-surface-1 px-3 py-2'
    >
      <div className='flex min-w-0 items-center gap-2'>
        <p
          className='shrink-0 text-xs font-medium tabular-nums text-tertiary-token'
          data-testid='ovie-composer-dock-count'
        >
          {`${index + 1} of ${count?.badge ?? pending.length}`}
          <span className='sr-only'> · {count?.label}</span>
        </p>
        {collapsed ? (
          <p className='min-w-0 flex-1 truncate text-xs tabular-nums text-secondary-token'>
            {view.decision}
          </p>
        ) : (
          <span className='flex-1' />
        )}
        {pending.length > 1 ? (
          <div className='flex shrink-0 items-center'>
            <Button
              type='button'
              variant='ghost'
              size='icon'
              className='size-11 sm:size-8'
              aria-label='Previous Inbox Case'
              onClick={() => browse(-1)}
              onKeyDown={browseWithKeyboard}
            >
              <ChevronLeft className='size-4' aria-hidden='true' />
            </Button>
            <Button
              type='button'
              variant='ghost'
              size='icon'
              className='size-11 sm:size-8'
              aria-label='Next Inbox Case'
              onClick={() => browse(1)}
              onKeyDown={browseWithKeyboard}
            >
              <ChevronRight className='size-4' aria-hidden='true' />
            </Button>
          </div>
        ) : null}
        <Button
          type='button'
          variant='ghost'
          size='icon'
          className='-mr-1 size-11 shrink-0 sm:size-8'
          aria-expanded={!collapsed}
          aria-label={collapsed ? 'Expand Ask' : 'Collapse Ask'}
          onClick={() => setCollapsed(value => !value)}
        >
          {collapsed ? (
            <ChevronUp className='size-4' aria-hidden='true' />
          ) : (
            <ChevronDown className='size-4' aria-hidden='true' />
          )}
        </Button>
      </div>
      {error ? (
        <p role='alert' className='text-pretty text-xs text-error'>
          {error}
        </p>
      ) : null}
      {collapsed ? null : (
        <div className='flex items-start gap-3' key={item.id}>
          {thumbnail ? <Thumbnail key={thumbnail} src={thumbnail} /> : null}
          <div className='flex min-w-0 flex-1 flex-col gap-0.5'>
            <h3
              className='line-clamp-2 text-pretty text-sm font-medium leading-5 text-primary-token'
              data-testid='ovie-composer-dock-title'
            >
              {view.decision}
            </h3>
            {failed ? (
              <p role='alert' className='text-pretty text-xs text-error'>
                {failed.message}
              </p>
            ) : !inlineDecision ? (
              <p className='line-clamp-2 text-xs text-secondary-token'>
                {item.recommendation}
              </p>
            ) : (
              <>
                {approveDoes ? (
                  <p
                    className='line-clamp-2 text-xs text-secondary-token'
                    data-testid='ovie-composer-dock-approve-does'
                  >
                    {`Approve: ${approveDoes}`}
                  </p>
                ) : null}
                <p
                  className='truncate text-xs text-secondary-token'
                  data-testid='ovie-composer-dock-reject-does'
                >
                  Reject: it does not go ahead.
                </p>
                {deadline ? (
                  <p className='truncate text-xs text-tertiary-token'>
                    {deadline}
                  </p>
                ) : null}
              </>
            )}
          </div>
        </div>
      )}
      {collapsed ? null : !inlineDecision ? (
        <div className='flex min-h-8 flex-wrap items-center justify-between gap-2'>
          <Button asChild variant='ghost' size='sm' className='-ml-2.5'>
            <Link href={inboxHref}>Review in Inbox</Link>
          </Button>
          {answers.length > 0 ? (
            <div className='flex flex-wrap items-center justify-end gap-2'>
              {failed ? (
                <>
                  {openInBrowser}
                  <Button
                    type='button'
                    variant='secondary'
                    size='sm'
                    onClick={() =>
                      void decideNow(item, failed.decision, failed.notes)
                    }
                  >
                    Retry
                  </Button>
                </>
              ) : (
                answers.map(answer => (
                  <Button
                    key={answer}
                    type='button'
                    variant='secondary'
                    size='sm'
                    onClick={() => void decideNow(item, 'approve', answer)}
                    data-testid='ovie-composer-dock-answer'
                  >
                    {answer}
                  </Button>
                ))
              )}
            </div>
          ) : null}
        </div>
      ) : (
        <div className='flex min-h-8 items-center justify-between gap-2'>
          <Button asChild variant='ghost' size='sm' className='-ml-2.5'>
            <Link
              href={discussDecisionHref(item.id)}
              data-testid='ovie-composer-dock-discuss'
            >
              Discuss
            </Link>
          </Button>
          <div className='flex items-center gap-2'>
            {openInBrowser}
            <Button
              type='button'
              variant='secondary'
              size='sm'
              onClick={() =>
                void decideNow(item, failed ? failed.decision : 'reject')
              }
              data-testid='ovie-composer-dock-reject'
              hidden={failed !== null}
            >
              Reject
            </Button>
            <Button
              type='button'
              variant='primary'
              size='sm'
              onClick={() =>
                void decideNow(
                  item,
                  failed ? failed.decision : 'approve',
                  failed?.notes
                )
              }
              data-testid='ovie-composer-dock-approve'
            >
              {failed ? 'Retry' : 'Approve'}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
