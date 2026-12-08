import { describe, expect, it } from 'vitest';
import type { ListMember } from '@/lib/ovie/lists/model';
import type { ListCreator } from '@/lib/ovie/lists/types';
import {
  buildOvieListMemberRows,
  type OvieListMemberRow,
  ovieListMemberFilterFn,
} from './ovie-list-member-rows';

const MEMBER: ListMember = {
  creatorId: 'a',
  state: 'member',
  rating: null,
  favorite: false,
  source: 'manual',
  addedAt: '2026-10-04T03:00:00.000Z',
};

const CREATOR: ListCreator = {
  id: 'a',
  username: 'ava',
  displayName: 'Ava',
  avatarUrl: null,
};

describe('ovie-list-member-rows', () => {
  it('builds stable row keys for list members', () => {
    const rows = buildOvieListMemberRows({
      listId: 'press',
      members: [MEMBER],
      creatorsById: new Map([[CREATOR.id, CREATOR]]),
    });
    expect(rows[0]?.rowKey).toBe('a');
    expect(rows[0]?.creator?.displayName).toBe('Ava');
  });

  it('filters rows by creator display name', () => {
    const row: OvieListMemberRow = {
      rowKey: 'a',
      listId: 'press',
      member: MEMBER,
      creator: CREATOR,
    };
    const other: OvieListMemberRow = {
      rowKey: 'b',
      listId: 'press',
      member: { ...MEMBER, creatorId: 'b' },
      creator: { ...CREATOR, id: 'b', displayName: 'Bedford' },
    };

    expect(
      ovieListMemberFilterFn(
        { original: row } as never,
        'displayName',
        'bedford',
        () => undefined
      )
    ).toBe(false);
    expect(
      ovieListMemberFilterFn(
        { original: other } as never,
        'displayName',
        'bedford',
        () => undefined
      )
    ).toBe(true);
  });
});
