import { queryOptions } from '@tanstack/react-query';
import type { OvieInbox } from '@/lib/ovie/inbox';
import { FREQUENT_CACHE } from './cache-strategies';

export async function fetchOvieInbox(signal: AbortSignal): Promise<OvieInbox> {
  const response = await fetch('/api/ovie/inbox', {
    signal,
    cache: 'no-store',
  });
  if (!response.ok) {
    throw new Error('Inbox could not load. Retry to check pending decisions.');
  }
  return response.json();
}

export const ovieInboxQueryOptions = queryOptions<OvieInbox>({
  ...FREQUENT_CACHE,
  queryKey: ['ovie', 'inbox'] as const,
  queryFn: ({ signal }) => fetchOvieInbox(signal),
});
