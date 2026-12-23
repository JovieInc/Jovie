'use client';

import { Button, ConfirmDialog } from '@jovie/ui';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from '@/components/feedback';
import type { ReleaseDraftInboxItem } from '@/lib/approvals/release-draft-item';
import {
  RELEASE_DRAFT_SEND_CONFIRMATION,
  type ReleaseDraftStep,
  releaseDraftSendStatusText,
  releaseDraftSteps,
} from '@/lib/approvals/release-draft-steps';

const CHANNEL_LABELS = {
  instagram: 'Instagram post',
  tiktok: 'TikTok post',
  sms: 'Fan text',
} as const;

const STEP_LABELS: Record<ReleaseDraftStep, string> = {
  approve: 'Approve',
  retry: 'Try Again',
  edit: 'Edit In Releases',
  reject: 'Reject',
};

type Decision = 'accept' | 'decline';

async function postDecision(
  item: ReleaseDraftInboxItem,
  decision: Decision
): Promise<
  | { readonly ok: true }
  | { readonly ok: false; readonly message: string }
  | { readonly ok: false; readonly unclear: true }
> {
  const response = await fetch(`/api/approvals/${item.id}/decision`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      decision,
      revision: item.revision,
      content:
        decision === 'accept' && item.payload.channel === 'sms'
          ? { confirm: RELEASE_DRAFT_SEND_CONFIRMATION }
          : null,
    }),
  });
  if (response.ok) return { ok: true };
  // The send may have started before the server failed or timed out.
  if (response.status >= 500) return { ok: false, unclear: true };
  const body = (await response.json().catch(() => null)) as {
    readonly error?: string;
    readonly reason?: string;
  } | null;
  if (body?.error === 'approval_held' && body.reason) {
    return { ok: false, message: `Nothing was sent. ${body.reason}` };
  }
  if (
    body?.error === 'revision_changed' ||
    body?.error === 'approval_changed'
  ) {
    return { ok: false, message: 'This draft changed. Check it again.' };
  }
  return { ok: false, message: "Couldn't save your answer. Try again." };
}

export interface ReleaseDraftInboxCardProps {
  readonly item: ReleaseDraftInboxItem;
}

export function ReleaseDraftInboxCard({ item }: ReleaseDraftInboxCardProps) {
  const router = useRouter();
  const [pending, setPending] = useState<Decision | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [mayBeSending, setMayBeSending] = useState(false);
  const { payload } = item;
  const isText = payload.channel === 'sms';
  const actions = releaseDraftSteps(payload.hold);
  const send =
    item.send ??
    (mayBeSending || payload.hold?.code === 'send-unconfirmed'
      ? ({ kind: 'unconfirmed' } as const)
      : null);

  const unclearSend = () => {
    setMayBeSending(true);
    toast.error(
      'This text may still be sending. It goes out once, so there is no need to approve it again.'
    );
  };

  const decide = async (decision: Decision) => {
    setPending(decision);
    try {
      const result = await postDecision(item, decision);
      if (result.ok) {
        toast.success(
          decision === 'decline'
            ? 'Draft rejected.'
            : isText
              ? 'Approved. Sending started.'
              : 'Approved.'
        );
      } else if ('message' in result) {
        toast.error(result.message);
      } else if (decision === 'accept' && isText) {
        unclearSend();
      } else {
        toast.error("Couldn't save your answer. Try again.");
      }
      router.refresh();
    } catch {
      if (decision === 'accept' && isText) {
        unclearSend();
        router.refresh();
      } else {
        toast.error("Couldn't save your answer. Try again.");
      }
    } finally {
      setPending(null);
    }
  };

  const accept = () => {
    if (isText) {
      setConfirmOpen(true);
      return;
    }
    void decide('accept');
  };

  const renderStep = (step: ReleaseDraftStep, index: number) => {
    const variant = index === 0 ? 'primary' : 'secondary';
    if (step === 'edit') {
      return (
        <Button key={step} asChild size='sm' variant={variant}>
          <Link href={payload.editHref}>{STEP_LABELS.edit}</Link>
        </Button>
      );
    }
    const decision: Decision = step === 'reject' ? 'decline' : 'accept';
    return (
      <Button
        key={step}
        size='sm'
        variant={variant}
        disabled={pending !== null}
        aria-busy={pending === decision}
        onClick={decision === 'accept' ? accept : () => void decide('decline')}
      >
        {STEP_LABELS[step]}
      </Button>
    );
  };

  return (
    <article
      className='system-b-opportunity-inbox-card'
      aria-labelledby={`release-draft-${item.id}-title`}
      data-testid={`release-draft-card-${item.id}`}
    >
      <p className='system-b-opportunity-inbox-card-meta'>
        <span>{CHANNEL_LABELS[payload.platform]}</span>
        <span
          className='system-b-opportunity-inbox-card-dot'
          aria-hidden='true'
        >
          ·
        </span>
        <span>{payload.releaseTitle}</span>
      </p>
      <h2
        id={`release-draft-${item.id}-title`}
        className='system-b-opportunity-inbox-card-title text-balance'
      >
        {item.title}
      </h2>
      <blockquote
        className='m-0 whitespace-pre-wrap rounded-xl bg-surface-1 px-4 py-3 text-app text-primary-token'
        aria-label={isText ? 'Text Message' : 'Post'}
      >
        {payload.body}
      </blockquote>
      {item.facts.map(fact => (
        <p key={fact} className='system-b-opportunity-inbox-card-why'>
          {fact}
        </p>
      ))}
      {send ? (
        <p
          role='status'
          className='m-0 rounded-xl bg-surface-1 px-4 py-3 text-xs text-secondary-token'
          data-testid='release-draft-send'
        >
          {releaseDraftSendStatusText(send)}
        </p>
      ) : payload.hold ? (
        <p
          role='status'
          className='m-0 rounded-xl bg-warning-subtle px-4 py-3 text-xs text-warning-text'
          data-testid='release-draft-hold'
        >
          <span className='font-semibold'>Held. </span>
          {payload.hold.reason}
        </p>
      ) : null}
      {send ? null : (
        <div className='flex flex-wrap gap-2'>{actions.map(renderStep)}</div>
      )}
      {isText ? (
        <ConfirmDialog
          open={confirmOpen}
          onOpenChange={setConfirmOpen}
          title='Send this text to your fans?'
          description={
            payload.approxRecipients === null
              ? 'It goes out as soon as you confirm. You cannot unsend it.'
              : `It goes to about ${payload.approxRecipients.toLocaleString('en-US')} fans as soon as you confirm. You cannot unsend it.`
          }
          confirmLabel='Send Text'
          cancelLabel='Not Yet'
          isLoading={pending === 'accept'}
          onConfirm={async () => {
            setConfirmOpen(false);
            await decide('accept');
          }}
        />
      ) : null}
    </article>
  );
}
