import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LibraryShareDropCreator } from '@/components/features/library-share/LibraryShareDropCreator';
import { toast } from '@/components/feedback';

vi.mock('@/components/feedback', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

import userEvent from '@testing-library/user-event';
import { expectSharedButtonSides } from '@/tests/fixtures/shared-button-sides';
import { setupMenuInteractions } from '@/tests/utils/menu-interactions';

afterEach(() => expectSharedButtonSides());

setupMenuInteractions();
describe('LibraryShareDropCreator', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps the chosen layout and expiry on their labeled controls', async () => {
    const user = userEvent.setup();
    render(
      <LibraryShareDropCreator releaseIds={['release-1']} defaultTitle='Demo' />
    );
    await user.click(screen.getByTestId('library-share-create-trigger'));
    for (const [label, choice] of [
      ['Layout', 'Reel'],
      ['Expires', '30 days'],
    ] as const) {
      const control = screen.getByRole('combobox', { name: label });
      await user.click(control);
      await user.click(screen.getByRole('option', { name: choice }));
      expect(control).toHaveTextContent(choice);
    }
  });

  it('lets artists curate a multi-asset private share set', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        shareUrl: 'https://jov.ie/drop/multi-token',
      }),
    });
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('navigator', {
      clipboard: { writeText: vi.fn().mockResolvedValue(undefined) },
    });

    render(
      <LibraryShareDropCreator
        releaseIds={['release-1']}
        candidateAssets={[
          { id: 'release-1', title: 'Midnight Drive' },
          { id: 'release-2', title: 'Sunrise Loop' },
          { id: 'release-3', title: 'Afterhours' },
        ]}
        defaultTitle='Label Review Pack'
      />
    );

    fireEvent.click(screen.getByTestId('library-share-create-trigger'));

    expect(
      screen.getByTestId('library-share-asset-picker')
    ).toBeInTheDocument();
    expect(screen.getByTestId('library-share-asset-release-1')).toBeChecked();
    expect(
      screen.getByTestId('library-share-asset-release-2')
    ).not.toBeChecked();

    fireEvent.click(screen.getByTestId('library-share-asset-release-2'));
    fireEvent.click(screen.getByTestId('library-share-comment-toggle'));
    fireEvent.change(screen.getByTestId('library-share-comment-input'), {
      target: { value: 'For A&R only' },
    });
    fireEvent.click(screen.getByTestId('library-share-create-submit'));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/library/share-drops',
        expect.objectContaining({ method: 'POST' })
      );
    });

    const body = JSON.parse(
      (fetchMock.mock.calls[0]?.[1] as RequestInit).body as string
    ) as {
      readonly releaseIds: readonly string[];
      readonly message: string | null;
      readonly downloadsEnabled: boolean;
    };

    expect(body.releaseIds).toEqual(['release-1', 'release-2']);
    expect(body.message).toBe('For A&R only');
    expect(body.downloadsEnabled).toBe(true);
    expect(
      screen.getByTestId('library-share-created-panel')
    ).toBeInTheDocument();
    expect(screen.getByTestId('library-share-done-button')).toHaveClass(
      'h-auto',
      'min-h-8',
      'before:h-full',
      'before:min-h-11',
      'before:min-w-11'
    );
  });

  it.each(['missing', 'rejected'] as const)(
    'keeps a created link usable without claiming a copy when clipboard is %s',
    async clipboardState => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({
          ok: true,
          json: async () => ({ shareUrl: 'https://jov.ie/drop/ready-token' }),
        })
      );
      vi.stubGlobal(
        'navigator',
        clipboardState === 'missing'
          ? {}
          : {
              clipboard: {
                writeText: vi.fn().mockRejectedValue(new Error('Denied')),
              },
            }
      );
      render(
        <LibraryShareDropCreator
          releaseIds={['release-1']}
          defaultTitle='Single Drop'
          open
        />
      );
      fireEvent.click(screen.getByTestId('library-share-create-submit'));

      await waitFor(() =>
        expect(toast.error).toHaveBeenCalledWith('Could not copy link')
      );
      expect(screen.getByTestId('library-share-created-url')).toHaveTextContent(
        'https://jov.ie/drop/ready-token'
      );
      expect(
        screen.getByRole('link', { name: 'Open Share Link In New Tab' })
      ).toHaveAttribute('href', 'https://jov.ie/drop/ready-token');
      expect(screen.getByTestId('library-share-copy-button')).toHaveTextContent(
        'Copy'
      );
      expect(
        screen.getByTestId('library-share-copy-button')
      ).not.toHaveTextContent('Copied');
      expect(toast.success).not.toHaveBeenCalledWith('Share link copied');
    }
  );

  it.each([false, true])(
    'describes the submitted access protection (passphrase: %s)',
    async protectedLink => {
      let finishCreate!: (value: {
        ok: boolean;
        json: () => Promise<{ shareUrl: string }>;
      }) => void;
      const fetchMock = vi.fn().mockImplementation(
        () =>
          new Promise(resolve => {
            finishCreate = resolve;
          })
      );
      vi.stubGlobal('fetch', fetchMock);
      vi.stubGlobal('navigator', {
        clipboard: { writeText: vi.fn().mockResolvedValue(undefined) },
      });
      render(
        <LibraryShareDropCreator
          releaseIds={['release-1']}
          defaultTitle='Single Drop'
          open
        />
      );
      const passphrase = screen.getByTestId('library-share-passphrase-input');
      fireEvent.change(passphrase, {
        target: { value: protectedLink ? 'review-secret' : '' },
      });
      fireEvent.click(screen.getByTestId('library-share-create-submit'));
      // The receipt must describe the accepted request, not later edits to the form.
      fireEvent.change(passphrase, {
        target: { value: protectedLink ? '' : 'later-edit' },
      });
      finishCreate({
        ok: true,
        json: async () => ({ shareUrl: 'https://jov.ie/drop/access-token' }),
      });

      const result = await screen.findByTestId('library-share-created-panel');
      expect(result).toHaveTextContent('Share Link Ready');
      expect(result).toHaveTextContent(
        protectedLink
          ? 'Anyone with this link and the passphrase can view these files.'
          : 'Anyone with this link can view these files.'
      );
      expect(result).not.toHaveTextContent('Private');
      expect(JSON.parse(fetchMock.mock.calls[0][1].body).passphrase).toBe(
        protectedLink ? 'review-secret' : null
      );
    }
  );

  it('hides the asset picker for a single-release drop', () => {
    render(
      <LibraryShareDropCreator
        releaseIds={['release-1']}
        defaultTitle='Single Drop'
      />
    );

    fireEvent.click(screen.getByTestId('library-share-create-trigger'));

    expect(
      screen.queryByTestId('library-share-asset-picker')
    ).not.toBeInTheDocument();
    // Comment field is reserved while toggle starts off (layout-shift contract).
    expect(screen.getByTestId('library-share-comment-input')).toBeDisabled();
  });

  it('labels the trigger and a failed request in share-file terms', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: false, json: async () => ({}) })
    );
    render(
      <LibraryShareDropCreator
        releaseIds={['release-1']}
        defaultTitle='Single'
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Share files' }));
    fireEvent.click(screen.getByTestId('library-share-create-submit'));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Failed to create share page')
    );
  });

  it('refuses to deselect the last selected asset', () => {
    render(
      <LibraryShareDropCreator
        releaseIds={['release-1']}
        candidateAssets={[
          { id: 'release-1', title: 'Midnight Drive' },
          { id: 'release-2', title: 'Sunrise Loop' },
        ]}
        defaultTitle='Label Review Pack'
      />
    );

    fireEvent.click(screen.getByTestId('library-share-create-trigger'));
    expect(screen.getByTestId('library-share-asset-release-1')).toBeChecked();

    fireEvent.click(screen.getByTestId('library-share-asset-release-1'));
    expect(screen.getByTestId('library-share-asset-release-1')).toBeChecked();
    expect(
      screen.getByTestId('library-share-create-submit')
    ).not.toBeDisabled();
  });

  it('omits comment text when the comment toggle is off', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        shareUrl: 'https://jov.ie/drop/single-token',
      }),
    });
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('navigator', {
      clipboard: { writeText: vi.fn().mockResolvedValue(undefined) },
    });

    render(
      <LibraryShareDropCreator
        releaseIds={['release-1']}
        defaultTitle='Single Drop'
      />
    );

    fireEvent.click(screen.getByTestId('library-share-create-trigger'));
    fireEvent.click(screen.getByTestId('library-share-comment-toggle'));
    fireEvent.change(screen.getByTestId('library-share-comment-input'), {
      target: { value: 'Should not ship' },
    });
    // Turning the toggle off again must drop the note from the create payload.
    fireEvent.click(screen.getByTestId('library-share-comment-toggle'));
    expect(screen.getByTestId('library-share-comment-input')).toBeDisabled();
    fireEvent.click(screen.getByTestId('library-share-create-submit'));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalled();
    });

    const body = JSON.parse(
      (fetchMock.mock.calls[0]?.[1] as RequestInit).body as string
    ) as { readonly message: string | null };

    expect(body.message).toBeNull();
  });
});

describe('LibraryShareDropCreator controlled by the link row', () => {
  it('renders no standalone trigger and reports close to its owner', () => {
    const onOpenChange = vi.fn();
    const { rerender } = render(
      <LibraryShareDropCreator
        releaseIds={['release-1']}
        defaultTitle='Take Me Over files'
        open={false}
        onOpenChange={onOpenChange}
      />
    );
    expect(screen.queryByTestId('library-share-create-trigger')).toBeNull();
    expect(screen.queryByTestId('library-share-create-panel')).toBeNull();

    rerender(
      <LibraryShareDropCreator
        releaseIds={['release-1']}
        defaultTitle='Take Me Over files'
        open
        onOpenChange={onOpenChange}
      />
    );
    expect(screen.getByTestId('library-share-create-panel')).toHaveTextContent(
      'Share Files'
    );
    fireEvent.click(screen.getByTestId('library-share-create-cancel'));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

describe('LibraryShareDropCreator asset picker', () => {
  it('leads with the work being shared and contains long titles', () => {
    render(
      <LibraryShareDropCreator
        releaseIds={['release-3']}
        candidateAssets={[
          { id: 'release-1', title: 'Midnight Drive' },
          { id: 'release-3', title: 'Afterhours' },
        ]}
        defaultTitle='Afterhours files'
        open
      />
    );
    const picker = screen.getByTestId('library-share-asset-picker');
    expect(picker.className).toContain('min-w-0');
    const boxes = picker.querySelectorAll('input[type=checkbox]');
    expect(boxes[0]).toHaveAttribute(
      'data-testid',
      'library-share-asset-release-3'
    );
    expect(boxes[0]).toBeChecked();
  });
});
