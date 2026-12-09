'use client';

import { Button, IconButton, ProgressBar } from '@jovie/ui';
import {
  AlertCircle,
  Check,
  ChevronDown,
  Copy,
  Loader2,
  Lock,
  RotateCcw,
  X,
  XCircle,
} from 'lucide-react';
import { AnimatePresence, motion, useIsPresent } from 'motion/react';
import { useRef } from 'react';
import { UpgradeButton } from '@/components/molecules/UpgradeButton';
import { PRO_PLAN_DISPLAY_NAME } from '@/lib/config/plan-prices';
import type { PendingFile } from '../hooks/useChatFileAttachments';
import { fileKindIcon } from './file-kind-icons';

function clampUploadProgress(progress: number): number {
  if (!Number.isFinite(progress)) return 0;
  return Math.min(100, Math.max(0, progress));
}

function formatUploadProgress(progress: number): string {
  return `${Math.round(clampUploadProgress(progress))}%`;
}

function aggregateProgressLabel(done: number, total: number): string {
  return `Upload progress: ${done} of ${total} files complete`;
}

function statusColor(status: PendingFile['status']): string {
  switch (status) {
    case 'ready':
      return 'text-success-text';
    case 'failed':
      return 'text-error-text';
    case 'cancelled':
      return 'text-tertiary-token';
    case 'duplicate':
      return 'text-warning-text';
    case 'uploading':
    case 'processing':
      return 'text-primary-token';
    default:
      return 'text-tertiary-token';
  }
}

function statusText(f: PendingFile): string {
  switch (f.status) {
    case 'ready':
      return 'Uploaded';
    case 'failed':
      return f.error ?? 'Failed';
    case 'cancelled':
      return 'Cancelled';
    case 'duplicate':
      return 'Duplicate — skipped';
    case 'uploading':
      return `${formatUploadProgress(f.progress)} · uploading`;
    case 'processing':
      return 'Processing';
    case 'queued':
      return 'Queued';
    default:
      return f.kindLabel;
  }
}

function FileManifestRow({
  file,
  onRemove,
  onRetry,
}: {
  readonly file: PendingFile;
  readonly onRemove: (id: string, button: HTMLButtonElement) => void;
  readonly onRetry?: (id: string) => void;
}) {
  const isPresent = useIsPresent();

  return (
    <motion.div
      inert={!isPresent}
      layout
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: 'auto' }}
      exit={{ opacity: 0, height: 0 }}
      transition={{ duration: 0.15 }}
      className='system-b-chat-upload-manifest-row'
    >
      <span className='system-b-chat-upload-manifest-thumb'>
        {file.previewUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={file.previewUrl}
            alt={file.name}
            width={30}
            height={30}
            className='h-full w-full object-cover'
          />
        ) : (
          <span className='text-secondary-token'>
            {fileKindIcon(file.kind)}
          </span>
        )}
      </span>
      <div className='min-w-0 flex-1'>
        <p className='truncate text-xs text-primary-token'>{file.name}</p>
        <p className={`text-xs ${statusColor(file.status)}`}>
          {statusText(file)}
        </p>
      </div>
      <FileRowTrailingIcon file={file} />
      {file.status === 'failed' && file.confirmationRetry && onRetry ? (
        <IconButton
          aria-label={`Retry ${file.name}`}
          size='sm'
          variant='ghost'
          onClick={event => {
            event.currentTarget.parentElement
              ?.querySelector<HTMLButtonElement>('[data-remove-file]')
              ?.focus();
            onRetry(file.id);
          }}
        >
          <RotateCcw className='h-3.5 w-3.5' />
        </IconButton>
      ) : null}
      <IconButton
        aria-label={`Remove ${file.name}`}
        data-remove-file={file.id}
        size='sm'
        variant='ghost'
        onClick={event => onRemove(file.id, event.currentTarget)}
      >
        <X className='h-3.5 w-3.5' />
      </IconButton>
    </motion.div>
  );
}

function FileRowTrailingIcon({ file }: { readonly file: PendingFile }) {
  switch (file.status) {
    case 'ready':
      return (
        <Check
          className='h-3.5 w-3.5 shrink-0 text-accent-green'
          strokeWidth={2.5}
        />
      );
    case 'failed':
      return <AlertCircle className='h-3.5 w-3.5 shrink-0 text-error' />;
    case 'cancelled':
      return <XCircle className='h-3.5 w-3.5 shrink-0 text-tertiary-token' />;
    case 'duplicate':
      return <Copy className='h-3.5 w-3.5 shrink-0 text-warning' />;
    case 'locked':
      return <Lock className='h-3.5 w-3.5 shrink-0 text-tertiary-token' />;
    case 'uploading':
    case 'processing':
      return (
        <ProgressBar
          value={clampUploadProgress(file.progress)}
          aria-label={`Upload progress for ${file.name}`}
          className='w-12 shrink-0 space-y-0'
          trackClassName='h-1 rounded-full bg-surface-2'
          fillClassName='bg-accent'
        />
      );
    default:
      return null;
  }
}

interface ChatUploadManifestProps {
  /** Files locked behind the pay gate (over plan quota) */
  readonly lockedCount?: number;
  /** Whether the user is Pro (controls whether lock CTA shows) */
  readonly isPro?: boolean;
  readonly files: PendingFile[];
  readonly aggregate: {
    readonly total: number;
    readonly done: number;
    readonly overallPct: number;
    readonly speed: string;
    readonly eta: string;
  };
  readonly isUploading: boolean;
  readonly onRemove: (id: string) => void;
  readonly onRetry?: (id: string) => void;
  readonly onEmptyFocus?: () => void;
  readonly onCollapse?: () => void;
  /** When true, show the collapsed variant (just a summary bar + thumbnails). */
  readonly collapsed?: boolean;
  /** When collapsed, allow expanding. */
  readonly onExpand?: () => void;
}

export function ChatUploadManifest({
  lockedCount = 0,
  isPro = true,
  files,
  aggregate,
  isUploading,
  onRemove,
  onRetry,
  onEmptyFocus,
  collapsed = false,
  onExpand,
  onCollapse,
}: ChatUploadManifestProps) {
  const listRef = useRef<HTMLDivElement>(null);
  const remove = (id: string, button: HTMLButtonElement) => {
    const buttons = Array.from(
      listRef.current?.querySelectorAll<HTMLButtonElement>(
        '[data-remove-file]'
      ) ?? []
    ).filter(candidate =>
      files.some(file => file.id === candidate.dataset.removeFile)
    );
    const index = buttons.indexOf(button);
    const next = buttons[index + 1] ?? buttons[index - 1];
    if (next) next.focus();
    else onEmptyFocus?.();
    onRemove(id);
  };
  const visibleFiles = files.filter(f => f.status !== 'duplicate');
  const duplicateCount = files.filter(f => f.status === 'duplicate').length;
  const hasDuplicates = duplicateCount > 0;
  const hasFailed = files.some(file => file.status === 'failed');
  const progressLabel = aggregateProgressLabel(aggregate.done, aggregate.total);
  const aggregateProgress = clampUploadProgress(aggregate.overallPct);
  const aggregateProgressText = formatUploadProgress(aggregate.overallPct);

  if (files.length === 0) return null;

  if (collapsed) {
    return (
      <div className='system-b-chat-upload-manifest system-b-chat-upload-manifest-collapsed'>
        <Button
          type='button'
          variant='ghost'
          onClick={onExpand}
          className='flex w-full items-center gap-3 px-3 py-2.5 justify-start'
        >
          <span className='flex h-5 w-5 items-center justify-center'>
            <Loader2 className='h-4 w-4 animate-spin text-primary-token' />
          </span>
          <div className='min-w-0 flex-1 text-left'>
            <p className='text-xs font-medium text-primary-token'>
              Uploading {aggregate.total} attachments
            </p>
            <p className='text-xs text-tertiary-token'>
              {aggregate.done} done · {aggregate.speed} · {aggregate.eta}
            </p>
          </div>
          <span className='text-xs font-medium tabular-nums text-primary-token'>
            {aggregateProgressText}
          </span>
          <ChevronDown className='h-3.5 w-3.5 text-tertiary-token' />
        </Button>
        <ProgressBar
          value={aggregateProgress}
          aria-label={progressLabel}
          className='space-y-0'
          trackClassName='h-1 rounded-none bg-surface-2'
          fillClassName='rounded-none bg-accent'
        />
        <div className='flex gap-1.5 px-3 py-2.5'>
          {files.map(f => (
            <span key={f.id} className='system-b-chat-upload-manifest-thumb'>
              {f.status === 'ready' ? (
                <span className='system-b-chat-upload-manifest-thumb-done'>
                  <Check className='h-3.5 w-3.5 text-accent-green' />
                </span>
              ) : (
                <span className='opacity-50'>{fileKindIcon(f.kind)}</span>
              )}
            </span>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className='system-b-chat-upload-manifest'>
      {/* Header */}
      <div className='flex items-center gap-3 px-3.5 py-3'>
        <span className='flex h-6 w-6 items-center justify-center'>
          {isUploading ? (
            <Loader2 className='h-3.5 w-3.5 animate-spin text-secondary-token' />
          ) : hasFailed ? (
            <AlertCircle className='h-3.5 w-3.5 text-error' />
          ) : (
            <Check className='h-3.5 w-3.5 text-success' />
          )}
        </span>
        <div className='min-w-0 flex-1'>
          <p className='text-xs font-medium text-primary-token'>
            {isUploading
              ? `Uploading ${aggregate.total} files`
              : hasFailed
                ? 'Upload needs attention'
                : `Upload complete`}
          </p>
          <p className='text-xs text-tertiary-token'>
            {aggregate.done} done · {aggregate.speed} · {aggregate.eta}
          </p>
        </div>
        <span className='text-xs font-semibold tabular-nums text-primary-token'>
          {aggregateProgressText}
        </span>
        {onCollapse ? (
          <Button
            type='button'
            variant='ghost'
            size='icon'
            onClick={onCollapse}
            className='h-5 w-5 rounded-md'
            aria-label='Collapse Upload Manifest'
          >
            <ChevronDown className='h-3.5 w-3.5 rotate-180 text-tertiary-token' />
          </Button>
        ) : null}
      </div>

      {/* Overall progress bar */}
      <ProgressBar
        value={aggregateProgress}
        aria-label={progressLabel}
        className='space-y-0'
        trackClassName='h-1 rounded-none bg-surface-2'
        fillClassName='rounded-none bg-accent'
      />

      {/* File list */}
      <div ref={listRef} className='system-b-chat-upload-manifest-list'>
        <AnimatePresence mode='popLayout'>
          {visibleFiles.map(f => (
            <FileManifestRow
              key={f.id}
              file={f}
              onRemove={remove}
              onRetry={onRetry}
            />
          ))}
        </AnimatePresence>
        {/* Duplicate summary */}
        {hasDuplicates ? (
          <div className='flex items-center gap-2 px-2 py-1.5 text-xs text-warning-text'>
            <Copy className='h-3 w-3' />
            {duplicateCount} duplicate{duplicateCount > 1 ? 's' : ''} skipped
          </div>
        ) : null}

        {/* Pay gate: locked files over plan quota */}
        {lockedCount > 0 && !isPro ? (
          <div className='system-b-chat-upload-pay-gate'>
            <div className='flex items-center gap-2 px-3 py-2.5'>
              <Lock className='h-3.5 w-3.5 shrink-0 text-tertiary-token' />
              <div className='min-w-0 flex-1'>
                <p className='text-xs font-medium text-primary-token'>
                  {lockedCount} file{lockedCount > 1 ? 's' : ''} locked
                </p>
                <p className='text-xs text-tertiary-token'>
                  {`Upgrade to ${PRO_PLAN_DISPLAY_NAME} for unlimited file uploads`}
                </p>
              </div>
              <UpgradeButton asChild>
                <Button
                  variant='secondary'
                  size='sm'
                  type='button'
                  className='shrink-0'
                >
                  {`Upgrade to ${PRO_PLAN_DISPLAY_NAME}`}
                </Button>
              </UpgradeButton>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
