'use client';

import { type TouchEvent, useRef } from 'react';
import { isFormElement } from '@/components/organisms/table/utils/tableKeyMap';
import type { LibraryApprovalStatus } from '@/lib/library/approval-status';
import type { LibraryReleaseAsset } from './library-data';

export function useLibraryReviewGestures(
  visibleAssets: readonly LibraryReleaseAsset[],
  profileId: string | null,
  approvalSavingIds: ReadonlySet<string>,
  handleApprovalStatusChange: (
    asset: LibraryReleaseAsset,
    status: LibraryApprovalStatus
  ) => Promise<void>
) {
  const swipeStart = useRef<{
    id: string;
    x: number;
    y: number;
  } | null>(null);

  function reviewTarget(target: EventTarget | null) {
    if (!(target instanceof Element) || isFormElement(target)) return null;
    if (
      target.closest(
        'a, button:not([data-library-item-focus]), [role="slider"]'
      )
    )
      return null;
    const tile = target.closest<HTMLElement>('[data-library-item-id]');
    const row = target.closest<HTMLElement>('tr[data-testid]');
    const id =
      tile?.dataset.libraryItemId ??
      row?.dataset.testid?.replace(/^library-(?:release|catalog)-row-/, '');
    return visibleAssets.find(asset => asset.id === id) ?? null;
  }

  function reviewItem(asset: LibraryReleaseAsset | null, keep: boolean) {
    if (
      !profileId ||
      asset?.approvalStatus !== 'needs_review' ||
      approvalSavingIds.has(asset.id)
    )
      return false;
    void handleApprovalStatusChange(asset, keep ? 'approved' : 'draft');
    return true;
  }

  return {
    reviewTarget,
    reviewItem,
    touchHandlers: {
      onTouchStart: (event: TouchEvent) => {
        const touch = event.touches.length === 1 ? event.touches[0] : null;
        const asset = reviewTarget(event.target);
        swipeStart.current =
          touch && asset?.approvalStatus === 'needs_review'
            ? { id: asset.id, x: touch.clientX, y: touch.clientY }
            : null;
      },
      onTouchCancel: () => {
        swipeStart.current = null;
      },
      onTouchEnd: (event: TouchEvent) => {
        const start = swipeStart.current;
        swipeStart.current = null;
        const touch = event.changedTouches[0];
        if (!start || !touch || event.touches.length) return;
        const dx = touch.clientX - start.x;
        if (
          Math.abs(dx) < 64 ||
          Math.abs(dx) < 2 * Math.abs(touch.clientY - start.y)
        )
          return;
        const asset = reviewTarget(event.target);
        if (asset?.id === start.id) reviewItem(asset, dx > 0);
      },
    },
  };
}
