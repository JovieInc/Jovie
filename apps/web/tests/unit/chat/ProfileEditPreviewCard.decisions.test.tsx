import { fireEvent, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type ProfileEditPreview,
  ProfileEditPreviewCard,
} from '@/features/dashboard/organisms/ProfileEditPreviewCard';
import { fastRender } from '@/tests/utils/fast-render';

const mockMutate = vi.fn();

vi.mock('@/lib/queries/useConfirmChatEditMutation', () => ({
  useConfirmChatEditMutation: () => ({ mutate: mockMutate, isPending: false }),
  staleProposalValue: (error: { stale?: unknown } | null) =>
    error?.stale ?? null,
}));

const basePreview: ProfileEditPreview = {
  field: 'displayName',
  fieldLabel: 'Display name shown on your profile',
  currentValue: 'Old Name',
  newValue: 'New Name',
};

function renderCard(preview: ProfileEditPreview = basePreview) {
  return fastRender(
    <ProfileEditPreviewCard preview={preview} profileId='profile-123' />
  );
}

describe('ProfileEditPreviewCard after the decision', () => {
  beforeEach(() => {
    mockMutate.mockReset();
    localStorage.clear();
    sessionStorage.clear();
  });

  const renderProposal = (toolCallId: string) =>
    fastRender(
      <ProfileEditPreviewCard
        preview={basePreview}
        profileId='profile-123'
        toolCallId={toolCallId}
      />
    );

  it('still reads as saved when the chat is reopened', () => {
    mockMutate.mockImplementation((_input, options) => options.onSuccess());
    const first = renderProposal('call-1');
    fireEvent.click(screen.getByRole('button', { name: 'Save Name' }));
    first.unmount();

    renderProposal('call-1');
    expect(screen.getByTestId('profile-edit-receipt')).toHaveTextContent(
      'Name Saved'
    );
    expect(screen.queryByRole('button', { name: /^save/i })).toBeNull();
  });

  it('stays discarded when reopened, until the artist undoes it', () => {
    const first = renderProposal('call-2');
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    first.unmount();

    const second = renderProposal('call-2');
    expect(screen.getByText('Draft Discarded')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(
      screen.getByRole('button', { name: 'Save Name' })
    ).toBeInTheDocument();
    second.unmount();

    renderProposal('call-2');
    expect(
      screen.getByRole('button', { name: 'Save Name' })
    ).toBeInTheDocument();
  });

  it('puts the earlier words back when a save is undone', () => {
    mockMutate.mockImplementation((_input, options) => options.onSuccess());
    const first = renderProposal('call-3');
    fireEvent.click(screen.getByRole('button', { name: 'Save Name' }));
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));

    expect(mockMutate).toHaveBeenLastCalledWith(
      {
        profileId: 'profile-123',
        field: 'displayName',
        newValue: 'Old Name',
        expectedValue: 'New Name',
      },
      expect.anything()
    );
    expect(
      screen.getByRole('button', { name: 'Save Name' })
    ).toBeInTheDocument();
    first.unmount();

    renderProposal('call-3');
    expect(screen.queryByTestId('profile-edit-receipt')).toBeNull();
  });

  it('keeps the way back when a phone reloads the page', () => {
    mockMutate.mockImplementation((_input, options) => options.onSuccess());
    const first = renderProposal('call-4');
    fireEvent.click(screen.getByRole('button', { name: 'Save Name' }));
    first.unmount();

    renderProposal('call-4');
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(mockMutate).toHaveBeenLastCalledWith(
      expect.objectContaining({
        newValue: 'Old Name',
        expectedValue: 'New Name',
      }),
      expect.anything()
    );
  });

  it('keeps unsaved typing when a phone reloads the page', () => {
    const first = renderProposal('call-5');
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'Half typed' },
    });
    first.unmount();

    const second = renderProposal('call-5');
    expect(screen.getByTestId('profile-edit-draft')).toHaveTextContent(
      'Half typed'
    );
    expect(screen.getByText('Edited, Not Saved Yet')).toBeInTheDocument();

    // Cancel drops only what was typed since the last finished edit.
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'Second thoughts' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    second.unmount();

    renderProposal('call-5');
    expect(screen.getByTestId('profile-edit-draft')).toHaveTextContent(
      'Half typed'
    );
  });

  it('undoes a first bio but never clears a name', () => {
    mockMutate.mockImplementation((_input, options) => options.onSuccess());
    const name = renderCard({ ...basePreview, currentValue: null });
    fireEvent.click(screen.getByRole('button', { name: 'Save Name' }));
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    name.unmount();

    renderCard({
      field: 'bio',
      fieldLabel: 'Artist bio/description',
      currentValue: null,
      newValue: 'First bio.',
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save Bio' }));
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(mockMutate).toHaveBeenLastCalledWith(
      expect.objectContaining({ newValue: '', expectedValue: 'First bio.' }),
      expect.anything()
    );
  });

  it('keeps a newer edit when an undo comes too late', () => {
    mockMutate
      .mockImplementationOnce((_input, options) => options.onSuccess())
      .mockImplementationOnce((_input, options) =>
        options.onError({ stale: { currentValue: 'Changed Elsewhere' } })
      );
    renderCard();
    fireEvent.click(screen.getByRole('button', { name: 'Save Name' }));
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));

    expect(screen.getByTestId('profile-edit-receipt')).toHaveTextContent(
      'Name Saved'
    );
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('shows the newer value first, then saves over it only if asked again', () => {
    mockMutate.mockImplementationOnce((_input, options) =>
      options.onError({ stale: { currentValue: 'Changed Elsewhere' } })
    );
    renderCard();
    fireEvent.click(screen.getByRole('button', { name: 'Save Name' }));

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Not saved. Your name changed after this draft was written. Read the current one below. Save Name replaces it, Discard keeps it.'
    );
    expect(screen.getByText('Changed Elsewhere')).toBeInTheDocument();
    expect(screen.queryByTestId('profile-edit-receipt')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Save Name' }));
    expect(mockMutate).toHaveBeenLastCalledWith(
      expect.objectContaining({ expectedValue: 'Changed Elsewhere' }),
      expect.anything()
    );
  });
});
