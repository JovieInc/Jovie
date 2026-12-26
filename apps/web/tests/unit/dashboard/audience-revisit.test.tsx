import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';
import { useAudienceInfiniteQuery } from '@/lib/queries/audience-infinite';
import type { AudienceMember } from '@/types';

it('uses the newer server visit when returning with the previous list in memory', () => {
  const client = new QueryClient();
  const open = (visits: number) =>
    renderHook(
      () =>
        useAudienceInfiniteQuery({
          profileId: 'artist',
          view: 'all',
          sort: 'lastSeen',
          direction: 'desc',
          filters: { segments: [] },
          initialData: {
            total: null,
            rows: [
              {
                id: 'guest',
                visits,
                lastSeenAt: new Date(visits * 1000).toISOString(),
              } as AudienceMember,
            ],
          },
        }),
      {
        wrapper: ({ children }) => (
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        ),
      }
    );
  const first = open(1);
  expect(first.result.current.data?.pages[0].rows[0].visits).toBe(1);
  first.unmount();
  const second = open(2);
  expect(second.result.current.data?.pages[0].rows[0].visits).toBe(2);
  second.unmount();
  client.clear();
});
