import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import {
  type ListMember,
  type OvList,
  suggestionPrecision,
} from '@/lib/ovie/lists/model';
import { fetchWithTimeout } from '@/lib/queries/fetch';
import { queryKeys } from '@/lib/queries/keys';
import { useOvieListActionsMutation } from '@/lib/queries/useOvieListsQuery';

vi.mock('@/lib/queries/fetch', () => ({ fetchWithTimeout: vi.fn() }));

const timestamp = '2026-12-08T01:00:00.000Z';
const member: ListMember = {
  creatorId: 'creator-a',
  state: 'suggested',
  rating: null,
  favorite: false,
  source: 'suggestion',
  addedAt: timestamp,
};
const list: OvList = {
  id: 'press',
  name: 'Press',
  pinned: true,
  createdAt: timestamp,
  updatedAt: timestamp,
  members: [member],
  labels: [],
};

const lists = queryKeys.admin.lists;
const detailKey = lists.detail(list.id);
const otherDetailKey = lists.detail('other');
const searchKey = lists.creatorSearch('ava');
const viewKey = lists.view('favorites');

function renderMutation() {
  const client = new QueryClient();
  client.setQueryData(detailKey, {
    list,
    creators: [],
    precision: suggestionPrecision(list),
  });
  client.setQueryData(otherDetailKey, {});
  client.setQueryData(searchKey, { creators: [] });
  client.setQueryData(viewKey, { rows: [] });
  client.setQueryData(lists.sidebar(), { lists: [] });

  const { result } = renderHook(useOvieListActionsMutation, {
    wrapper: ({ children }: { readonly children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });

  return { client, result };
}

describe('Ovie list action cache updates', () => {
  it('patches an existing row and refreshes only sidebar and smart views', async () => {
    const updatedList: OvList = {
      ...list,
      members: [{ ...member, state: 'member' }],
      labels: [
        {
          creatorId: member.creatorId,
          signal: 'accept_suggestion',
          at: timestamp,
        },
      ],
    };
    vi.mocked(fetchWithTimeout).mockResolvedValueOnce({ list: updatedList });
    const { client, result } = renderMutation();

    await act(async () => {
      await result.current.mutateAsync({
        listId: list.id,
        actions: [{ type: 'accept_suggestion', creatorId: member.creatorId }],
      });
    });

    expect(client.getQueryData(detailKey)).toEqual({
      list: updatedList,
      creators: [],
      precision: suggestionPrecision(updatedList),
    });
    expect(client.getQueryState(detailKey)?.isInvalidated).toBe(false);
    expect(client.getQueryState(otherDetailKey)?.isInvalidated).toBe(false);
    expect(client.getQueryState(searchKey)?.isInvalidated).toBe(false);
    expect(client.getQueryState(viewKey)?.isInvalidated).toBe(true);
    expect(client.getQueryState(lists.sidebar())?.isInvalidated).toBe(true);
  });

  it('refreshes the edited detail when PATCH adds a row without a cached profile', async () => {
    const creatorId = 'creator-b';
    const updatedList: OvList = {
      ...list,
      members: [
        member,
        { ...member, creatorId, state: 'member', source: 'manual' },
      ],
    };
    vi.mocked(fetchWithTimeout).mockResolvedValueOnce({ list: updatedList });
    const { client, result } = renderMutation();

    await act(async () => {
      await result.current.mutateAsync({
        listId: list.id,
        actions: [{ type: 'add', creatorId }],
      });
    });

    expect(client.getQueryState(detailKey)?.isInvalidated).toBe(true);
    expect(client.getQueryState(otherDetailKey)?.isInvalidated).toBe(false);
  });
});
