'use client';

import { Button, ConfirmDialog, Input } from '@jovie/ui';
import { MessageCircle } from 'lucide-react';
import { type ReactNode, useCallback, useRef, useState } from 'react';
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
  const item = working?.item ?? dialog?.item ?? queue.sort(byDeadline)[0];
  if (!item) return <ApprovalMotion active={false} composer={children} />;
  const key = keyOf(item);
  if (asking === key) return <div ref={focusAsk}>{children}</div>;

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
  const choose = (choice: Decision) => {
    if (
      (choice === 'reject' && item.kind === 'youtube') ||
      (choice === 'approve' && item.kind === 'draft')
    ) {
      setReason('');
      setDialog({ item, choice });
    } else void send(choice);
  };
  const approve = item.show ? 'Confirm' : 'Approve';
  const count = queue.length > 1 ? `1 of ${queue.length} · ` : '';
  const detail = retry ? 'Couldn’t save' : item.detail;
  const action = (choice: Decision, actionName: string) => (
    <Button
      type='button'
      variant={choice === 'approve' ? 'primary' : 'ghost'}
      className={choice === 'approve' ? styles.yes : undefined}
      disabled={!!working}
      loading={working?.choice === choice}
      aria-label={`${retry === choice ? 'Try again: ' : ''}${actionName} ${item.name}`}
      onClick={() => choose(choice)}
    >
      {retry === choice ? 'Try again' : actionName}
    </Button>
  );
  return (
    <ApprovalMotion active composer={children}>
      <div className={styles.bar}>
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
          onConfirm={() => send(dialog.choice)}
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
