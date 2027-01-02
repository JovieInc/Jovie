import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { OvieInboxCase } from '@/lib/ovie/inbox';
import { OvieInboxSwipeCard } from './OvieInboxSwipeCard';

const item: OvieInboxCase = {
  contract: 'jovie.interaction-case/v1',
  id: 'summer:one',
  kind: 'spend',
  source: { system: 'summer', id: 'one', revision: null },
  title: 'Send this reply to the customer?',
  body: 'Hi Sam, thanks for writing in.',
  recommendation: 'Send this exact reply to the original sender.',
  owner: 'founder',
  state: 'needs_you',
  priority: 1,
  createdAt: '2026-10-02T00:00:00Z',
  nextAction: 'Review',
  waitingUntil: null,
  decisionDefault: null,
  confidence: null,
  evidence: [],
  decisionTarget: { kind: 'summer', id: 'one' },
  customerVoiceReplyEdit: {
    cardId: 'sc_reply',
    draftBody: 'Hi Sam, thanks for writing in.',
  },
};

describe('OvieInboxSwipeCard', () => {
  it('disables Approve while the reply textarea is unsaved', async () => {
    const user = userEvent.setup();
    render(
      <OvieInboxSwipeCard
        item={item}
        now={Date.parse('2026-10-02T00:00:00Z')}
        notes=''
        setNotes={() => {}}
        decisionNoteId='notes'
        designDecision={false}
        busy={false}
        showQueue={false}
        status={{ kind: 'pending' }}
        onApprove={() => {}}
        onReject={() => {}}
        onSaved={() => {}}
      />
    );
    const draft = screen.getByLabelText(
      'Reply draft (edit before you approve)'
    );
    expect(screen.getByRole('button', { name: 'Approve' })).toBeEnabled();
    await user.type(draft, ' extra');
    expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled();
  });
});
