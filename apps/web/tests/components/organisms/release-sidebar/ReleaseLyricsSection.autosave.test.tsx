import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Mock drawer components
vi.mock('@/components/molecules/drawer', () => ({
  DrawerButton: ({
    children,
    ...props
  }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button type='button' {...props}>
      {children}
    </button>
  ),
  DrawerSection: ({
    title,
    children,
  }: {
    title: string;
    children?: React.ReactNode;
  }) => (
    <section data-testid='drawer-section'>
      <h3>{title}</h3>
      {children}
    </section>
  ),
  DrawerSurfaceCard: ({
    children,
    variant,
  }: {
    children?: React.ReactNode;
    variant?: 'card' | 'flat';
  }) => (
    <div data-testid='release-lyrics-surface' data-variant={variant ?? 'card'}>
      {children}
    </div>
  ),
}));

vi.mock('sonner', () => ({
  toast: {
    info: vi.fn(),
    success: vi.fn(),
    error: vi.fn(),
  },
}));

const { ReleaseLyricsSection } = await import(
  '@/components/organisms/release-sidebar/ReleaseLyricsSection'
);

describe('ReleaseLyricsSection auto-save', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('auto-saves lyrics after debounce delay (1500ms)', async () => {
    const onSaveLyrics = vi.fn().mockResolvedValue(undefined);
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

    render(
      <ReleaseLyricsSection
        releaseId='r1'
        lyrics=''
        isEditable={true}
        onSaveLyrics={onSaveLyrics}
      />
    );

    const textarea = screen.getByPlaceholderText('Paste your lyrics here');
    await user.type(textarea, 'Hello world');

    // Should not have saved yet (within debounce)
    expect(onSaveLyrics).not.toHaveBeenCalled();

    // Advance past debounce
    vi.advanceTimersByTime(1600);

    await waitFor(() => {
      expect(onSaveLyrics).toHaveBeenCalledWith('r1', 'Hello world');
    });
  });

  it('shows saving indicator during save', async () => {
    let resolvePromise: () => void;
    const savePromise = new Promise<void>(resolve => {
      resolvePromise = resolve;
    });
    const onSaveLyrics = vi.fn().mockReturnValue(savePromise);
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

    render(
      <ReleaseLyricsSection
        releaseId='r1'
        lyrics=''
        isEditable={true}
        onSaveLyrics={onSaveLyrics}
      />
    );

    const textarea = screen.getByPlaceholderText('Paste your lyrics here');
    await user.type(textarea, 'Test');

    // Advance past debounce
    vi.advanceTimersByTime(1600);

    await waitFor(() => {
      expect(screen.getByText('Saving…')).toBeInTheDocument();
    });

    // Resolve the save
    resolvePromise!();

    await waitFor(() => {
      expect(screen.getByText('Saved')).toBeInTheDocument();
    });
  });

  it('keeps the draft visible and offers retry when auto-save fails', async () => {
    const onSaveLyrics = vi
      .fn()
      .mockRejectedValueOnce(new Error('save failed'))
      .mockResolvedValueOnce(undefined);
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

    render(
      <ReleaseLyricsSection
        releaseId='r1'
        lyrics=''
        isEditable={true}
        onSaveLyrics={onSaveLyrics}
      />
    );

    const textarea = screen.getByPlaceholderText('Paste your lyrics here');
    await user.type(textarea, 'Retry me');

    vi.advanceTimersByTime(1600);

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(
        'Failed to save lyrics. Your draft is still here.'
      );
    });

    await user.click(screen.getByRole('button', { name: 'Retry save' }));

    await waitFor(() => {
      expect(onSaveLyrics).toHaveBeenCalledTimes(2);
    });
    expect(textarea).toHaveValue('Retry me');
  });

  it('does not auto-save when not editable', async () => {
    const onSaveLyrics = vi.fn().mockResolvedValue(undefined);

    render(
      <ReleaseLyricsSection
        releaseId='r1'
        lyrics=''
        isEditable={false}
        onSaveLyrics={onSaveLyrics}
      />
    );

    // Textarea should be disabled
    const textarea = screen.getByPlaceholderText('Paste your lyrics here');
    expect(textarea).toBeDisabled();

    // Advance well past debounce
    vi.advanceTimersByTime(5000);

    expect(onSaveLyrics).not.toHaveBeenCalled();
  });

  it('does not auto-save when draft equals original lyrics', async () => {
    const onSaveLyrics = vi.fn().mockResolvedValue(undefined);

    render(
      <ReleaseLyricsSection
        releaseId='r1'
        lyrics='Existing lyrics'
        isEditable={true}
        onSaveLyrics={onSaveLyrics}
      />
    );

    // Advance well past debounce — no changes so should not save
    vi.advanceTimersByTime(5000);

    expect(onSaveLyrics).not.toHaveBeenCalled();
  });

  it('uses dynamic rows based on content — small when empty, larger when has content', () => {
    const { rerender } = render(
      <ReleaseLyricsSection releaseId='r1' lyrics='' isEditable={true} />
    );

    const textarea = screen.getByPlaceholderText('Paste your lyrics here');
    expect(textarea).toHaveAttribute('rows', '4');

    rerender(
      <ReleaseLyricsSection
        releaseId='r1'
        lyrics='Some lyrics here'
        isEditable={true}
      />
    );

    expect(textarea).toHaveAttribute('rows', '10');
  });

  it('debounces — only the last change triggers save', async () => {
    const onSaveLyrics = vi.fn().mockResolvedValue(undefined);
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

    render(
      <ReleaseLyricsSection
        releaseId='r1'
        lyrics=''
        isEditable={true}
        onSaveLyrics={onSaveLyrics}
      />
    );

    const textarea = screen.getByPlaceholderText('Paste your lyrics here');

    // Type fast — each keystroke should reset debounce
    await user.type(textarea, 'abc');

    // Advance past debounce
    vi.advanceTimersByTime(1600);

    await waitFor(() => {
      // Should only save once with final value
      expect(onSaveLyrics).toHaveBeenCalledTimes(1);
      expect(onSaveLyrics).toHaveBeenCalledWith('r1', 'abc');
    });
  });

  it('flushes a pending edit when unmounted inside the debounce window', async () => {
    const onSaveLyrics = vi.fn().mockResolvedValue(undefined);
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

    const { unmount } = render(
      <ReleaseLyricsSection
        releaseId='r1'
        lyrics=''
        isEditable={true}
        onSaveLyrics={onSaveLyrics}
      />
    );

    await user.type(
      screen.getByPlaceholderText('Paste your lyrics here'),
      'Last words'
    );
    expect(onSaveLyrics).not.toHaveBeenCalled();

    unmount();

    await waitFor(() => {
      expect(onSaveLyrics).toHaveBeenCalledWith('r1', 'Last words');
    });

    // The flushed save is the only one: the cancelled debounce never fires.
    vi.advanceTimersByTime(5000);
    expect(onSaveLyrics).toHaveBeenCalledTimes(1);
  });

  it('flushes the old release text to the old release id on release switch', async () => {
    const onSaveLyrics = vi.fn().mockResolvedValue(undefined);
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

    const { rerender } = render(
      <ReleaseLyricsSection
        releaseId='r1'
        lyrics=''
        isEditable={true}
        onSaveLyrics={onSaveLyrics}
      />
    );

    await user.type(
      screen.getByPlaceholderText('Paste your lyrics here'),
      'For release one'
    );
    expect(onSaveLyrics).not.toHaveBeenCalled();

    rerender(
      <ReleaseLyricsSection
        releaseId='r2'
        lyrics='Release two lyrics'
        isEditable={true}
        onSaveLyrics={onSaveLyrics}
      />
    );

    await waitFor(() => {
      expect(onSaveLyrics).toHaveBeenCalledWith('r1', 'For release one');
    });
    expect(screen.getByPlaceholderText('Paste your lyrics here')).toHaveValue(
      'Release two lyrics'
    );

    vi.advanceTimersByTime(5000);
    expect(onSaveLyrics).toHaveBeenCalledTimes(1);
  });

  it('keeps text typed during a save round-trip when the saved lyrics prop arrives', async () => {
    let resolveFirstSave: () => void = () => {};
    const onSaveLyrics = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<void>(resolve => {
            resolveFirstSave = resolve;
          })
      )
      .mockResolvedValue(undefined);
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

    const { rerender } = render(
      <ReleaseLyricsSection
        releaseId='r1'
        lyrics=''
        isEditable={true}
        onSaveLyrics={onSaveLyrics}
      />
    );

    const textarea = screen.getByPlaceholderText('Paste your lyrics here');
    await user.type(textarea, 'AB');
    vi.advanceTimersByTime(1600);
    await waitFor(() => {
      expect(onSaveLyrics).toHaveBeenCalledWith('r1', 'AB');
    });

    // Typed while the first save is still in flight.
    await user.type(textarea, 'C');

    // Parent re-supplies the text the first save persisted.
    rerender(
      <ReleaseLyricsSection
        releaseId='r1'
        lyrics='AB'
        isEditable={true}
        onSaveLyrics={onSaveLyrics}
      />
    );
    expect(textarea).toHaveValue('ABC');

    resolveFirstSave();
    vi.advanceTimersByTime(1600);

    await waitFor(() => {
      expect(onSaveLyrics).toHaveBeenLastCalledWith('r1', 'ABC');
    });
    expect(textarea).toHaveValue('ABC');
  });

  it('adopts an external lyrics change while the draft has no local edits', () => {
    const { rerender } = render(
      <ReleaseLyricsSection
        releaseId='r1'
        lyrics='Before format'
        isEditable={true}
      />
    );

    rerender(
      <ReleaseLyricsSection
        releaseId='r1'
        lyrics='After format'
        isEditable={true}
      />
    );

    expect(screen.getByPlaceholderText('Paste your lyrics here')).toHaveValue(
      'After format'
    );
  });

  it('renders in flat mode without changing autosave affordances', () => {
    render(
      <ReleaseLyricsSection
        releaseId='r1'
        lyrics='Some lyrics here'
        isEditable={true}
        variant='flat'
      />
    );

    expect(screen.getByTestId('release-lyrics-surface')).toBeInTheDocument();
    expect(screen.getByTestId('release-lyrics-surface')).toHaveAttribute(
      'data-variant',
      'flat'
    );
    expect(screen.getByPlaceholderText('Paste your lyrics here')).toHaveValue(
      'Some lyrics here'
    );
    expect(screen.getByRole('button', { name: /^copy$/i })).toBeInTheDocument();
  });
});
