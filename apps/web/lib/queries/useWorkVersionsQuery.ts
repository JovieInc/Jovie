'use client';

import { type QueryClient, useQuery } from '@tanstack/react-query';
import type {
  WorkRef,
  WorkVersionStackView,
} from '@/lib/library/version-stacks';
import { fetchWithTimeout } from './fetch';
import { queryKeys } from './keys';
import { createClassifiedRetry } from './retry-policy';

/** Loose guard for the payload; a bad shape becomes a query error. */
export function parseWorkVersionStackView(
  value: unknown
): WorkVersionStackView {
  const view = value as Partial<WorkVersionStackView> | null;
  if (
    !view ||
    typeof view !== 'object' ||
    typeof view.source !== 'string' ||
    !Array.isArray(view.groups)
  ) {
    throw new Error('Unexpected versions response');
  }
  return view as WorkVersionStackView;
}

const VERSION_STACK_SCHEMA = { parse: parseWorkVersionStackView };

async function fetchWorkVersions(
  workRef: WorkRef,
  signal?: AbortSignal
): Promise<WorkVersionStackView> {
  const params = new URLSearchParams({
    workType: workRef.workType,
    workId: workRef.workId,
  });
  return fetchWithTimeout(`/api/library/versions?${params.toString()}`, {
    signal,
    cache: 'no-store',
    schema: VERSION_STACK_SCHEMA,
  });
}

export function workVersionsQueryKey(workRef: WorkRef) {
  return queryKeys.library.workVersions(workRef.workType, workRef.workId);
}

/**
 * A work's version stack (`GET /api/library/versions`). Disabled without a
 * work ref; versions change only on upload, so a short stale window and no
 * focus refetch keep the inspector quiet.
 */
export function useWorkVersionsQuery(
  workRef: WorkRef | null,
  queryClient?: QueryClient
) {
  return useQuery(
    {
      queryKey: workRef
        ? workVersionsQueryKey(workRef)
        : queryKeys.library.workVersions('none', 'none'),
      queryFn: ({ signal }) => {
        if (!workRef) throw new Error('No work selected');
        return fetchWorkVersions(workRef, signal);
      },
      enabled: workRef !== null,
      staleTime: 60_000,
      gcTime: 10 * 60 * 1000,
      refetchOnWindowFocus: false,
      retry: createClassifiedRetry(1),
      // The Files panel degrades to its file list; a failed read never throws.
      throwOnError: false,
    },
    queryClient
  );
}
