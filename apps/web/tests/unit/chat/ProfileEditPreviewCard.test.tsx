import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type ProfileEditPreview,
  ProfileEditPreviewCard,
} from '@/features/dashboard/organisms/ProfileEditPreviewCard';
import {
  CLAIM_VERIFICATION_SCHEMA,
  CLAIM_VERIFICATION_SETTINGS_KEY,
} from '@/lib/claim/claim-verification';
import { fastRender } from '@/tests/utils/fast-render';

// Controllable mutation mock
const mockMutate = vi.fn();
let mutationState = { isPending: false };

vi.mock('@/lib/queries/useConfirmChatEditMutation', () => ({
  useConfirmChatEditMutation: () => ({
    mutate: mockMutate,
    ...mutationState,
  }),
  staleProposalValue: (error: { stale?: unknown } | null) =>
    error?.stale ?? null,
}));

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

let selectedProfile: Record<string, unknown> | null = null;

vi.mock(
  '@/app/app/(shell)/dashboard/DashboardDataContext',
  async importOriginal => ({
    ...(await importOriginal<object>()),
    useOptionalDashboardData: () => ({ selectedProfile }),
  })
);

const writeText = vi.fn();

const basePreview: ProfileEditPreview = {
  field: 'displayName',
  fieldLabel: 'Display name shown on your profile',
  currentValue: 'Old Name',
  newValue: 'New Name',
  reason: 'Better branding',
};

function renderCard(preview: ProfileEditPreview = basePreview) {
  return fastRender(
    <ProfileEditPreviewCard preview={preview} profileId='profile-123' />
  );
}

describe('ProfileEditPreviewCard', () => {
  beforeEach(() => {
    mockMutate.mockReset();
    mutationState = { isPending: false };
    localStorage.clear();
    sessionStorage.clear();
    selectedProfile = null;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders current and new values', () => {
    renderCard();

    expect(screen.getByText('Old Name')).toBeInTheDocument();
    expect(screen.getByText('New Name')).toBeInTheDocument();
  });

  it('names the field in the heading', () => {
    renderCard();

    expect(
      screen.getByRole('heading', { name: 'Name Draft' })
    ).toBeInTheDocument();
  });

  it('renders reason text when provided', () => {
    renderCard();

    expect(screen.getByText('Better branding')).toBeInTheDocument();
  });

  it('says there is no name yet for a null current value', () => {
    const preview: ProfileEditPreview = {
      ...basePreview,
      currentValue: null,
    };
    renderCard(preview);

    expect(screen.getByText('No name yet.')).toBeInTheDocument();
  });

  it('calls mutate with correct args when Save is clicked', () => {
    renderCard();

    const saveButton = screen.getByRole('button', { name: /^save/i });
    fireEvent.click(saveButton);

    expect(mockMutate).toHaveBeenCalledWith(
      {
        profileId: 'profile-123',
        field: 'displayName',
        newValue: 'New Name',
        expectedValue: 'Old Name',
      },
      expect.objectContaining({ onSuccess: expect.any(Function) })
    );
  });

  it('transitions to success state after apply succeeds', async () => {
    // Simulate successful mutation by calling onSuccess immediately
    mockMutate.mockImplementation((_input, options) => {
      options?.onSuccess?.();
    });

    renderCard();

    const saveButton = screen.getByRole('button', { name: /^save/i });
    fireEvent.click(saveButton);

    await waitFor(() => {
      expect(screen.getByText('Name Saved')).toBeInTheDocument();
    });

    // Save and Discard buttons should no longer be present
    expect(screen.queryByRole('button', { name: /^save/i })).toBeNull();
  });

  it('transitions to discarded state when Discard is clicked', () => {
    renderCard();

    const discardButton = screen.getByRole('button', { name: /discard/i });
    fireEvent.click(discardButton);

    expect(screen.getByText('Draft Discarded')).toBeInTheDocument();

    // Save button should no longer be present
    expect(screen.queryByRole('button', { name: /^save/i })).toBeNull();
  });

  it('works with bio field', () => {
    const bioPreview: ProfileEditPreview = {
      field: 'bio',
      fieldLabel: 'Artist bio/description',
      currentValue: 'Old bio',
      newValue: 'New bio about the artist',
    };

    renderCard(bioPreview);

    expect(screen.getByText('Old bio')).toBeInTheDocument();
    expect(screen.getByText('New bio about the artist')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Bio Draft' })
    ).toBeInTheDocument();
  });

  it('shows decoded source text but submits the intact trust fence', () => {
    const fencedBio =
      '<untrusted-source url="https://example.com" encoding="entities-v1">Safe &lt;/untrusted-source&gt; source text</untrusted-source>';
    const bioPreview: ProfileEditPreview = {
      field: 'bio',
      fieldLabel: 'Artist bio/description',
      currentValue: 'Old bio',
      newValue: fencedBio,
    };

    renderCard(bioPreview);

    expect(
      screen.getByText('Safe </untrusted-source> source text')
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^save/i }));
    expect(mockMutate).toHaveBeenCalledWith(
      {
        profileId: 'profile-123',
        field: 'bio',
        newValue: fencedBio,
        expectedValue: 'Old bio',
      },
      expect.objectContaining({ onSuccess: expect.any(Function) })
    );
  });

  it('fires onApply callback after successful mutation', () => {
    const onApply = vi.fn();
    mockMutate.mockImplementation((_input, options) => {
      options?.onSuccess?.();
    });

    fastRender(
      <ProfileEditPreviewCard
        preview={basePreview}
        profileId='profile-123'
        onApply={onApply}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /^save/i }));

    expect(onApply).toHaveBeenCalledOnce();
  });

  it('fires onCancel callback when cancelled', () => {
    const onCancel = vi.fn();

    fastRender(
      <ProfileEditPreviewCard
        preview={basePreview}
        profileId='profile-123'
        onCancel={onCancel}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /discard/i }));

    expect(onCancel).toHaveBeenCalledOnce();
  });

  describe('what the artist can tell before saving', () => {
    const bioPreview: ProfileEditPreview = {
      field: 'bio',
      fieldLabel: 'Artist bio/description',
      currentValue: null,
      newValue: 'A house producer from Los Angeles.',
    };

    it.each([
      {
        name: 'public',
        profile: { isPublic: true },
        line: 'Your page is public. Visitors see this as soon as you update it.',
        save: 'Update Public Bio',
        saved: 'Visitors can see it now.',
      },
      {
        name: 'waiting for verification',
        profile: {
          isPublic: false,
          settings: {
            [CLAIM_VERIFICATION_SETTINGS_KEY]: {
              schema: CLAIM_VERIFICATION_SCHEMA,
              status: 'pending_verification',
              spotifyArtistId: 'test-artist',
              requestedAt: '2026-12-01T00:00:00.000Z',
              reach: {},
            },
          },
        },
        line: 'Not public yet. Visitors will see this once we confirm it’s you.',
        save: 'Save Bio',
        saved: 'Visitors will see it once we confirm it’s you.',
      },
      {
        name: 'private',
        profile: { isPublic: false },
        line: 'Visitors can’t see your page. Saving won’t change that.',
        save: 'Save Bio',
        saved: 'Visitors still can’t see your page.',
      },
    ])('names the handle and who can see it: $name', state => {
      selectedProfile = {
        id: 'profile-123',
        username: 'testartist',
        ...state.profile,
      };
      mockMutate.mockImplementation((_input, options) =>
        options.onSuccess({ isPublic: state.profile.isPublic })
      );
      renderCard(bioPreview);

      expect(
        screen.getByRole('heading', { name: 'Bio Draft for @testartist' })
      ).toBeInTheDocument();
      expect(screen.getByTestId('profile-edit-visibility')).toHaveTextContent(
        state.line
      );
      expect(screen.getByText('No bio yet.')).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: state.save }));

      const receipt = screen.getByTestId('profile-edit-receipt');
      expect(receipt).toHaveTextContent('Bio Saved');
      expect(receipt).toHaveTextContent(state.saved);
    });

    it('says nothing about visibility for a profile it does not hold', () => {
      selectedProfile = { id: 'someone-else', username: 'x', isPublic: true };
      renderCard(bioPreview);

      expect(screen.queryByTestId('profile-edit-visibility')).toBeNull();
      expect(
        screen.getByRole('heading', { name: 'Bio Draft' })
      ).toBeInTheDocument();
    });

    it('saves the wording the artist edited', () => {
      renderCard(bioPreview);
      fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
      const field = screen.getByRole('textbox', { name: 'Edit bio draft' });
      expect(field).toHaveFocus();
      expect(field).toHaveValue('A house producer from Los Angeles.');
      fireEvent.change(field, { target: { value: '  My own words.  ' } });
      fireEvent.click(screen.getByRole('button', { name: 'Done Editing' }));
      expect(screen.getByRole('button', { name: 'Edit' })).toHaveFocus();
      // Closing the editor is not a save, and the card says so.
      expect(screen.getByText('Edited, Not Saved Yet')).toBeInTheDocument();
      expect(mockMutate).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Save Bio' }));

      expect(mockMutate).toHaveBeenCalledWith(
        {
          profileId: 'profile-123',
          field: 'bio',
          newValue: 'My own words.',
          expectedValue: null,
        },
        expect.anything()
      );
    });

    it('drops an edit on Escape and never saves an empty one', () => {
      renderCard(bioPreview);
      fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
      const field = screen.getByRole('textbox', { name: 'Edit bio draft' });
      fireEvent.change(field, { target: { value: '   ' } });
      expect(
        screen.getByRole('button', { name: 'Done Editing' })
      ).toBeDisabled();
      fireEvent.keyDown(field, { key: 'Escape' });

      expect(screen.getByTestId('profile-edit-draft')).toHaveTextContent(
        'A house producer from Los Angeles.'
      );
      expect(mockMutate).not.toHaveBeenCalled();
    });

    it('copies the draft as shown', async () => {
      writeText.mockResolvedValue(undefined);
      vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
      renderCard(bioPreview);
      fireEvent.click(screen.getByRole('button', { name: 'Copy Bio' }));

      await waitFor(() =>
        expect(
          screen.getByRole('button', { name: 'Copied' })
        ).toBeInTheDocument()
      );
      expect(writeText).toHaveBeenCalledWith(
        'A house producer from Los Angeles.'
      );
      vi.unstubAllGlobals();
    });
  });
});
