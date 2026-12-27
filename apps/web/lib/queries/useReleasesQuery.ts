'use client';

import { useQuery } from '@tanstack/react-query';
import { loadReleaseMatrixForProfile } from '@/lib/releases/release-matrix-loader';
import { withTimeout } from '@/lib/resilience/primitives';
import { STANDARD_NO_REMOUNT_CACHE } from './cache-strategies';
import { queryKeys } from './keys';

interface UseReleasesQueryOptions {
  readonly enabled?: boolean;
  readonly timeoutMs?: number;
}

export function useReleasesQuery(
  profileId: string,
  { enabled = true, timeoutMs }: UseReleasesQueryOptions = {}
) {
  return useQuery({
    queryKey: queryKeys.releases.matrix(profileId),
    // eslint-disable-next-line @jovie/require-abort-signal -- server action, signal not passable
    queryFn: () => {
      const request = loadReleaseMatrixForProfile({ profileId });
      return timeoutMs
        ? withTimeout(request, { timeoutMs, context: 'Release search' })
        : request;
    },
    ...STANDARD_NO_REMOUNT_CACHE,
    ...(timeoutMs ? { retry: false } : {}),
    // Keep previous data across refetches of the SAME profile to avoid
    // skeleton flash. Drop it on profile switches so users never see
    // profile A's releases under profile B's header.
    placeholderData: (previousData, previousQuery) =>
      previousQuery?.queryKey[2] === profileId ? previousData : undefined,
    enabled: enabled && Boolean(profileId),
  });
}
