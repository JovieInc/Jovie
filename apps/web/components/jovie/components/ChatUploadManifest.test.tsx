import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PRO_PLAN_DISPLAY_NAME as PRO_NAME } from '@/lib/config/plan-prices';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import type { PendingFile } from '../hooks/useChatFileAttachments';
import { ChatUploadManifest } from './ChatUploadManifest';

const checkout = await vi.hoisted(async () => {
  const { createUpgradeCheckoutFixture } = await import(
    '@/tests/fixtures/upgrade-checkout'
  );
  return createUpgradeCheckoutFixture();
});
vi.mock('@/lib/analytics', () => ({
  track: checkout.track,
  useFeatureFlag: () => true,
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: checkout.push }),
}));
vi.mock('@/lib/queries', () => ({
  useCheckoutMutation: () => ({
    mutate: checkout.mutate,
    reset: checkout.reset,
    isPending: false,
    error: null,
  }),
  usePricingOptionsQuery: () => checkout.pricing,
}));
beforeEach(() => vi.clearAllMocks());
// Exercise the real exit lifecycle instead of the shared Motion stub.
vi.unmock('motion/react');

const uploadingFile: PendingFile = {
  id: 'uploading-file',
  name: 'festival-master.wav',
  size: 48_600_000,
  mediaType: 'audio/wav',
  kind: 'audio',
  progress: 73,
  speed: 1_200_000,
  status: 'uploading',
  kindLabel: 'Audio',
};

const readyFile: PendingFile = {
  id: 'ready-file',
  name: 'cover-art.png',
  size: 3_200_000,
  mediaType: 'image/png',
  kind: 'image',
  progress: 100,
  speed: 0,
  status: 'ready',
  kindLabel: 'Image',
};

function renderManifest(
  props: Partial<ComponentProps<typeof ChatUploadManifest>> = {}
) {
  const files = props.files ?? [uploadingFile, readyFile];

  return render(
    <ChatUploadManifest
      files={files}
      aggregate={
        props.aggregate ?? {
          total: files.length,
          done: files.filter(file => file.status === 'ready').length,
          overallPct: 50,
          speed: '1.2 MB/s',
          eta: '12s',
        }
      }
      isUploading={props.isUploading ?? true}
      onRemove={props.onRemove ?? vi.fn()}
      onRetry={props.onRetry}
      onEmptyFocus={props.onEmptyFocus}
      lockedCount={props.lockedCount}
      isPro={props.isPro}
      collapsed={props.collapsed}
      onExpand={props.onExpand}
      onCollapse={props.onCollapse}
    />
  );
}

describe('ChatUploadManifest', () => {
  it('removes the named file from the keyboard and moves focus to the next row', async () => {
    const onRemove = vi.fn();
    renderManifest({ onRemove });
    const remove = screen.getByRole('button', {
      name: 'Remove festival-master.wav',
    });
    remove.focus();
    await userEvent.keyboard('{Enter}');
    expect(onRemove).toHaveBeenCalledWith('uploading-file');
    expect(
      screen.getByRole('button', { name: 'Remove cover-art.png' })
    ).toHaveFocus();
  });

  it('offers retry only for eligible verification failures and returns to remove focus', async () => {
    const onRetry = vi.fn();
    renderManifest({
      files: [
        {
          ...readyFile,
          status: 'failed',
          confirmationRetry: {
            blobPathname: 'chat/art.png',
            fileName: 'art.png',
            fileMimeType: 'image/png',
          },
        },
      ],
      onRetry,
      isUploading: false,
    });
    await userEvent.click(
      screen.getByRole('button', { name: 'Retry cover-art.png' })
    );
    expect(onRetry).toHaveBeenCalledWith('ready-file');
    expect(
      screen.getByRole('button', { name: 'Remove cover-art.png' })
    ).toHaveFocus();
    expect(screen.getByText('Upload needs attention')).toBeInTheDocument();
  });

  it('makes a removed row inert while its exit animation runs', () => {
    const onRemove = vi.fn();
    const onEmptyFocus = vi.fn();
    const { rerender } = renderManifest({ onRemove, onEmptyFocus });
    const removed = screen.getByRole('button', {
      name: 'Remove festival-master.wav',
    });
    const row = removed.closest('.system-b-chat-upload-manifest-row');
    removed.focus();
    fireEvent.click(removed);
    expect(onRemove).toHaveBeenCalledWith(uploadingFile.id);
    const successor = screen.getByRole('button', {
      name: 'Remove cover-art.png',
    });
    expect(successor).toHaveFocus();

    rerender(
      <ChatUploadManifest
        files={[readyFile]}
        aggregate={{ total: 1, done: 1, overallPct: 100, speed: '—', eta: '—' }}
        isUploading={false}
        onRemove={onRemove}
        onEmptyFocus={onEmptyFocus}
      />
    );

    expect(row).toBeInTheDocument();
    expect(row).toHaveAttribute('inert');
    expect(successor).toHaveFocus();

    fireEvent.click(successor);
    expect(onRemove).toHaveBeenLastCalledWith(readyFile.id);
    expect(onEmptyFocus).toHaveBeenCalledOnce();
  });

  it('restores composer focus when the last row is removed', async () => {
    const onEmptyFocus = vi.fn();
    renderManifest({ files: [readyFile], onEmptyFocus });
    await userEvent.click(
      screen.getByRole('button', { name: 'Remove cover-art.png' })
    );
    expect(onEmptyFocus).toHaveBeenCalledOnce();
    expect(
      screen.queryByRole('button', { name: /Retry/ })
    ).not.toBeInTheDocument();
  });

  it('renders canonical semantic progress for aggregate and per-file upload state', () => {
    renderManifest();

    expect(
      screen.getByRole('progressbar', {
        name: 'Upload progress: 1 of 2 files complete',
      })
    ).toHaveAttribute('aria-valuenow', '50');

    expect(
      screen.getByRole('progressbar', {
        name: 'Upload progress for festival-master.wav',
      })
    ).toHaveAttribute('aria-valuenow', '73');
  });

  it('clamps out-of-range upload percentages through the shared progress atom', () => {
    renderManifest({
      files: [{ ...uploadingFile, progress: 140 }],
      aggregate: {
        total: 1,
        done: 0,
        overallPct: -25,
        speed: '1.2 MB/s',
        eta: '12s',
      },
    });

    expect(
      screen.getByRole('progressbar', {
        name: 'Upload progress: 0 of 1 files complete',
      })
    ).toHaveAttribute('aria-valuenow', '0');

    expect(
      screen.getByRole('progressbar', {
        name: 'Upload progress for festival-master.wav',
      })
    ).toHaveAttribute('aria-valuenow', '100');
    expect(screen.getByText('0%')).toBeInTheDocument();
    expect(screen.queryByText('-25%')).not.toBeInTheDocument();
  });

  it('names the canonical paid plan on the locked-files pay gate', () => {
    const thread = '/app/chat/11111111-1111-4111-8111-111111111111';
    globalThis.history.replaceState({}, '', thread);
    renderManifest({ lockedCount: 2, isPro: false });

    expect(screen.getByText('2 files locked')).toBeInTheDocument();
    expect(
      screen.getByText(`Upgrade to ${PRO_NAME} for unlimited file uploads`)
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: `Upgrade to ${PRO_NAME}` })
    ).toBeEnabled();
    fireEvent.click(
      screen.getByRole('button', { name: `Upgrade to ${PRO_NAME}` })
    );
    globalThis.history.replaceState({}, '', '/');
    expect(checkout.push).toHaveBeenCalledWith(
      '/onboarding/checkout?source=intent&plan=pro&interval=month&returnTo=' +
        encodeURIComponent(thread)
    );
    expect(checkout.mutate).not.toHaveBeenCalled();
  });

  it('retires bespoke manifest bar fills in favor of ProgressBar ownership', () => {
    const manifestSource = readFileSync(
      resolve(__dirname, 'ChatUploadManifest.tsx'),
      'utf8'
    );
    const stylesSource = readFileSync(
      resolve(__dirname, '../../../styles/chat-file-upload.css'),
      'utf8'
    );

    expect(manifestSource).toContain('ProgressBar');
    expect(manifestSource).not.toContain(
      'system-b-chat-upload-manifest-bar-fill'
    );
    expect(manifestSource).not.toContain(
      'system-b-chat-upload-manifest-mini-bar-fill'
    );
    expect(stylesSource).not.toContain(
      'system-b-chat-upload-manifest-bar-fill'
    );
    expect(stylesSource).not.toContain(
      'system-b-chat-upload-manifest-mini-bar-fill'
    );
  });

  it('marks the header state with a bare glyph, not a coloured plate', () => {
    const manifestSource = readFileSync(
      resolve(__dirname, 'ChatUploadManifest.tsx'),
      'utf8'
    );

    expect(manifestSource).not.toContain('bg-accent-purple-subtle');
    expect(manifestSource).not.toContain('text-accent-purple');
    expect(manifestSource).toContain(
      "<Check className='h-3.5 w-3.5 text-success' />"
    );
  });

  it('keeps status copy on the WCAG AA status-text tokens', () => {
    const failedFile: PendingFile = {
      ...uploadingFile,
      id: 'failed-file',
      status: 'failed',
      error: 'Upload failed',
    };
    renderManifest({
      files: [failedFile],
      isUploading: false,
      aggregate: {
        total: 1,
        done: 0,
        overallPct: 0,
        speed: '0 B/s',
        eta: '—',
      },
    });

    expect(screen.getByText('Upload failed')).toHaveClass('text-error-text');

    const manifestSource = readFileSync(
      resolve(__dirname, './ChatUploadManifest.tsx'),
      'utf8'
    );
    expect(manifestSource).toContain("return 'text-warning-text';");
    expect(manifestSource).toContain("return 'text-success-text';");
    expect(manifestSource).not.toContain("return 'text-error';");
    expect(manifestSource).not.toContain("return 'text-warning';");
  });

  it('collapses the expanded manifest from its header control', async () => {
    const onCollapse = vi.fn();
    const user = userEvent.setup();
    const { container } = renderManifest({ onCollapse });

    await user.click(
      screen.getByRole('button', { name: 'Collapse Upload Manifest' })
    );

    expect(onCollapse).toHaveBeenCalledTimes(1);
    await expectNoA11yViolations(container);
  });

  it('expands the collapsed summary when it is pressed', async () => {
    const onExpand = vi.fn();
    const user = userEvent.setup();
    const { container } = renderManifest({ collapsed: true, onExpand });

    await user.click(
      screen.getByRole('button', { name: /Uploading 2 attachments/ })
    );

    expect(onExpand).toHaveBeenCalledTimes(1);
    await expectNoA11yViolations(container);
  });

  it('renders nothing without files', async () => {
    const { container } = renderManifest({
      files: [],
      aggregate: { total: 0, done: 0, overallPct: 0, speed: '0 B/s', eta: '—' },
    });

    expect(container).toBeEmptyDOMElement();
    await expectNoA11yViolations(container);
  });

  it('keeps the locked-files and duplicate states accessible', async () => {
    const { container } = renderManifest({
      files: [readyFile, { ...uploadingFile, id: 'dup', status: 'duplicate' }],
      lockedCount: 1,
      isPro: false,
      isUploading: false,
    });

    expect(screen.getByText('1 duplicate skipped')).toBeInTheDocument();
    expect(screen.getByText('1 file locked')).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('reserves the thumbnail box with explicit image dimensions', () => {
    renderManifest({
      files: [{ ...readyFile, previewUrl: 'blob:cover-art' }],
    });

    const thumb = screen.getByRole('img', { name: 'cover-art.png' });
    expect(thumb).toHaveAttribute('width', '30');
    expect(thumb).toHaveAttribute('height', '30');
  });
  it('does not offer another subscription for paid users with locked files', () => {
    renderManifest({ lockedCount: 2, isPro: true });
    expect(
      screen.queryByRole('button', { name: `Upgrade to ${PRO_NAME}` })
    ).not.toBeInTheDocument();
    expect(checkout.mutate).not.toHaveBeenCalled();
  });

  describe('says what really happened to every file', () => {
    const lockedFile = (id: string): PendingFile => ({
      ...readyFile,
      id,
      name: `${id}.png`,
      progress: 0,
      status: 'locked',
    });
    const idleAggregate = (done: number, total: number) => ({
      total,
      done,
      overallPct: 0,
      speed: '—',
      eta: '—',
    });
    const header = (container: HTMLElement) =>
      container.querySelector('.system-b-chat-upload-manifest > div');

    it('says the files are locked, with no check, no complete and no 0%, when all are locked', () => {
      const files = [lockedFile('a'), lockedFile('b')];
      const { container } = renderManifest({
        files,
        isUploading: false,
        aggregate: idleAggregate(0, 2),
      });

      expect(screen.getByText('These files are locked')).toBeInTheDocument();
      expect(screen.queryByText(/complete/i)).toBeNull();
      expect(screen.queryByText('0%')).toBeNull();
      expect(
        screen.queryByRole('progressbar', { name: /Upload progress:/ })
      ).toBeNull();
      expect(header(container)?.querySelector('.text-success')).toBeNull();
    });

    it('counts each kind, with no check, when some are done and others are not', () => {
      const files: PendingFile[] = [
        readyFile,
        lockedFile('locked'),
        { ...readyFile, id: 'failed', name: 'failed.png', status: 'failed' },
        {
          ...readyFile,
          id: 'cancelled',
          name: 'cancelled.png',
          status: 'cancelled',
        },
      ];
      const { container } = renderManifest({
        files,
        isUploading: false,
        aggregate: { ...idleAggregate(1, 4), overallPct: 25 },
      });

      expect(
        screen.getByText('1 uploaded, 1 locked, 1 failed, 1 cancelled')
      ).toBeInTheDocument();
      expect(screen.queryByText('Upload complete')).toBeNull();
      expect(header(container)?.querySelector('.text-success')).toBeNull();
    });

    it('keeps the complete heading and check when every file is done', () => {
      const { container } = renderManifest({
        files: [readyFile],
        isUploading: false,
        aggregate: {
          total: 1,
          done: 1,
          overallPct: 100,
          speed: '—',
          eta: 'Complete',
        },
      });

      expect(screen.getByText('Upload complete')).toBeInTheDocument();
      expect(header(container)?.querySelector('.text-success')).not.toBeNull();
      expect(screen.getByText('1 done · Complete')).toBeInTheDocument();
    });

    it('never prints a separator next to nothing', () => {
      const { container } = renderManifest({
        files: [readyFile, lockedFile('locked')],
        isUploading: false,
        aggregate: { ...idleAggregate(1, 2), speed: '', eta: '—' },
      });

      expect(screen.getByText('1 done')).toBeInTheDocument();
      for (const node of container.querySelectorAll('p')) {
        const text = node.textContent ?? '';
        expect(text).not.toMatch(/^\s*·|·\s*$|·\s*·/);
      }
    });

    it('keeps the offer accessible on a phone without cached pricing', () => {
      const options = checkout.pricing.data.options;
      checkout.pricing.data.options = [];
      try {
        renderManifest({ lockedCount: 2, isPro: false, isUploading: false });
        const explanation = screen.getByText('2 files locked');
        const notice = screen.getByRole('button', { name: /Upgrade to/ });
        expect(notice).toBeEnabled();
        const row = explanation.closest('.system-b-chat-upload-pay-gate > div');
        expect(row).toHaveClass('flex-col', 'sm:flex-row');
        const textBlock = explanation.closest('.flex-1.items-center');
        expect(textBlock).not.toBeNull();
        expect(textBlock?.contains(notice)).toBe(false);
        expect(
          screen.getAllByRole('button', { name: /Upgrade to/ })
        ).toHaveLength(1);
      } finally {
        checkout.pricing.data.options = options;
      }
    });
  });
});
