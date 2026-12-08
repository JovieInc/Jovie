'use client';

import { useMutation } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';
import {
  confirmEvent,
  type EventActionResult,
  rejectEvent,
  undoRejectEvent,
} from '@/app/app/(shell)/dashboard/tour-dates/events-actions';
import { TOAST_DURATIONS, toast } from '@/components/feedback';

function assertOk(result: EventActionResult, failureMessage: string): void {
  if (!result.ok) {
    throw new Error(failureMessage);
  }
}

/**
 * Confirm / reject / undo-reject mutations for detected tour dates in the
 * Opportunity Inbox. Wraps the trust-gate server actions from the tour-dates
 * dashboard so both surfaces share one moderation path.
 */
export function useTourDateReviewMutations(options?: {
  onUndoReject?: (id: string, keyboard: boolean) => void;
}) {
  const router = useRouter();
  const onUndoRejectRef = useRef(options?.onUndoReject);
  useEffect(() => {
    onUndoRejectRef.current = options?.onUndoReject;
  }, [options?.onUndoReject]);

  const confirmMutation = useMutation({
    mutationFn: async (id: string) => {
      assertOk(await confirmEvent(id), 'Unable to confirm tour date');
    },
    onSuccess: () => {
      toast.success('Tour date confirmed — it now shows on your profile.');
      router.refresh();
    },
    onError: error => {
      toast.error(
        error instanceof Error ? error.message : 'Unable to confirm tour date'
      );
    },
  });

  const undoRejectMutation = useMutation({
    mutationFn: async (id: string) => {
      assertOk(await undoRejectEvent(id), 'Unable to restore tour date');
    },
    onSuccess: () => {
      toast.success('Tour date restored to review.');
      router.refresh();
    },
    onError: error => {
      toast.error(
        error instanceof Error ? error.message : 'Unable to restore tour date'
      );
    },
  });

  const rejectMutation = useMutation({
    mutationFn: async (id: string) => {
      assertOk(await rejectEvent(id), 'Unable to reject tour date');
    },
    onSuccess: (_result, id) => {
      // This is a server-backed inverse, not a timed cancellation. The rejected
      // list remains available after the toast closes; the server checks status.
      let restoring = false;
      let restored = false;
      toast.success('Tour date rejected — moved to your rejected list.', {
        duration: TOAST_DURATIONS.ACTION,
        action: {
          label: 'Undo',
          onClick: event => {
            if (onUndoRejectRef.current) {
              onUndoRejectRef.current(id, event.detail === 0);
              return;
            }
            if (restoring || restored) return;
            restoring = true;
            // Promise callbacks survive consecutive mutation observers and
            // toast lifetime changes; per-call mutate callbacks do not.
            void undoRejectMutation.mutateAsync(id).then(
              () => {
                restored = true;
                restoring = false;
              },
              () => {
                restoring = false;
              }
            );
          },
        },
      });
      router.refresh();
    },
    onError: error => {
      toast.error(
        error instanceof Error ? error.message : 'Unable to reject tour date'
      );
    },
  });

  return { confirmMutation, rejectMutation, undoRejectMutation };
}
