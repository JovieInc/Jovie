// @coverage-via apps/web/tests/unit/library-share/LibraryShareDropCreator.test.tsx
'use client';

import {
  Button,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@jovie/ui';
import { Check, Copy, ExternalLink, Share2 } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { toast } from '@/components/feedback';
import {
  type LibraryShareExpiryPreset,
  resolveLibraryShareExpiryIso,
} from '@/lib/library-share/expiry';

export interface LibraryShareDropCandidate {
  readonly id: string;
  readonly title: string;
}

interface LibraryShareDropCreatorProps {
  /**
   * Default release ids to include. When `candidateAssets` is omitted these are
   * the fixed selection sent on create (legacy single-release path).
   */
  readonly releaseIds: readonly string[];
  /**
   * Optional release assets the artist can curate into the drop. When provided,
   * the create form exposes multi-select so a private send can include a set.
   */
  readonly candidateAssets?: readonly LibraryShareDropCandidate[];
  readonly defaultTitle: string;
  readonly onCreated?: (shareUrl: string) => void;
  /**
   * Controlled mode: the parent share affordance (the link row) owns the
   * entry point, so no standalone "Share files" trigger renders.
   */
  readonly open?: boolean;
  readonly onOpenChange?: (open: boolean) => void;
}

function uniqueIds(ids: readonly string[]): string[] {
  return [...new Set(ids.filter(Boolean))];
}

export function LibraryShareDropCreator({
  releaseIds,
  candidateAssets,
  defaultTitle,
  onCreated,
  open: controlledOpen,
  onOpenChange,
}: LibraryShareDropCreatorProps) {
  const fieldId = useId();
  const candidates = useMemo(() => {
    // Explicit empty `candidateAssets` must stay empty (no phantom fallback ids).
    if (candidateAssets) {
      // The work being shared leads the picker so its checked row is visible.
      const preferred = new Set(releaseIds);
      return [...candidateAssets].sort(
        (a, b) => Number(preferred.has(b.id)) - Number(preferred.has(a.id))
      );
    }
    return releaseIds.map(id => ({ id, title: defaultTitle }));
  }, [candidateAssets, defaultTitle, releaseIds]);

  const defaultSelectedIds = useMemo(() => {
    const preferred = uniqueIds(releaseIds).filter(id =>
      candidates.some(candidate => candidate.id === id)
    );
    if (preferred.length > 0) return preferred;
    return candidates[0] ? [candidates[0].id] : [];
  }, [candidates, releaseIds]);

  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : uncontrolledOpen;
  const setOpen = (next: boolean) => {
    if (!isControlled) setUncontrolledOpen(next);
    onOpenChange?.(next);
  };
  const [title, setTitle] = useState(defaultTitle);
  const [includeComment, setIncludeComment] = useState(false);
  const [message, setMessage] = useState('');
  const [layout, setLayout] = useState<'grid' | 'list' | 'reel'>('grid');
  const [downloadsEnabled, setDownloadsEnabled] = useState(true);
  const [expiryPreset, setExpiryPreset] =
    useState<LibraryShareExpiryPreset>('never');
  const [passphrase, setPassphrase] = useState('');
  const [selectedIds, setSelectedIds] =
    useState<readonly string[]>(defaultSelectedIds);
  const [loading, setLoading] = useState(false);
  const [createdShare, setCreatedShare] = useState<{
    readonly url: string;
    readonly requiresPassphrase: boolean;
    readonly assetCount: number;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  const selectedCount = selectedIds.length;
  const showAssetPicker = candidates.length > 1;

  function toggleAsset(id: string) {
    setSelectedIds(current => {
      if (current.includes(id)) {
        // Keep at least one asset selected to avoid an empty create path.
        if (current.length === 1) return current;
        return current.filter(item => item !== id);
      }
      return [...current, id];
    });
  }

  async function copyShareUrl(url: string) {
    setCopied(false);
    try {
      const clipboard = globalThis.navigator?.clipboard;
      if (!clipboard || typeof clipboard.writeText !== 'function') {
        throw new Error('Clipboard unavailable');
      }
      await clipboard.writeText(url);
      setCopied(true);
      toast.success('Share link copied');
      globalThis.setTimeout?.(() => setCopied(false), 2000);
    } catch {
      toast.error('Could not copy link');
    }
  }

  async function handleCreate() {
    const releaseIdsToShare = uniqueIds(selectedIds);
    if (releaseIdsToShare.length === 0) {
      toast.error('Select at least one asset');
      return;
    }

    const submittedPassphrase = passphrase.trim();
    setLoading(true);
    try {
      const response = await fetch('/api/library/share-drops', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          message:
            includeComment && message.trim().length > 0 ? message.trim() : null,
          layout,
          downloadsEnabled,
          expiresAt: resolveLibraryShareExpiryIso(expiryPreset),
          passphrase: submittedPassphrase || null,
          releaseIds: releaseIdsToShare,
        }),
      });
      const body = (await response.json()) as {
        readonly shareUrl?: string;
        readonly error?: string;
      };

      const shareUrl = body.shareUrl?.trim();
      if (!response.ok || !shareUrl) {
        throw new Error(body.error ?? 'Failed to create share page');
      }

      setCreatedShare({
        url: shareUrl,
        requiresPassphrase: Boolean(submittedPassphrase),
        assetCount: releaseIdsToShare.length,
      });
      await copyShareUrl(shareUrl);
      onCreated?.(shareUrl);
    } catch (error) {
      const messageText =
        error instanceof Error ? error.message : 'Failed to create share page';
      toast.error(messageText);
    } finally {
      setLoading(false);
    }
  }

  if (createdShare) {
    return (
      <div
        className='rounded-2xl border border-subtle bg-surface-0 p-4'
        data-testid='library-share-created-panel'
      >
        <p className='text-sm font-semibold text-primary-token'>
          Share Link Ready
        </p>
        <p className='mt-1 text-xs text-secondary-token'>
          {createdShare.requiresPassphrase
            ? 'Anyone with this link and the passphrase can view these files'
            : 'Anyone with this link can view these files'}
          {createdShare.assetCount > 1
            ? ` (${createdShare.assetCount} assets)`
            : ''}
          .
        </p>
        <div className='mt-3 flex items-center gap-1.5 rounded-xl border border-subtle bg-surface-1 p-1 pl-3'>
          <span
            className='min-w-0 flex-1 truncate text-xs text-primary-token'
            title={createdShare.url}
            data-testid='library-share-created-url'
          >
            {createdShare.url}
          </span>
          <Button
            type='button'
            variant='secondary'
            size='sm'
            onClick={() => {
              copyShareUrl(createdShare.url).catch(() => {});
            }}
            aria-label='Copy Share Link'
            className='h-7 shrink-0 gap-1 rounded-lg px-2 text-xs font-medium normal-case'
            data-testid='library-share-copy-button'
          >
            {copied ? (
              <Check className='h-3.5 w-3.5' strokeWidth={2.25} />
            ) : (
              <Copy className='h-3.5 w-3.5' strokeWidth={2.25} />
            )}
            {copied ? 'Copied' : 'Copy'}
          </Button>
          <a
            href={createdShare.url}
            target='_blank'
            rel='noopener noreferrer'
            aria-label='Open Share Link In New Tab'
            className='inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-subtle px-2 text-xs font-medium text-primary-token transition-colors hover:bg-surface-2'
            data-testid='library-share-open-button'
          >
            <ExternalLink className='h-3.5 w-3.5' strokeWidth={2.25} />
            Open
          </a>
        </div>
        <Button
          type='button'
          variant='link'
          size='sm'
          onClick={() => {
            setCreatedShare(null);
            setCopied(false);
            setOpen(false);
            setSelectedIds(defaultSelectedIds);
          }}
          className='mt-3 p-0 text-xs font-medium text-secondary-token normal-case hover:text-primary-token'
          data-testid='library-share-done-button'
        >
          Done
        </Button>
      </div>
    );
  }

  if (!open) {
    if (isControlled) return null;
    return (
      <button
        type='button'
        onClick={() => {
          setSelectedIds(defaultSelectedIds);
          setOpen(true);
        }}
        className='inline-flex items-center gap-1.5 rounded-full border border-subtle px-3 py-1.5 text-xs font-medium text-primary-token transition-colors hover:bg-surface-1'
        data-testid='library-share-create-trigger'
      >
        <Share2 className='h-3.5 w-3.5' strokeWidth={2.25} />
        Share files
      </button>
    );
  }

  return (
    <div
      className='rounded-2xl border border-subtle bg-surface-0 p-4'
      data-testid='library-share-create-panel'
    >
      <p className='text-sm font-semibold text-primary-token'>Share Files</p>
      <p className='mt-1 text-xs text-secondary-token'>
        Send a branded share page with {selectedCount} selected asset
        {selectedCount === 1 ? '' : 's'}.
      </p>
      <div className='mt-4 space-y-3'>
        {showAssetPicker ? (
          <fieldset
            // Fieldsets default to min-content width; long titles overflowed.
            className='min-w-0 space-y-2'
            data-testid='library-share-asset-picker'
          >
            <legend className='text-xs font-medium text-secondary-token'>
              Assets
            </legend>
            <div className='max-h-40 space-y-1 overflow-y-auto rounded-xl border border-subtle bg-surface-1 p-2'>
              {candidates.map(candidate => {
                const checked = selectedIds.includes(candidate.id);
                return (
                  <label
                    key={candidate.id}
                    className='flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-primary-token transition-colors hover:bg-surface-0'
                  >
                    <input
                      type='checkbox'
                      checked={checked}
                      onChange={() => toggleAsset(candidate.id)}
                      data-testid={`library-share-asset-${candidate.id}`}
                    />
                    <span className='min-w-0 truncate'>{candidate.title}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        ) : null}
        <label className='block text-xs font-medium text-secondary-token'>
          Title
          <input
            value={title}
            onChange={event => setTitle(event.target.value)}
            className='mt-1 w-full rounded-xl border border-subtle bg-surface-1 px-3 py-2 text-sm text-primary-token'
          />
        </label>
        <label className='flex items-center gap-2 text-xs text-secondary-token'>
          <input
            type='checkbox'
            checked={includeComment}
            onChange={event => setIncludeComment(event.target.checked)}
            data-testid='library-share-comment-toggle'
            aria-controls='library-share-comment-input'
          />
          Include Comment
        </label>
        {/*
          Always reserve the comment field height so toggling does not shift
          the Create/Cancel row (layout-shift rule).
        */}
        <label
          className={
            includeComment
              ? 'block text-xs font-medium text-secondary-token'
              : 'block text-xs font-medium text-secondary-token opacity-50'
          }
        >
          Comment
          <textarea
            id='library-share-comment-input'
            value={message}
            onChange={event => setMessage(event.target.value)}
            rows={3}
            disabled={!includeComment}
            className='mt-1 w-full rounded-xl border border-subtle bg-surface-1 px-3 py-2 text-sm text-primary-token disabled:cursor-not-allowed'
            placeholder='Optional note for press or label review'
            data-testid='library-share-comment-input'
          />
        </label>
        <label
          htmlFor={`${fieldId}-layout`}
          className='block text-xs font-medium text-secondary-token'
        >
          Layout
          <Select
            value={layout}
            onValueChange={value =>
              setLayout(value as 'grid' | 'list' | 'reel')
            }
          >
            <SelectTrigger
              id={`${fieldId}-layout`}
              aria-label='Layout'
              data-testid='library-share-layout-select'
              className='mt-1'
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value='grid'>Grid</SelectItem>
              <SelectItem value='list'>List</SelectItem>
              <SelectItem value='reel'>Reel</SelectItem>
            </SelectContent>
          </Select>
        </label>
        <label className='flex items-center gap-2 text-xs text-secondary-token'>
          <input
            type='checkbox'
            checked={downloadsEnabled}
            onChange={event => setDownloadsEnabled(event.target.checked)}
            data-testid='library-share-downloads-toggle'
          />
          Allow Downloads
        </label>
        <label
          htmlFor={`${fieldId}-expiry`}
          className='block text-xs font-medium text-secondary-token'
        >
          Expires
          <Select
            value={expiryPreset}
            onValueChange={value =>
              setExpiryPreset(value as LibraryShareExpiryPreset)
            }
          >
            <SelectTrigger
              id={`${fieldId}-expiry`}
              aria-label='Expires'
              data-testid='library-share-expiry-select'
              className='mt-1'
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value='never'>Never</SelectItem>
              <SelectItem value='7d'>7 days</SelectItem>
              <SelectItem value='30d'>30 days</SelectItem>
              <SelectItem value='90d'>90 days</SelectItem>
            </SelectContent>
          </Select>
        </label>
        <label className='block text-xs font-medium text-secondary-token'>
          Passphrase (optional)
          <input
            type='password'
            value={passphrase}
            onChange={event => setPassphrase(event.target.value)}
            className='mt-1 w-full rounded-xl border border-subtle bg-surface-1 px-3 py-2 text-sm text-primary-token'
            placeholder='Optional passphrase'
            data-testid='library-share-passphrase-input'
            aria-describedby='library-share-passphrase-help'
          />
          <span
            id='library-share-passphrase-help'
            className='mt-1 block text-xs text-secondary-token'
          >
            Without a passphrase, anyone with the link can view these files.
          </span>
        </label>
      </div>
      <div className='mt-4 flex items-center gap-2'>
        <button
          type='button'
          disabled={loading || title.trim().length === 0 || selectedCount === 0}
          onClick={() => {
            handleCreate().catch(() => {});
          }}
          className='rounded-xl border border-(--linear-btn-primary-border) bg-btn-primary px-4 py-2 text-sm font-medium text-btn-primary-foreground shadow-button-inset transition-colors hover:border-(--linear-btn-primary-hover) hover:bg-btn-primary-hover disabled:opacity-50'
          data-testid='library-share-create-submit'
        >
          {loading ? 'Creating…' : 'Create link'}
        </button>
        <button
          type='button'
          onClick={() => setOpen(false)}
          className='rounded-xl border border-subtle px-4 py-2 text-sm text-secondary-token'
          data-testid='library-share-create-cancel'
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
