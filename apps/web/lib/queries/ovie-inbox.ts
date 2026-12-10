import { queryOptions } from '@tanstack/react-query';
import type { OvieInbox } from '@/lib/ovie/inbox';
import { FREQUENT_CACHE } from './cache-strategies';

class OvieInboxAccessDenied extends Error {}

export function isOvieInboxAccessDenied(error: Error | null): boolean {
  return error instanceof OvieInboxAccessDenied;
}

export async function fetchOvieInbox(signal: AbortSignal): Promise<OvieInbox> {
  const response = await fetch('/api/ovie/inbox', {
    signal,
    cache: 'no-store',
  });
  if (response.status === 401 || response.status === 403) {
    throw new OvieInboxAccessDenied(
      'Sign in with an Operator account to see this inbox.'
    );
  }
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
