import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import type { ReleaseFaceApprovalsProps } from './ReleaseFaceApprovals';
import { ReleaseFaceApprovals } from './ReleaseFaceApprovals';

describe('ReleaseFaceApprovals', () => {
  it('saves separate lists and uses the returned revision on the next edit', async () => {
    const save = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, revision: 3 })
      .mockResolvedValueOnce({ ok: true, revision: 4 });
    render(
      <ReleaseFaceApprovals
        initialFaces={{ approved: ['Scene 1'], unapproved: [] }}
        initialRevision={2}
        save={save}
      />
    );

    const approved = screen.getByRole('textbox', { name: 'Approved' });
    const unapproved = screen.getByRole('textbox', { name: 'Unapproved' });
    const submit = screen.getByRole('button', { name: 'Save Face Approvals' });
    fireEvent.change(unapproved, { target: { value: ' Scene 2\n\nScene 3 ' } });
    fireEvent.click(submit);

    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(
        'Face approvals saved.'
      )
    );
    expect(save).toHaveBeenNthCalledWith(1, {
      revision: 2,
      faces: { approved: ['Scene 1'], unapproved: ['Scene 2', 'Scene 3'] },
    });

    await waitFor(() =>
      expect(submit).toHaveAttribute('aria-disabled', 'false')
    );
    fireEvent.change(approved, { target: { value: 'Scene 4' } });
    fireEvent.click(submit);
    expect(save).toHaveBeenNthCalledWith(2, {
      revision: 3,
      faces: { approved: ['Scene 4'], unapproved: ['Scene 2', 'Scene 3'] },
    });
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(
        'Face approvals saved.'
      )
    );
  });

  it('prevents contradictory labels and keeps unsaved edits after a failed save', async () => {
    const save = vi.fn().mockResolvedValue({
      ok: false,
      message: 'This roster changed elsewhere.',
    });
    render(
      <ReleaseFaceApprovals
        initialFaces={{ approved: ['Scene 1'], unapproved: [] }}
        initialRevision={1}
        save={save}
      />
    );

    const unapproved = screen.getByRole('textbox', { name: 'Unapproved' });
    const submit = screen.getByRole('button', { name: 'Save Face Approvals' });
    fireEvent.change(unapproved, { target: { value: 'scene 1' } });
    fireEvent.click(submit);
    expect(save).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent(
      'Give each face a unique label'
    );

    fireEvent.change(unapproved, { target: { value: 'Scene 2' } });
    fireEvent.click(submit);
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(
        'This roster changed elsewhere.'
      )
    );
    expect(unapproved).toHaveValue('Scene 2');
  });
});

const makeSave = () =>
  vi.fn<ReleaseFaceApprovalsProps['save']>(async ({ revision }) => ({
    ok: true,
    revision,
  }));

const a11ySave: ReleaseFaceApprovalsProps['save'] = async ({ revision }) => ({
  ok: true,
  revision,
});

describe('ReleaseFaceApprovals certificate', () => {
  it('keeps the roster axe-clean', async () => {
    const { container } = render(
      <ReleaseFaceApprovals
        initialFaces={{
          approved: ['Vocalist at 0:12'],
          unapproved: ['Crowd member at 0:38'],
        }}
        initialRevision={1}
        save={a11ySave}
      />
    );
    await expectNoA11yViolations(container);
  });

  it('keeps typed labels and focus across a re-render and Escape', async () => {
    const user = userEvent.setup();
    const save = makeSave();
    const props = {
      initialFaces: { approved: ['Vocalist at 0:12'], unapproved: [] },
      initialRevision: 1,
      save,
    };
    const { rerender } = render(<ReleaseFaceApprovals {...props} />);
    const approved = screen.getByRole('textbox', { name: /^Approved$/ });
    await user.click(approved);
    await user.type(approved, '\nCrowd member at 0:38');
    expect(approved).toHaveValue('Vocalist at 0:12\nCrowd member at 0:38');
    expect(approved).toHaveFocus();

    rerender(<ReleaseFaceApprovals {...props} />);
    expect(approved).toHaveValue('Vocalist at 0:12\nCrowd member at 0:38');
    expect(approved).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(approved).toHaveValue('Vocalist at 0:12\nCrowd member at 0:38');
  });
});
