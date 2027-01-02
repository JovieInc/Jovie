import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { OvieCustomerVoiceReplyDraft } from './OvieCustomerVoiceReplyDraft';

const hoisted = vi.hoisted(() => ({
  postRevise: vi.fn(async () => ({ ok: true })),
}));

vi.mock('@/lib/ovie/post-summer-card-revise', () => ({
  postCustomerVoiceReplyRevise: hoisted.postRevise,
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

  it('saves edited copy through the revise API', async () => {
    const onSaved = vi.fn();
    const user = userEvent.setup();
    render(
      <OvieCustomerVoiceReplyDraft
        caseId='summer-card:sc_reply'
        edit={{ cardId: 'sc_reply', draftBody: 'Original draft' }}
        busy={false}
        onSaved={onSaved}
      />
    );
    await user.clear(
      screen.getByLabelText('Reply draft (edit before you approve)')
    );
    await user.type(
      screen.getByLabelText('Reply draft (edit before you approve)'),
      'Revised draft'
    );
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(hoisted.postRevise).toHaveBeenCalledWith(
      'sc_reply',
      'Revised draft'
    );
    expect(onSaved).toHaveBeenCalled();
  });
});
