'use client';
// @coverage-via apps/web/components/features/admin/hud/OvieInbox.markdown.test.tsx

import { Button, LoadingSkeleton, Textarea } from '@jovie/ui';
import dynamic from 'next/dynamic';
import { useId, useState } from 'react';
import { FounderReviewRecorder } from '@/components/features/opportunity-inbox/FounderReviewRecorder';
import { ContentSurfaceCard } from '@/components/molecules/ContentSurfaceCard';
import { DrawerButton } from '@/components/molecules/drawer';
import { EmptyState } from '@/components/molecules/EmptyState';
import { openCurrentOvieInBrowser } from '@/lib/desktop/electron-bridge';
import { decisionCardView } from '@/lib/ovie/decision-card-view';
import { discussDecisionHref } from '@/lib/ovie/discuss-decision';
import {
  redactFilesystemPaths,
  summarizeSourceIssues,
} from '@/lib/ovie/home/operator-copy';
import type { OvieInboxCase } from '@/lib/ovie/inbox';
import { isOperatorInboxInlineImageRef } from '@/lib/ovie/linear-inbox-body';
import { operatorInboxCount } from '@/lib/ovie/operator-inbox-preview';
import { CertificationReviewCard } from '../certifications/CertificationReviewCard';
import {
  DecisionCard,
  type DecisionCardStatus,
} from '../decision-card/DecisionCard';
import { MoreProofRequest } from './MoreProofRequest';
import { OvieInboxMarkdownImage } from './OvieInboxMarkdownImage';
import { useNowMinute } from './useNowMinute';
import {
  isOvieInboxAccessDenied,
  isSwipeDecision,
  type OvieInboxFailure,
  useOvieInboxDecisions,
} from './useOvieInboxDecisions';

const OvieInboxBody = dynamic(
  () =>
    import('./OvieInboxBody').then(module => ({
      default: module.OvieInboxBody,
    })),
  {
    loading: () => (
      <div className='mt-2' data-testid='ovie-inbox-body-loading'>
        <LoadingSkeleton />
      </div>
    ),
  }
);

const FOUNDER_NOTE_TARGET = {
  type: 'founder-note',
  id: 'founder-brain-dump',
  title: 'Inbox Brain Dump',
  sourceKind: 'founder.brain_dump',
  category: 'note',
} as const;

export function OvieInbox({
  caseId,
  showHeading = true,
  showQueue = false,
}: {
  readonly caseId?: string;
  readonly showHeading?: boolean;
  readonly showQueue?: boolean;
}) {
  const [selection, setSelection] = useState<string>();
  const [captureOpen, setCaptureOpen] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const decisionNoteId = useId();
  const now = useNowMinute();
  const { query, submitting, error, receipt, failure, decide, decideNow } =
    useOvieInboxDecisions({ includeOperatorAsks: showQueue });
  // Only a refresh the operator asked for disables controls. Background
  // refetches (window focus) must not toggle disabled ink: axe samples
  // buttons mid-fade (JOV-8068) and the HUD screenshot gate failed on
  // Refresh at 2.92:1.
  const [refreshing, setRefreshing] = useState(false);
  const busy = submitting || refreshing;
  function refresh() {
    setRefreshing(true);
    void query.refetch().finally(() => setRefreshing(false));
  }
  const snapshot = isOvieInboxAccessDenied(query.error)
    ? undefined
    : query.data;
  const cases = snapshot?.cases ?? [];
  const count = operatorInboxCount(snapshot, query.isRefetchError);
  const selectedId = selection === undefined ? caseId : selection;
  // An explicit deep link remains bound to its case. The ordinary inbox can
  // advance when the selected case leaves the queue.
  const selectedIndex = cases.findIndex(entry => entry.id === selectedId);
  const item =
    selectedIndex === -1 &&
    (selectedId === undefined || selection !== undefined)
      ? cases[0]
      : cases[selectedIndex];
  function skip() {
    const index = cases.findIndex(entry => entry.id === item?.id);
    setSelection(cases[(index + 1) % cases.length]?.id);
  }
  const designDecision = item?.decisionTarget?.kind === 'design';
  const notes = item ? (drafts[item.id] ?? '') : '';
  function setNotes(value: string) {
    if (item) setDrafts(current => ({ ...current, [item.id]: value }));
  }
  async function submitDecision(decision: 'approve' | 'reject' | 'modify') {
    if (!item) return;
    const recorded = await decide(item, decision, notes);
    if (recorded) setDrafts(current => ({ ...current, [item.id]: '' }));
  }

  return (
    <ContentSurfaceCard data-testid='ovie-inbox'>
      <div
        data-testid='ovie-inbox-scrollport'
        className={
          showQueue
            ? 'flex min-h-64 flex-col p-4'
            : 'flex h-64 flex-col overflow-hidden p-4'
        }
      >
        <div className='flex shrink-0 items-center justify-between gap-3'>
          {showHeading ? (
            <h2 className='whitespace-nowrap text-sm font-semibold text-primary-token'>
              Inbox
            </h2>
          ) : null}
          {showQueue && count ? (
            <p role='status' className='text-app text-secondary-token'>
              {count.label}
            </p>
          ) : null}
          <DrawerButton
            type='button'
            tone='secondary'
            className='ml-auto'
            disabled={busy}
            onClick={refresh}
          >
            Refresh
          </DrawerButton>
        </div>
        <div
          className={showQueue ? 'mt-3' : 'mt-3 min-h-0 flex-1 overflow-y-auto'}
        >
          <div
            className='min-w-0 space-y-3'
            aria-busy={query.isPending || submitting}
          >
            {showQueue && item && cases.length > 1 ? (
              <DrawerButton
                type='button'
                tone='secondary'
                disabled={busy}
                onClick={skip}
              >
                Skip
              </DrawerButton>
            ) : null}
            {query.isPending ? (
              <div role='status' aria-label='Loading Decisions…'>
                <LoadingSkeleton announce={false} height='h-5' width='w-48' />
                <LoadingSkeleton announce={false} className='mt-2' />
                <LoadingSkeleton
                  announce={false}
                  className='mt-3'
                  width='w-3/4'
                />
                <LoadingSkeleton
                  announce={false}
                  className='mt-3'
                  height='h-8'
                  width='w-24'
                />
              </div>
            ) : query.isError && !snapshot ? (
              <div role='alert'>
                <p>{query.error.message}</p>
                <DrawerButton type='button' tone='secondary' onClick={refresh}>
                  Retry
                </DrawerButton>
              </div>
            ) : item && isSwipeDecision(item) ? (
              <div data-testid='ovie-inbox-decision' key={item.id}>
                <DecisionCard
                  view={decisionCardView(item, now)}
                  status={cardStatus(item, failure)}
                  discussHref={discussDecisionHref(item.id)}
                  approveLabel={item.buyerScreenshot ? 'Yes' : undefined}
                  rejectLabel={item.buyerScreenshot ? 'No' : undefined}
                  onApprove={() => void decideNow(item, 'approve', notes)}
                  onReject={
                    designDecision && !notes.trim()
                      ? undefined
                      : () => void decideNow(item, 'reject', notes)
                  }
                  onRetry={
                    failure?.item.id === item.id
                      ? () => void decideNow(item, failure.decision, notes)
                      : undefined
                  }
                >
                  {item.moreProofProfileId ? (
                    <MoreProofRequest
                      profileId={item.moreProofProfileId}
                      disabled={busy}
                      onAsked={refresh}
                    />
                  ) : null}
                  {item.buyerScreenshot || designDecision ? (
                    <label
                      htmlFor={decisionNoteId}
                      className='flex flex-col gap-1 text-xs text-secondary-token'
                    >
                      {designDecision
                        ? 'Review notes (required to reject)'
                        : 'Note (optional)'}
                      <Textarea
                        id={decisionNoteId}
                        textareaSize='sm'
                        rows={2}
                        maxLength={designDecision ? 4000 : 2000}
                        value={notes}
                        onChange={event => setNotes(event.target.value)}
                      />
                    </label>
                  ) : null}
                </DecisionCard>
              </div>
            ) : item ? (
              <article data-testid='ovie-inbox-decision' key={item.id}>
                {item.certification ? (
                  <CertificationReviewCard {...item.certification} />
                ) : (
                  <>
                    <h3 className='text-balance text-app font-medium text-primary-token'>
                      {item.title}
                    </h3>
                    <OvieInboxBody body={item.body} />
                    <p className='mt-3 text-app text-secondary-token'>
                      {item.recommendation}
                    </p>
                  </>
                )}
                {item.certification ? null : (
                  <ul className='mt-3 space-y-1'>
                    {item.evidence
                      .filter(
                        ref =>
                          /^https?:\/\//u.test(ref) ||
                          ref.startsWith('/api/admin/hud/visual-qa/')
                      )
                      .map(ref => (
                        <li key={ref}>
                          {isOperatorInboxInlineImageRef(ref) ? (
                            <OvieInboxMarkdownImage
                              src={ref}
                              alt='Evidence attachment'
                            />
                          ) : (
                            <a
                              className='break-all text-xs underline'
                              href={ref}
                              target='_blank'
                              rel='noopener noreferrer'
                            >
                              View evidence: {ref}
                            </a>
                          )}
                        </li>
                      ))}
                  </ul>
                )}
                {item.decisionTarget ? (
                  <div className='mt-4 space-y-3'>
                    <label
                      htmlFor='ovie-inbox-decision-notes'
                      hidden={item.decisionTarget.kind === 'linear'}
                      className='block text-xs text-secondary-token'
                    >
                      Decision notes
                      <Textarea
                        id='ovie-inbox-decision-notes'
                        textareaSize='sm'
                        className='mt-1'
                        value={notes}
                        onChange={event => setNotes(event.target.value)}
                        rows={3}
                        maxLength={designDecision ? 4000 : 2000}
                        disabled={submitting}
                      />
                    </label>
                    <div className='flex flex-wrap gap-2'>
                      <DrawerButton
                        type='button'
                        tone='primary'
                        disabled={busy}
                        onClick={() => void submitDecision('approve')}
                      >
                        {item.decisionTarget.kind === 'linear'
                          ? 'Mark done'
                          : item.decisionTarget.kind === 'certification'
                            ? 'Certify'
                            : 'Approve'}
                      </DrawerButton>
                      <DrawerButton
                        type='button'
                        tone='secondary'
                        disabled={busy}
                        onClick={() => void submitDecision('reject')}
                        hidden={item.decisionTarget.kind === 'linear'}
                      >
                        Reject
                      </DrawerButton>
                      {item.decisionTarget.kind === 'certification' ? (
                        <DrawerButton
                          type='button'
                          tone='secondary'
                          disabled={busy}
                          onClick={() => void submitDecision('modify')}
                        >
                          Request changes
                        </DrawerButton>
                      ) : null}
                    </div>
                  </div>
                ) : (
                  <p className='mt-3 text-xs text-secondary-token'>
                    More evidence is required before this decision can be
                    recorded.
                  </p>
                )}
              </article>
            ) : selectedId != null &&
              (!showQueue || selection === undefined) ? (
              <EmptyState
                presentation='quiet'
                heading='This decision is not in the current inbox. Refresh to check its status.'
                action={{
                  label: 'Refresh',
                  onClick: refresh,
                }}
              />
            ) : cases.length === 0 ? (
              <EmptyState
                presentation='quiet'
                heading={
                  showQueue
                    ? query.data?.issues.length
                      ? 'Some sources could not be checked.'
                      : 'Nothing is waiting on you.'
                    : query.data?.issues.length
                      ? 'No asks from Summer could be loaded.'
                      : 'Summer has nothing for you right now.'
                }
              />
            ) : null}
            {receipt ? (
              <p
                role='status'
                className='truncate text-xs text-tertiary-token'
                data-testid='ovie-inbox-receipt'
              >
                <span className='text-secondary-token'>
                  {receipt.item.buyerScreenshot
                    ? receipt.decision === 'approve'
                      ? 'Yes'
                      : 'No'
                    : receipt.decision === 'approve'
                      ? 'Approved'
                      : 'Rejected'}
                </span>{' '}
                {receipt.item.title}
              </p>
            ) : null}
            {error ? (
              <p role='alert' className='text-xs text-error'>
                {error}
              </p>
            ) : null}
            {snapshot?.issues.length ? (
              <SourceIssues issues={snapshot.issues} />
            ) : null}
          </div>
          {showQueue && cases.length > (item ? 1 : 0) ? (
            <details className='mt-4 border-t border-subtle pt-3'>
              <summary className='cursor-pointer text-xs text-secondary-token'>
                Browse open cases
              </summary>
              <ul
                aria-label='Open Cases'
                className='mt-2 divide-y divide-subtle'
              >
                {cases.map(entry => (
                  <li key={entry.id} className='py-2'>
                    <Button
                      type='button'
                      variant={entry.id === item?.id ? 'secondary' : 'ghost'}
                      aria-current={entry.id === item?.id ? 'true' : undefined}
                      className='w-full justify-start text-left'
                      disabled={busy}
                      onClick={() => setSelection(entry.id)}
                    >
                      <span className='min-w-0 break-words'>{entry.title}</span>
                    </Button>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
          <details
            className='mt-4 border-t border-subtle pt-3'
            onToggle={event => setCaptureOpen(event.currentTarget.open)}
          >
            <summary className='cursor-pointer text-xs text-secondary-token'>
              Capture A Note
            </summary>
            <div className='mt-3'>
              {captureOpen ? (
                <FounderReviewRecorder target={FOUNDER_NOTE_TARGET} />
              ) : null}
            </div>
          </details>
        </div>
      </div>
    </ContentSurfaceCard>
  );
}

function cardStatus(
  item: OvieInboxCase,
  failure: OvieInboxFailure | null
): DecisionCardStatus {
  return failure?.item.id === item.id
    ? {
        kind: 'error',
        message: failure.message,
        ...(failure.offerBrowser
          ? { onOpenInBrowser: () => void openCurrentOvieInBrowser() }
          : {}),
      }
    : { kind: 'pending' };
}

/**
 * One line for the warning; several issues (one per uncertified component,
 * say) stay behind a disclosure instead of inlining every name.
 */
function SourceIssues({
  issues,
}: Readonly<{ readonly issues: readonly string[] }>) {
  const visibleIssues = [
    ...new Set(
      issues.map(issue => redactFilesystemPaths(issue.trim())).filter(Boolean)
    ),
  ];
  const summary = summarizeSourceIssues(visibleIssues);
  if (!summary) return null;
  if (visibleIssues.length <= 1)
    return (
      <p role='status' className='text-xs text-secondary-token'>
        {summary}
      </p>
    );
  return (
    <details
      role='status'
      className='text-xs text-secondary-token'
      data-testid='ovie-inbox-source-issues'
    >
      <summary className='cursor-pointer'>{summary}</summary>
      <ul className='mt-1 flex flex-col gap-0.5 pl-3 text-tertiary-token'>
        {visibleIssues.map(issue => (
          <li key={issue}>{issue}</li>
        ))}
      </ul>
    </details>
  );
}
