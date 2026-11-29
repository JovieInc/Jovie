import { describe, expect, it } from 'vitest';
import {
  buildLibraryAppliedFilters,
  type LibraryFilterSets,
  removeLibraryAppliedFilter,
} from '@/app/app/(shell)/library/library-applied-filters';
import type { FilterPill } from '@/components/shell/pill-search.types';

function sets(overrides: Partial<Record<keyof LibraryFilterSets, string[]>>) {
  return {
    statuses: new Set(overrides.statuses ?? []),
    approvalStatuses: new Set(overrides.approvalStatuses ?? []),
    releaseTypes: new Set(overrides.releaseTypes ?? []),
    assetKinds: new Set(overrides.assetKinds ?? []),
    providers: new Set(overrides.providers ?? []),
  };
}

const labels = {
  preset: (id: string) => id.toUpperCase(),
  value: (_set: string, value: string) => `v:${value}`,
  pillValue: (_pill: FilterPill, value: string) => `p:${value}`,
};

const statusPill: FilterPill = {
  id: 'pill-1',
  field: 'status',
  op: 'is',
  values: ['released'],
};

describe('buildLibraryAppliedFilters', () => {
  it('has no chips when nothing narrows Work', () => {
    expect(
      buildLibraryAppliedFilters(
        { preset: 'all', filters: sets({}), pills: [] },
        labels
      )
    ).toEqual([]);
  });

  it('gives the preset, every panel value and every pill a chip', () => {
    const chips = buildLibraryAppliedFilters(
      {
        preset: 'merch',
        filters: sets({ statuses: ['draft'], providers: ['spotify'] }),
        pills: [statusPill, { ...statusPill, id: 'pill-2', op: 'is not' }],
      },
      labels
    );
    expect(chips.map(chip => [chip.field, chip.value])).toEqual([
      ['Type', 'MERCH'],
      ['Status', 'v:draft'],
      ['Provider', 'v:spotify'],
      ['Status', 'p:released'],
      ['Status', 'Not p:released'],
    ]);
    expect(new Set(chips.map(chip => chip.id)).size).toBe(chips.length);
  });
});

describe('removeLibraryAppliedFilter', () => {
  const state = {
    preset: 'merch',
    filters: sets({ statuses: ['draft', 'live'] }),
    pills: [statusPill],
  };
  const chips = buildLibraryAppliedFilters(state, labels);

  it('removes exactly the chip it was given', () => {
    const draftChip = chips.find(chip => chip.value === 'v:draft');
    const next = removeLibraryAppliedFilter(state, draftChip?.id ?? '');
    expect([...next.filters.statuses]).toEqual(['live']);
    expect(next.preset).toBe('merch');
    expect(next.pills).toHaveLength(1);
    // The original state is untouched.
    expect([...state.filters.statuses]).toEqual(['draft', 'live']);
  });

  it('resets the preset and drops a pill', () => {
    expect(removeLibraryAppliedFilter(state, chips[0].id).preset).toBe('all');
    const pillChip = chips.at(-1);
    expect(removeLibraryAppliedFilter(state, pillChip?.id ?? '').pills).toEqual(
      []
    );
  });

  it('ignores ids it does not know', () => {
    expect(removeLibraryAppliedFilter(state, 'nope')).toBe(state);
    expect(removeLibraryAppliedFilter(state, 'statuses\u0000gone')).toBe(state);
  });
});
