import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { OvieCustomerVoiceReplyDraft } from './OvieCustomerVoiceReplyDraft';

vi.mock('@/lib/ovie/post-summer-card-revise', () => ({
  postCustomerVoiceReplyRevise: vi.fn(async () => ({ ok: true })),
}));

describe('OvieCustomerVoiceReplyDraft', () => {
  it('renders the draft textarea and save control', () => {
    render(
      <OvieCustomerVoiceReplyDraft
        caseId='summer-card:sc_reply'
        edit={{
          cardId: 'sc_reply',
          draftBody: 'Hi Sam — thanks for writing in.',
        }}
        busy={false}
        onSaved={() => {}}
      />
    );
    expect(
      screen.getByLabelText('Reply draft (edit before you approve)')
    ).toHaveValue('Hi Sam — thanks for writing in.');
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeEnabled();
  });
});
