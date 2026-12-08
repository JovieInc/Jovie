import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ListMember } from '@/lib/ovie/lists/model';
import type { ListCreator } from '@/lib/ovie/lists/types';
import { OvieListCreatorDetailRail } from './OvieListCreatorDetailRail';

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
  rating: 2,
  favorite: false,
  source: 'manual',
  addedAt: '2026-10-04T03:00:00.000Z',
};

describe('OvieListCreatorDetailRail', () => {
  it('stays closed when no member is selected', () => {
    render(
      <OvieListCreatorDetailRail
        creator={CREATOR}
        member={null}
        onClose={vi.fn()}
        onRate={vi.fn()}
        onFavorite={vi.fn()}
      />
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows member actions when a row is selected', () => {
    const onRemove = vi.fn();
    render(
      <OvieListCreatorDetailRail
        creator={CREATOR}
        member={MEMBER}
        onClose={vi.fn()}
        onRate={vi.fn()}
        onFavorite={vi.fn()}
        onRemove={onRemove}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Remove From List' }));
    expect(onRemove).toHaveBeenCalledTimes(1);
  });
});
