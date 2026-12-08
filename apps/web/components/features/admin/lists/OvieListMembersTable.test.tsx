import { TooltipProvider } from '@jovie/ui';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ListMember } from '@/lib/ovie/lists/model';
import type { ListCreator } from '@/lib/ovie/lists/types';
import { OvieListMembersTable } from './OvieListMembersTable';
import type { OvieListMemberRow } from './ovie-list-member-rows';
import { createOvieListTableColumns } from './ovie-list-table-columns';

vi.mock('@/hooks/useRegisterRightPanel', () => ({
  useRegisterRightPanel: vi.fn(),
}));

const CREATOR: ListCreator = {
  id: 'a',
  username: 'ava',
  displayName: 'Ava',
  avatarUrl: null,
  isVerified: true,
};

const MEMBER: ListMember = {
  creatorId: 'a',
  state: 'member',
  rating: 3,
  favorite: true,
  source: 'manual',
  addedAt: '2026-10-04T03:00:00.000Z',
};

const ROW: OvieListMemberRow = {
  rowKey: 'a',
  listId: 'press',
  member: MEMBER,
  creator: CREATOR,
};

describe('OvieListMembersTable', () => {
  it('builds list columns through the shared factory', () => {
    const columns = createOvieListTableColumns(
      { busy: false, onRate: vi.fn(), onFavorite: vi.fn() },
      { showListName: true }
    );
    expect(columns.map(column => column.id)).toContain('creator');
    expect(columns.map(column => column.id)).toContain('list');
  });

  it('exposes list search wired to the shared primary-focus target', () => {
    render(
      <TooltipProvider>
        <OvieListMembersTable
          rows={[ROW]}
          busy={false}
          onRunActions={vi.fn()}
          emptyState={<p>Empty</p>}
        />
      </TooltipProvider>
    );

    expect(
      screen.getByRole('searchbox', { name: 'Search this list' })
    ).toHaveAttribute('data-primary-focus-target', 'ovie-list-search');
  });

  it('selects a row and runs list actions from row controls', () => {
    const onRunActions = vi.fn();
    render(
      <TooltipProvider>
        <OvieListMembersTable
          rows={[ROW]}
          busy={false}
          onRunActions={onRunActions}
          emptyState={<p>Empty</p>}
        />
      </TooltipProvider>
    );

    fireEvent.click(
      screen.getByRole('button', { name: 'Remove Ava from favorites' })
    );
    expect(onRunActions).toHaveBeenLastCalledWith('press', [
      { type: 'favorite', creatorId: 'a', favorite: false },
    ]);
  });
});
