import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { fastRender } from '@/tests/utils/fast-render';
import {
  type ProfileEditPreview,
  ProfileEditPreviewCard,
} from './ProfileEditPreviewCard';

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

const basePreview: ProfileEditPreview = {
  field: 'displayName',
  fieldLabel: 'Display name',
  currentValue: 'Old Name',
  newValue: 'New Name',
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
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders current and new values', async () => {
    const { container } = renderCard();

    expect(screen.getByText('Old Name')).toBeInTheDocument();
    expect(screen.getByText('New Name')).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('shows provenance, a reason, and placeholders for unset values', async () => {
    const { container } = renderCard({
      field: 'genres',
      fieldLabel: 'Genres',
      currentValue: null,
      newValue: [],
      reason: 'Matched from your press kit',
      sourceUrl: 'https://www.example.com/press',
    });

    expect(screen.getByText('No genres yet.')).toBeInTheDocument();
    expect(screen.getByText('None')).toBeInTheDocument();
    expect(screen.getByText('Matched from your press kit')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'example.com' })).toHaveAttribute(
      'href',
      'https://www.example.com/press'
    );
    await expectNoA11yViolations(container);
  });

  it('hides provenance when the source URL cannot be parsed', () => {
    renderCard({ ...basePreview, sourceUrl: 'not a url' });

    expect(screen.queryByText(/imported from/i)).not.toBeInTheDocument();
  });

  it('locks both actions while the edit is being applied', async () => {
    mutationState = { isPending: true };
    const { container } = renderCard();

    expect(screen.getByRole('button', { name: /saving/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /discard/i })).toBeDisabled();
    await expectNoA11yViolations(container);
  });

  it('applies the edit through the mutation on Save', () => {
    renderCard();

    fireEvent.click(screen.getByRole('button', { name: /^save/i }));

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

  it('shows decoded source text but submits the intact trust fence', () => {
    const fencedBio =
      '<untrusted-source url="https://example.com" encoding="entities-v1">Safe &lt;/untrusted-source&gt; source text</untrusted-source>';

    renderCard({
      field: 'bio',
      fieldLabel: 'Artist bio/description',
      currentValue: 'Old bio',
      newValue: fencedBio,
    });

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

  it('shows clean text for an older HTML-encoded bio proposal without applying it', () => {
    const fencedBio =
      '<untrusted-source url="https://example.com" encoding="entities-v1">&amp;lt;p&amp;gt;&amp;lt;b&amp;gt;An artist.&amp;lt;/b&amp;gt;&amp;lt;/p&amp;gt;&amp;lt;p&amp;gt;New music.&amp;lt;/p&amp;gt;</untrusted-source>';
    const { container } = renderCard({
      field: 'bio',
      fieldLabel: 'Artist bio/description',
      currentValue: null,
      newValue: fencedBio,
      sourceUrl: 'https://example.com',
    });

    expect(screen.getByText('An artist. New music.')).toHaveTextContent(
      'An artist. New music.'
    );
    expect(container.textContent).not.toContain('&lt;');
    expect(mockMutate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /^save/i }));
    expect(mockMutate).toHaveBeenCalledWith(
      expect.objectContaining({ newValue: fencedBio }),
      expect.anything()
    );
  });

  it('transitions to the saved state after a successful mutation', async () => {
    mockMutate.mockImplementation((_input, options) => {
      options?.onSuccess?.();
    });

    const { container } = renderCard();

    fireEvent.click(screen.getByRole('button', { name: /^save/i }));

    await waitFor(() => {
      expect(screen.getByText('Name Saved')).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: /^save/i })).toBeNull();
    await expectNoA11yViolations(container);
  });

  it('transitions to the discarded state on Discard', async () => {
    const onCancel = vi.fn();
    const { container } = fastRender(
      <ProfileEditPreviewCard
        preview={basePreview}
        profileId='profile-123'
        onCancel={onCancel}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /discard/i }));

    expect(screen.getByText('Draft Discarded')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^save/i })).toBeNull();
    expect(onCancel).toHaveBeenCalledOnce();
    expect(mockMutate).not.toHaveBeenCalled();
    await expectNoA11yViolations(container);
  });
});
