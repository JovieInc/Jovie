'use client';

import {
  Button,
  Checkbox,
  HostDrawnInput,
  HostDrawnSelect,
  HostDrawnTextarea,
  PlainButton,
} from '@jovie/ui';
import { Check, Copy, ExternalLink, Share2 } from 'lucide-react';
import { useMemo, useState } from 'react';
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
   * entry point, so no standalone "Share drop" trigger renders.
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
        throw new Error(body.error ?? 'Failed to create share drop');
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
        error instanceof Error ? error.message : 'Failed to create share drop';
      toast.error(messageText);
    } finally {
      setLoading(false);
    }
  }

  if (createdShare) {
    return (
      <div
        className='rounded-2xl bg-surface-1 p-4'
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
      <PlainButton
        onClick={() => {
          setSelectedIds(defaultSelectedIds);
          setOpen(true);
        }}
        className='inline-flex items-center gap-1.5 rounded-full border border-subtle px-3 py-1.5 text-xs font-medium text-primary-token transition-colors hover:bg-surface-1'
        data-testid='library-share-create-trigger'
      >
        <Share2 className='h-3.5 w-3.5' strokeWidth={2.25} />
        Share drop
      </PlainButton>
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
                const checkboxId = `library-share-asset-checkbox-${candidate.id}`;
                return (
                  <div
                    key={candidate.id}
                    className='flex items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-primary-token transition-colors hover:bg-surface-0'
                  >
                    <Checkbox
                      id={checkboxId}
                      checked={checked}
                      onCheckedChange={() => toggleAsset(candidate.id)}
                      aria-label={candidate.title}
                      data-testid={`library-share-asset-${candidate.id}`}
                    />
                    <label
                      htmlFor={checkboxId}
                      className='min-w-0 truncate cursor-pointer'
                    >
                      {candidate.title}
                    </label>
                  </div>
                );
              })}
            </div>
          </fieldset>
        ) : null}
        <label
          htmlFor='library-share-title'
          className='block text-xs font-medium text-secondary-token'
        >
          Title
          <HostDrawnInput
            id='library-share-title'
            value={title}
            onChange={event => setTitle(event.target.value)}
            className='mt-1 w-full rounded-xl border border-subtle bg-surface-1 px-3 py-2 text-sm text-primary-token'
          />
        </label>
        <div className='flex items-center gap-2 text-xs text-secondary-token'>
          <Checkbox
            id='library-share-comment-toggle'
            checked={includeComment}
            onCheckedChange={checked => setIncludeComment(checked === true)}
            aria-label='Include Comment'
            data-testid='library-share-comment-toggle'
            aria-controls='library-share-comment-input'
          />
          <span>Include Comment</span>
        </div>
        {/*
          Always reserve the comment field height so toggling does not shift
          the Create/Cancel row (layout-shift rule).
        */}
        <label
          htmlFor='library-share-comment-input'
          className={
            includeComment
              ? 'block text-xs font-medium text-secondary-token'
              : 'block text-xs font-medium text-secondary-token opacity-50'
          }
        >
          Comment
          <HostDrawnTextarea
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
          htmlFor='library-share-layout-select'
          className='block text-xs font-medium text-secondary-token'
        >
          Layout
          <HostDrawnSelect
            id='library-share-layout-select'
            value={layout}
            onChange={event =>
              setLayout(event.target.value as 'grid' | 'list' | 'reel')
            }
            className='mt-1 w-full rounded-xl border border-subtle bg-surface-1 px-3 py-2 text-sm text-primary-token'
            data-testid='library-share-layout-select'
          >
            <option value='grid'>Grid</option>
            <option value='list'>List</option>
            <option value='reel'>Reel</option>
          </HostDrawnSelect>
        </label>
        <div className='flex items-center gap-2 text-xs text-secondary-token'>
          <Checkbox
            id='library-share-downloads-toggle'
            checked={downloadsEnabled}
            onCheckedChange={checked => setDownloadsEnabled(checked === true)}
            aria-label='Allow Downloads'
            data-testid='library-share-downloads-toggle'
          />
          <span>Allow Downloads</span>
        </div>
        <label
          htmlFor='library-share-expiry-select'
          className='block text-xs font-medium text-secondary-token'
        >
          Expires
          <HostDrawnSelect
            id='library-share-expiry-select'
            value={expiryPreset}
            onChange={event =>
              setExpiryPreset(event.target.value as LibraryShareExpiryPreset)
            }
            className='mt-1 w-full rounded-xl border border-subtle bg-surface-1 px-3 py-2 text-sm text-primary-token'
            data-testid='library-share-expiry-select'
          >
            <option value='never'>Never</option>
            <option value='7d'>7 days</option>
            <option value='30d'>30 days</option>
            <option value='90d'>90 days</option>
          </HostDrawnSelect>
        </label>
        <label
          htmlFor='library-share-passphrase-input'
          className='block text-xs font-medium text-secondary-token'
        >
          Passphrase (optional)
          <HostDrawnInput
            id='library-share-passphrase-input'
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
        <Button
          variant='primary'
          disabled={loading || title.trim().length === 0 || selectedCount === 0}
          onClick={() => {
            handleCreate().catch(() => {});
          }}
          data-testid='library-share-create-submit'
        >
          {loading ? 'Creating…' : 'Create link'}
        </Button>
        <Button
          variant='secondary'
          onClick={() => setOpen(false)}
          data-testid='library-share-create-cancel'
        >
          Cancel
        </Button>
      </div>
    </div>
  );
}
