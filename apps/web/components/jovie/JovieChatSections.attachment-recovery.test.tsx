import { fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps, ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ChatComposerSurface } from './JovieChatSections';

vi.mock('./components', () => ({
  ChatInput: () => <input aria-label='Message' />,
  ChatEmptyStateComposerRegion: () => null,
  ChatConversationComposerSkeleton: () => null,
  ChatMessage: () => null,
  ChatMessageSkeleton: () => null,
  ErrorDisplay: () => null,
  ScrollToBottom: () => null,
}));
vi.mock(
  './components/ChatUsageAlert',
  () => import('@/tests/fixtures/chat-usage-slot')
);
vi.mock('@/components/organisms/o-presence/PageComposerHost', () => ({
  PageComposerHost: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

function props(): ComponentProps<typeof ChatComposerSurface> {
  return {
    chatInputProps: {
      value: '',
      onChange: vi.fn(),
      onSubmit: vi.fn(),
      isLoading: false,
      isSubmitting: false,
    },
    showThreadView: true,
    isRateLimited: false,
    manifestCollapsed: false,
    showChips: false,
    pendingFiles: [
      {
        id: 'file',
        name: 'notes.txt',
        size: 5,
        mediaType: 'text/plain',
        kind: 'document',
        kindLabel: 'Document',
        progress: 100,
        speed: 0,
        status: 'failed',
        confirmationRetry: {
          blobPathname: 'chat/notes.txt',
          fileName: 'notes.txt',
          fileMimeType: 'text/plain',
        },
      },
    ],
    aggregate: {
      total: 1,
      done: 0,
      overallPct: 0,
      speed: '—',
      eta: '—',
      locked: 0,
    },
    isUploading: false,
    isPro: true,
    onRemoveFile: vi.fn(),
    onRetryFile: vi.fn(),
    onEmptyFileFocus: () =>
      screen.getByRole('textbox', { name: 'Message' }).focus(),
    onCollapseManifest: vi.fn(),
    onExpandManifest: vi.fn(),
  };
}

describe('ChatComposerSurface attachment recovery', () => {
  it('derives expanded visibility and wires recovery, removal and composer focus', () => {
    const callbacks = props();
    render(<ChatComposerSurface {...callbacks} />);
    fireEvent.click(screen.getByRole('button', { name: 'Retry notes.txt' }));
    expect(callbacks.onRetryFile).toHaveBeenCalledWith('file');
    expect(
      screen.getByRole('button', { name: 'Remove notes.txt' })
    ).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Remove notes.txt' }));
    expect(callbacks.onRemoveFile).toHaveBeenCalledWith('file');
    expect(screen.getByRole('textbox', { name: 'Message' })).toHaveFocus();
    fireEvent.click(
      screen.getByRole('button', { name: 'Collapse Upload Manifest' })
    );
    expect(callbacks.onCollapseManifest).toHaveBeenCalledOnce();
  });

  it('keeps a failed collapsed manifest expandable and honors explicit visibility', () => {
    const callbacks = props();
    const view = render(
      <ChatComposerSurface {...callbacks} manifestCollapsed />
    );
    expect(
      screen.queryByRole('button', { name: 'Remove notes.txt' })
    ).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: /Uploading 1 attachments/ })
    );
    expect(callbacks.onExpandManifest).toHaveBeenCalledOnce();
    view.rerender(<ChatComposerSurface {...callbacks} showManifest={false} />);
    expect(
      screen.queryByText('Upload needs attention')
    ).not.toBeInTheDocument();
  });

  it('hides a completed collapsed manifest by default and retains the explicit override', () => {
    const callbacks = props();
    const completed = {
      ...callbacks,
      manifestCollapsed: true,
      pendingFiles: [
        { ...callbacks.pendingFiles[0], status: 'ready' as const },
      ],
      aggregate: { ...callbacks.aggregate, done: 1, overallPct: 100 },
    };
    const view = render(<ChatComposerSurface {...completed} />);
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    view.rerender(<ChatComposerSurface {...completed} showManifest />);
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
  });
});
