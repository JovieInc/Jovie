'use client';

import { useQuery } from '@tanstack/react-query';
import { loadReleaseMatrixForProfile } from '@/lib/releases/release-matrix-loader';
import { STANDARD_NO_REMOUNT_CACHE } from './cache-strategies';
import { queryKeys } from './keys';

interface UseReleasesQueryOptions {
  readonly enabled?: boolean;
}

export function useReleasesQuery(
  profileId: string,
  { enabled = true }: UseReleasesQueryOptions = {}
) {
  return useQuery({
    queryKey: queryKeys.releases.matrix(profileId),
    // eslint-disable-next-line @jovie/require-abort-signal -- server action, signal not passable
    queryFn: () => loadReleaseMatrixForProfile({ profileId }),
    ...STANDARD_NO_REMOUNT_CACHE,
    // Keep previous data across refetches of the SAME profile to avoid
    // skeleton flash. Drop it on profile switches so users never see
    // profile A's releases under profile B's header.
    placeholderData: (previousData, previousQuery) =>
      previousQuery?.queryKey[2] === profileId ? previousData : undefined,
    enabled: enabled && Boolean(profileId),
  });
}
