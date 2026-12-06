import { queryOptions } from '@tanstack/react-query';
import type { OvieInbox } from '@/lib/ovie/inbox';
import { FREQUENT_CACHE } from './cache-strategies';
import { queryKeys } from './keys';

export const ovieInboxQueryOptions = queryOptions<OvieInbox>({
  ...FREQUENT_CACHE,
  queryKey: queryKeys.ovie.inbox(),
  queryFn: async ({ signal }) => {
    const response = await fetch('/api/ovie/inbox', {
      signal,
      cache: 'no-store',
    });
    if (!response.ok) {
      throw new Error(
        'Inbox could not load. Retry to check pending decisions.'
      );
    }
    return response.json();
  },
  refetchOnWindowFocus: true,
});
