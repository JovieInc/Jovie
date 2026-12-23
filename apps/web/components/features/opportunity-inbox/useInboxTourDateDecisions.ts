'use client';

// @coverage-via ./OpportunityInboxPageClient.test.tsx

import type { Dispatch, SetStateAction } from 'react';
import type { OpportunityInboxTourDateItem } from '@/lib/connectors/opportunity-inbox-types';
import type { useTourDateReviewMutations } from '@/lib/queries/useTourDateReviewMutations';

type TourDate = OpportunityInboxTourDateItem;
type TourDateMutations = ReturnType<typeof useTourDateReviewMutations>;

function sortByStartDate(items: readonly TourDate[]): TourDate[] {
  return [...items].sort((a, b) => a.startDate.localeCompare(b.startDate));
}

/** Move a reviewed tour date out of pending once the server confirms it. */
export function useInboxTourDateDecisions({
  pendingTourDates,
  setPendingTourDates,
  setConfirmedTourDates,
  setRejectedTourDates,
  confirmMutation,
  rejectMutation,
}: Readonly<{
  pendingTourDates: readonly TourDate[];
  setPendingTourDates: Dispatch<SetStateAction<readonly TourDate[]>>;
  setConfirmedTourDates: Dispatch<SetStateAction<readonly TourDate[]>>;
  setRejectedTourDates: Dispatch<SetStateAction<readonly TourDate[]>>;
  confirmMutation: TourDateMutations['confirmMutation'];
  rejectMutation: TourDateMutations['rejectMutation'];
}>) {
  const handleConfirmTourDate = (id: string) => {
    const item = pendingTourDates.find(candidate => candidate.id === id);
    confirmMutation.mutate(id, {
      onSuccess: () => {
        setPendingTourDates(current =>
          current.filter(candidate => candidate.id !== id)
        );
        if (item) {
          setConfirmedTourDates(current =>
            sortByStartDate([...current, { ...item, status: 'confirmed' }])
          );
        }
      },
    });
  };

  const handleRejectTourDate = (id: string) => {
    const item = pendingTourDates.find(candidate => candidate.id === id);
    rejectMutation.mutate(id, {
      onSuccess: () => {
        setPendingTourDates(current =>
          current.filter(candidate => candidate.id !== id)
        );
        if (item) {
          setRejectedTourDates(current => [
            { ...item, status: 'rejected' },
            ...current,
          ]);
        }
      },
    });
  };

  return { handleConfirmTourDate, handleRejectTourDate };
}
