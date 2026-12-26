'use client';

import { Button, ConfirmDialog, Input } from '@jovie/ui';
import { MessageCircle } from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useState } from 'react';
import {
  type Review,
  HOME_LOOP_UNDO_WINDOW_MS as undoMs,
  useUndoableAnswers,
} from '@/components/organisms/home-loop/useUndoableAnswers';
import styles from './ApprovalBar.module.css';
import { ApprovalMotion } from './ApprovalMotion';
import { type Approval, byDeadline, type Decision, keyOf } from './approval';
import { SwipeReview } from './SwipeReview';

interface Props {
  readonly children: ReactNode;
  readonly items: readonly Approval[];
  readonly onDecision: (
    item: Approval,
    choice: Decision,
    reason: string
  ) => Promise<void>;
}

export function ApprovalBar({ children, items, onDecision }: Props) {
  const [asking, setAsking] = useState<string | null>(null);
  const { answers, answer, undo: cancel } = useUndoableAnswers();
  const [reverse, setReverse] = useState<(Review & { elapsed: number }) | null>(
    null
  );
  useEffect(() => {
    if (!reverse) return;
    const timer = setTimeout(() => setReverse(null), 300);
    return () => clearTimeout(timer);
  }, [reverse]);
  const pending = Object.values(answers).find(
    row => row.review && row.state === 'pending'
  );
  const working = pending?.sending ? pending.review : null;
  const delay = reverse ?? (working ? null : pending?.review);
  const [dialog, setDialog] = useState<Review | null>(null);
  const [reason, setReason] = useState('');
  const focusAsk = useCallback((node: HTMLDivElement | null) => {
    if (!node) return;
    const field = node.querySelector<HTMLElement>(
      'textarea,input:not([type=hidden])'
    );
    field?.focus();
    const form = field?.closest('form');
    const finish = () => setAsking(null);
    const escape = (event: KeyboardEvent) => {
      if (
        event.key === 'Escape' ||
        (event.key === 'Enter' &&
          !event.shiftKey &&
          event.target === field &&
          !event.isComposing &&
          !node.querySelector('[role=listbox]'))
      )
        finish();
    };
    form?.addEventListener('submit', finish);
    const leave = (event: FocusEvent) => {
      if (
        !(
          event.relatedTarget instanceof Node &&
          node.contains(event.relatedTarget)
        )
      )
        finish();
    };
    node.addEventListener('focusout', leave);
    node.addEventListener('keydown', escape);
    return () => {
      form?.removeEventListener('submit', finish);
      node.removeEventListener('focusout', leave);
      node.removeEventListener('keydown', escape);
    };
  }, []);
  const queue = items.filter(row => row.actionable !== false);
  const item =
    working?.item ?? delay?.item ?? dialog?.item ?? queue.sort(byDeadline)[0];
  if (!item) return <ApprovalMotion active={false} composer={children} />;
  const key = keyOf(item);
  if (asking === key)
    return (
      <ApprovalMotion
        active={false}
        composer={<div ref={focusAsk}>{children}</div>}
      />
    );

  const retry =
    answers[key]?.state === 'failed' ? answers[key].review?.choice : null;
  const schedule = (choice: Decision) => {
    setDialog(null);
    answer({
      id: key,
      label: choice,
      review: { item, choice },
      commit: () => onDecision(item, choice, reason.trim()),
    });
  };
  const undo = () => {
    if (!delay || reverse || pending?.started === undefined) return;
    setReverse({
      ...delay,
      elapsed: ((Date.now() - pending.started) * 100) / undoMs,
    });
    cancel(key);
  };
  const choose = (choice: Decision) => {
    if (
      (choice === 'reject' && item.kind === 'youtube') ||
      (choice === 'approve' && item.kind === 'draft')
    ) {
      setReason('');
      setDialog({ item, choice });
    } else schedule(choice);
  };
  const approve = item.show ? 'Confirm' : 'Approve';
  const count = queue.length > 1 ? `1 of ${queue.length} · ` : '';
  const detail = retry ? 'Couldn’t save' : item.detail;
  const action = (choice: Decision, actionName: string) => (
    <Button
      type='button'
      variant={choice === 'approve' ? 'primary' : 'ghost'}
      className={choice === 'approve' ? styles.yes : styles.no}
      disabled={!!working}
      loading={working?.choice === choice}
      aria-label={`${retry === choice ? 'Try again: ' : ''}${actionName} ${item.name}`}
      onClick={() => choose(choice)}
    >
      <span>{retry === choice ? 'Try again' : actionName}</span>
    </Button>
  );
  return (
    <ApprovalMotion active composer={children}>
      <SwipeReview
        key={key}
        item={item}
        disabled={!!delay || !!working || !!dialog}
        onDecision={choose}
      >
        <div
          className={`relative ${styles.stage}`}
          data-decision={delay?.choice}
          data-reverse={!!reverse}
        >
          <div
            className={`box-border flex min-h-14 w-full items-center gap-1 rounded-full ${styles.bar}`}
            inert={!!delay}
            aria-hidden={!!delay}
          >
            <Button
              type='button'
              variant='ghost'
              size='icon'
              className={styles.ask}
              aria-label='Ask Jovie'
              disabled={!!working}
              onClick={() => setAsking(key)}
            >
              <MessageCircle size={18} aria-hidden />
            </Button>
            <span className='sr-only' role='status' aria-atomic='true'>
              Approval waiting: {item.name}. {detail} {count}
              {working ? 'Saving' : ''}
            </span>
            <div
              className={`min-w-0 flex-1 ${styles.copy}`}
              key={key}
              aria-hidden='true'
            >
              <span
                className='block truncate text-sm font-medium leading-5'
                title={item.name}
              >
                {item.name}
              </span>
              <span
                className={`block truncate ${styles.detail}`}
                title={detail}
              >
                {retry ? '' : count}
                {detail}
              </span>
            </div>
            {action('reject', 'Reject')}
            {action('approve', approve)}
          </div>
          {delay && (
            <div
              className={`absolute inset-0 flex items-center gap-1 text-on-media ${styles.receipt}`}
            >
              <svg
                className='shrink-0'
                width='40'
                height='32'
                viewBox='0 0 32 32'
                aria-hidden
                fill='none'
                stroke='currentColor'
                strokeWidth='2.4'
              >
                <circle
                  style={{
                    strokeDashoffset: reverse?.elapsed,
                    animationDuration: reverse ? undefined : undoMs + 'ms',
                  }}
                  ref={node => {
                    if (node)
                      node.style.animationDelay = reverse
                        ? ''
                        : Math.min(
                            0,
                            (pending?.started ?? Date.now()) - Date.now()
                          ) + 'ms';
                  }}
                  className={styles.clock}
                  cx='16'
                  cy='16'
                  r='12'
                  pathLength='100'
                  strokeDasharray='100'
                />
                <path
                  className={styles.tick}
                  strokeLinecap='round'
                  strokeLinejoin='round'
                  pathLength='1'
                  strokeDasharray='1'
                  d={
                    delay.choice === 'approve'
                      ? 'M10 16l4 4 8-8'
                      : 'M12 12l8 8m0-8-8 8'
                  }
                />
              </svg>
              <div className={`min-w-0 flex-1 ${styles.copy}`} role='status'>
                <span className='block truncate text-sm font-medium leading-5'>
                  {item.name.replace(/^Approve (the )?/i, '')}{' '}
                  {delay.choice === 'approve' ? 'approved' : 'rejected'}
                </span>
                <span className={`block truncate ${styles.detail}`}>
                  Sends in {undoMs / 1000} seconds
                </span>
              </div>
              <Button
                variant='ghost'
                type='button'
                disabled={!!reverse}
                onClick={undo}
              >
                Undo
              </Button>
            </div>
          )}
        </div>
      </SwipeReview>
      {dialog && (
        <ConfirmDialog
          open
          onOpenChange={open => {
            if (!open) setDialog(null);
          }}
          title={item.name}
          body={
            item.kind === 'draft' ? (
              <>
                {item.audience} {item.detail}
              </>
            ) : (
              'Why are you rejecting this match?'
            )
          }
          confirmLabel={
            item.kind === 'youtube'
              ? 'Reject'
              : item.kind === 'draft' && item.sms
                ? 'Send text'
                : 'Approve'
          }
          confirmDisabled={item.kind === 'youtube' && !reason.trim()}
          onConfirm={() => schedule(dialog.choice)}
        >
          {item.kind === 'youtube' && (
            <Input
              aria-label='Reason'
              value={reason}
              maxLength={1000}
              onChange={event => setReason(event.target.value)}
            />
          )}
        </ConfirmDialog>
      )}
    </ApprovalMotion>
  );
}
