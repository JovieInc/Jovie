'use client';
// @coverage-via apps/web/components/features/admin/hud/OvieInbox.customer-voice-reply.test.tsx

import { Textarea } from '@jovie/ui';
import { useState } from 'react';
import { decisionCardView } from '@/lib/ovie/decision-card-view';
import { discussDecisionHref } from '@/lib/ovie/discuss-decision';
import type { OvieInboxCase } from '@/lib/ovie/inbox';
import { DecisionCard } from '../decision-card/DecisionCard';
import { MoreProofRequest } from './MoreProofRequest';
import { OvieCustomerVoiceReplyDraft } from './OvieCustomerVoiceReplyDraft';
import { OvieInboxBody } from './OvieInboxBody';

export function OvieInboxSwipeCard({
  item,
  now,
  notes,
  setNotes,
  decisionNoteId,
  designDecision,
  busy,
  showQueue,
  status,
  onApprove,
  onReject,
  onRetry,
  onSaved,
}: {
  readonly item: OvieInboxCase;
  readonly now: Date;
  readonly notes: string;
  readonly setNotes: (value: string) => void;
  readonly decisionNoteId: string;
  readonly designDecision: boolean;
  readonly busy: boolean;
  readonly showQueue: boolean;
  readonly status: Parameters<typeof DecisionCard>[0]['status'];
  readonly onApprove: () => void;
  readonly onReject?: () => void;
  readonly onRetry?: () => void;
  readonly onSaved: () => void;
}) {
  const [replyDirty, setReplyDirty] = useState(false);
  return (
    <div data-testid='ovie-inbox-decision' key={item.id}>
      <DecisionCard
        view={decisionCardView(item, now)}
        status={status}
        discussHref={discussDecisionHref(item.id)}
        approveLabel={item.buyerScreenshot ? 'Yes' : undefined}
        rejectLabel={item.buyerScreenshot ? 'No' : undefined}
        onApprove={onApprove}
        approveDisabled={replyDirty}
        onReject={onReject}
        onRetry={onRetry}
      >
        {item.moreProofProfileId ? (
          <MoreProofRequest
            profileId={item.moreProofProfileId}
            disabled={busy}
            onAsked={onSaved}
          />
        ) : null}
        {item.customerVoiceReplyEdit ? (
          <OvieCustomerVoiceReplyDraft
            caseId={item.id}
            edit={item.customerVoiceReplyEdit}
            busy={busy}
            onSaved={onSaved}
            onDirtyChange={setReplyDirty}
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
      {showQueue && item.body.trim() && item.body !== item.recommendation ? (
        <div className='mt-6'>
          <OvieInboxBody body={item.body} variant='document' />
        </div>
      ) : null}
    </div>
  );
}
