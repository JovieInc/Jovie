'use client';

import { Button, ConfirmDialog, Input } from '@jovie/ui';
import { MessageCircle } from 'lucide-react';
import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import styles from './ApprovalBar.module.css';
import { ApprovalMotion } from './ApprovalMotion';
import { type Approval, byDeadline, type Decision, keyOf } from './approval';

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
  const [working, setWorking] = useState<{
    item: Approval;
    choice: Decision;
  } | null>(null);
  const started = useRef(0);
  const [delay, setDelay] = useState<{
    item: Approval;
    choice: Decision;
    reverse?: boolean;
    elapsed?: number;
  } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    []
  );
  const locked = useRef(false);
  const [failed, setFailed] = useState<{
    key: string;
    choice: Decision;
  } | null>(null);
  const [dialog, setDialog] = useState<{
    item: Approval;
    choice: Decision;
  } | null>(null);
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

  const retry = failed?.key === key ? failed.choice : null;
  const send = async (choice: Decision) => {
    if (locked.current) return;
    locked.current = true;
    setWorking({ item, choice });
    setDialog(null);
    setFailed(null);
    try {
      await onDecision(item, choice, reason.trim());
    } catch {
      setFailed({ key, choice });
    } finally {
      locked.current = false;
      setWorking(null);
    }
  };
  const schedule = (choice: Decision) => {
    if (timer.current !== null || locked.current) return;
    setDialog(null);
    started.current = performance.now();
    setDelay({ item, choice });
    timer.current = setTimeout(() => {
      timer.current = null;
      setDelay(null);
      void send(choice);
    }, 4000);
  };
  const undo = () => {
    if (!delay || delay.reverse || timer.current === null) return;
    clearTimeout(timer.current);
    setDelay({
      ...delay,
      reverse: true,
      elapsed: (performance.now() - started.current) / 40,
    });
    timer.current = setTimeout(() => {
      timer.current = null;
      setDelay(null);
    }, 300);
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
      <div
        className={styles.stage}
        data-decision={delay?.choice}
        data-reverse={delay?.reverse}
      >
        <div className={styles.bar} inert={!!delay} aria-hidden={!!delay}>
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
          <div className={styles.copy} key={key} aria-hidden='true'>
            <span className={styles.title} title={item.name}>
              {item.name}
            </span>
            <span className={styles.detail} title={detail}>
              {retry ? '' : count}
              {detail}
            </span>
          </div>
          {action('reject', 'Reject')}
          {action('approve', approve)}
        </div>
        {delay && (
          <div className={styles.receipt}>
            <svg
              width='40'
              height='32'
              viewBox='0 0 32 32'
              aria-hidden
              fill='none'
              stroke='currentColor'
              strokeWidth='2.4'
            >
              <circle
                style={{ strokeDashoffset: delay.elapsed }}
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
            <div className={styles.copy} role='status'>
              <span className={styles.title}>
                {item.name.replace(/^Approve (the )?/i, '')}{' '}
                {delay.choice === 'approve' ? 'approved' : 'rejected'}
              </span>
              <span className={styles.detail}>Sends in 4 seconds</span>
            </div>
            <Button
              variant='ghost'
              type='button'
              disabled={delay.reverse}
              onClick={undo}
            >
              Undo
            </Button>
          </div>
        )}
      </div>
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
