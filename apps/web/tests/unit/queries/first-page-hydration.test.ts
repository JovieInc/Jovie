import { hydrate, QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { queryKeys } from '@/lib/queries/keys';
import { getDehydratedFirstPage } from '@/lib/queries/server';

describe('server-rendered first page hydration', () => {
  it.each([
    [queryKeys.waitlist.list({ pageSize: 20 }), 1],
    [
      queryKeys.audience.members('artist', {
        sort: 'lastSeen',
        direction: 'desc',
        segments: [],
        view: 'all',
      }),
      'first',
    ],
  ] as const)(
    'replaces older pages and preserves newer browser data for %j',
    (key, firstPageParam) => {
      const client = new QueryClient();
      const oldPage = { rows: [{ id: 'old' }], total: 2 };
      const serverPage = { rows: [{ id: 'server' }], total: 1 };
      const clientPage = { rows: [{ id: 'client' }], total: 1 };
      const state = getDehydratedFirstPage(key, serverPage, firstPageParam);
      const timestamp = state.queries[0].state.dataUpdatedAt;

      client.setQueryData(
        key,
        {
          pages: [oldPage, oldPage],
          pageParams: [firstPageParam, 2],
        },
        { updatedAt: timestamp - 1 }
      );
      hydrate(client, state);
      expect(client.getQueryData(key)).toEqual({
        pages: [serverPage],
        pageParams: [firstPageParam],
      });

      const newerData = { pages: [clientPage], pageParams: [firstPageParam] };
      client.setQueryData(key, newerData, { updatedAt: timestamp + 1 });
      hydrate(client, state);
      expect(client.getQueryData(key)).toEqual(newerData);
    }
  );
});
