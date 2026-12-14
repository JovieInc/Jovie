'use client';

import {
  type Dispatch,
  type RefObject,
  type SetStateAction,
  useEffect,
  useRef,
} from 'react';
import type { OpportunityInboxTourDateItem } from '@/lib/connectors/opportunity-inbox-types';
import type { useTourDateReviewMutations } from '@/lib/queries/useTourDateReviewMutations';

type TourDate = OpportunityInboxTourDateItem;

/** Restore the page's existing tour-date state through its server-backed inverse. */
export function useInboxTourDateUndo({
  pendingTourDates,
  rejectedTourDates,
  setPendingTourDates,
  setRejectedTourDates,
  undoRejectMutation,
  inboxPageRef,
}: {
  pendingTourDates: readonly TourDate[];
  rejectedTourDates: readonly TourDate[];
  setPendingTourDates: Dispatch<SetStateAction<readonly TourDate[]>>;
  setRejectedTourDates: Dispatch<SetStateAction<readonly TourDate[]>>;
  undoRejectMutation: ReturnType<
    typeof useTourDateReviewMutations
  >['undoRejectMutation'];
  inboxPageRef: RefObject<HTMLDivElement | null>;
}) {
  const undoInFlightRef = useRef(new Set<string>());
  const restoreFocusRef = useRef<{ id: string; origin: Element | null } | null>(
    null
  );
  useEffect(() => {
    const pending = restoreFocusRef.current;
    if (!pending || !pendingTourDates.some(item => item.id === pending.id))
      return;
    restoreFocusRef.current = null;
    if (
      document.activeElement !== document.body &&
      document.activeElement !== pending.origin
    )
      return;
    // Sonner returns focus to its previous control on blur. Finish that
    // synchronous handoff before focusing the restored review row.
    if (
      document.activeElement instanceof HTMLElement &&
      document.activeElement.closest('[data-sonner-toaster]')
    ) {
      document.activeElement.blur();
    }
    inboxPageRef.current
      ?.querySelector<HTMLElement>(
        `[data-testid="tour-date-row-${CSS.escape(pending.id)}"] button`
      )
      ?.focus({ preventScroll: true });
  }, [pendingTourDates, inboxPageRef]);

  return (id: string, keyboard = false) => {
    const item = rejectedTourDates.find(candidate => candidate.id === id);
    if (!item || undoInFlightRef.current.size > 0) return;
    undoInFlightRef.current.add(id);
    if (keyboard)
      restoreFocusRef.current = { id, origin: document.activeElement };
    undoRejectMutation.mutate(id, {
      onSettled: () => {
        undoInFlightRef.current.delete(id);
      },
      onError: () => {
        if (restoreFocusRef.current?.id === id) restoreFocusRef.current = null;
      },
      onSuccess: () => {
        setRejectedTourDates(current =>
          current.filter(candidate => candidate.id !== id)
        );
        if (item) {
          setPendingTourDates(current =>
            [
              ...current.filter(candidate => candidate.id !== id),
              { ...item, status: 'pending' as const },
            ].sort((a, b) => a.startDate.localeCompare(b.startDate))
          );
        }
      },
    });
  };
}
