'use client';

import { useDebouncedValue } from '@tanstack/react-pacer';
import { PACER_TIMING } from '@/lib/pacer/hooks/timing';
import { useHandleAvailabilityQuery } from '@/lib/queries/useHandleAvailabilityQuery';

export function useDebouncedHandleCheck(
  draft: string,
  proposed: string | null,
  enabled: boolean
) {
  const [debouncedDraft] = useDebouncedValue(draft, {
    wait: PACER_TIMING.VALIDATION_DEBOUNCE_MS,
  });
  const handleToCheck = draft === proposed ? proposed : debouncedDraft;
  const waitingForPause = handleToCheck !== draft;
  const { data, isLoading, isFetching } = useHandleAvailabilityQuery({
    handle: handleToCheck || null,
    enabled: enabled && !waitingForPause,
  });

  return {
    data: waitingForPause ? undefined : data,
    loading: waitingForPause || isLoading || isFetching,
  };
}
