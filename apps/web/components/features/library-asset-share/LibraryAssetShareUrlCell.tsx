'use client';

import { Button, IconButton } from '@jovie/ui';
import { Check, Copy } from 'lucide-react';
import {
  type MouseEvent,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import type { LibraryReleaseAsset } from '@/app/app/(shell)/library/library-data';
import { VisitorNotice } from '@/components/molecules/VisitorNotice';
import { artistCopyUrl } from '@/lib/library/artist-copy';
import {
  formatLibraryAssetShareDisplayUrl,
  type LibraryAssetShareViewModel,
} from '@/lib/library/asset-share';
import { releaseItemLink } from '@/lib/library/item-link';
import { resolvePrimaryShareTarget } from '@/lib/library/share-targets';
import { cn } from '@/lib/utils';

export function LibraryAssetShareUrlCell({
  asset,
  iconOnly = false,
  share,
}: {
  readonly iconOnly?: boolean;
  readonly asset: LibraryReleaseAsset;
  readonly share?: LibraryAssetShareViewModel | null;
}) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  const item = useMemo(
    () => ({ ...asset, share: share ?? asset.share }),
    [asset, share]
  );
  const shareUrl = resolvePrimaryShareTarget(item)?.url;
  const display =
    item.itemKind === 'merch' && shareUrl
      ? item.share?.shareUrl
      : (releaseItemLink(item)?.plain ?? shareUrl);
  const canCopy = Boolean(shareUrl || (display && asset.profileId));
  const displayUrl = display ? formatLibraryAssetShareDisplayUrl(display) : '—';

  const handleCopy = useCallback(
    async (event: MouseEvent<HTMLButtonElement>) => {
      event.stopPropagation();
      if (!canCopy) return;

      try {
        await navigator.clipboard.writeText(
          shareUrl ?? (await artistCopyUrl(item))
        );
        setCopied(true);
      } catch {
        setCopied(false);
      }
    },
    [shareUrl, canCopy, item]
  );

  if (asset.visitorBlocker)
    return <VisitorNotice blocker={asset.visitorBlocker} />;
  const label = copied
    ? 'Copied share URL'
    : `Copy share URL for ${asset.title}`;
  const icon = copied ? (
    <Check className='h-3 w-3 text-success' strokeWidth={2.25} />
  ) : (
    <Copy className='h-3 w-3' strokeWidth={2.25} />
  );
  if (iconOnly) {
    return (
      <div data-testid={`library-share-url-cell-${asset.id}`}>
        {canCopy ? (
          <IconButton
            type='button'
            size='xs'
            variant='ghost'
            fade='parent'
            ariaLabel={label}
            data-testid={`library-share-url-copy-${asset.id}`}
            onClick={handleCopy}
          >
            {icon}
          </IconButton>
        ) : null}
      </div>
    );
  }
  return (
    <div
      className='flex min-w-0 items-center gap-1.5'
      data-testid={`library-share-url-cell-${asset.id}`}
    >
      <span className='system-b-library-meta-text min-w-0 flex-1 truncate font-mono text-2xs text-tertiary-token'>
        {displayUrl}
      </span>
      <Button
        type='button'
        variant='secondary'
        size='icon'
        onClick={event => {
          handleCopy(event).catch(() => {});
        }}
        disabled={!canCopy}
        aria-label={label}
        data-testid={`library-share-url-copy-${asset.id}`}
        className={cn(
          'system-b-library-action h-6 w-6 shrink-0 border border-subtle',
          !shareUrl && 'opacity-40'
        )}
      >
        {icon}
      </Button>
    </div>
  );
}
