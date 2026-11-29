'use client';

import { useCallback, useMemo } from 'react';
import {
  formatReleaseStatus,
  formatReleaseType,
} from '@/components/features/library/library-catalog-columns';
import type { PageToolbarAppliedFilter } from '@/components/organisms/table/molecules/PageToolbarSlots';
import type { FilterPill } from '@/components/shell/pill-search.types';
import { FIELD_LABEL } from '@/components/shell/pill-search.types';
import {
  formatLibraryApprovalStatus,
  type LibraryApprovalStatus,
} from '@/lib/library/approval-status';
import { capitalizeFirst } from '@/lib/utils/string-utils';
import type { LibraryReleaseAsset } from './library-data';

/**
 * Every filter applied to Work, as toolbar chips. The filter panel, the view
 * preset and the quick suggestions all narrow the same rows; each applied
 * value gets one chip so nothing narrows Work out of sight.
 */

/** The filter panel's value sets, keyed the way LibrarySurface keeps them. */
export interface LibraryFilterSets {
  readonly statuses: ReadonlySet<string>;
  readonly approvalStatuses: ReadonlySet<string>;
  readonly releaseTypes: ReadonlySet<string>;
  readonly assetKinds: ReadonlySet<string>;
  readonly providers: ReadonlySet<string>;
}

type FilterSetKey = keyof LibraryFilterSets;

/** Chip field per filter set, in the order the panel lists them. */
const FILTER_SET_FIELDS: readonly (readonly [FilterSetKey, string])[] = [
  ['approvalStatuses', 'Approval'],
  ['statuses', 'Status'],
  ['releaseTypes', 'Release Type'],
  ['assetKinds', 'Assets'],
  ['providers', 'Provider'],
];

export interface LibraryAppliedFilterLabels {
  /** The view preset's label, e.g. "Releases". */
  readonly preset: (id: string) => string;
  /** A filter panel value's label, e.g. "Released". */
  readonly value: (set: FilterSetKey, value: string) => string;
  /** A pill value's label, e.g. a raw status key as "Released". */
  readonly pillValue: (pill: FilterPill, value: string) => string;
}

export interface LibraryAppliedFilterState<F extends LibraryFilterSets> {
  readonly preset: string;
  readonly filters: F;
  readonly pills: readonly FilterPill[];
}

const PRESET_ID = 'preset';
const SEPARATOR = '\u0000';

function setChipId(set: FilterSetKey, value: string): string {
  return `${set}${SEPARATOR}${value}`;
}

function pillChipId(pill: FilterPill): string {
  return `pill${SEPARATOR}${pill.id}`;
}

export function buildLibraryAppliedFilters<F extends LibraryFilterSets>(
  state: LibraryAppliedFilterState<F>,
  labels: LibraryAppliedFilterLabels
): PageToolbarAppliedFilter[] {
  const chips: PageToolbarAppliedFilter[] = [];
  if (state.preset !== 'all') {
    chips.push({
      id: PRESET_ID,
      field: 'Type',
      value: labels.preset(state.preset),
    });
  }
  for (const [set, field] of FILTER_SET_FIELDS) {
    for (const value of state.filters[set]) {
      chips.push({
        id: setChipId(set, value),
        field,
        value: labels.value(set, value),
      });
    }
  }
  for (const pill of state.pills) {
    const values = pill.values
      .map(value => labels.pillValue(pill, value))
      .join(', ');
    chips.push({
      id: pillChipId(pill),
      field: FIELD_LABEL[pill.field],
      value: pill.op === 'is not' ? `Not ${values}` : values,
    });
  }
  return chips;
}

/** The state after one chip is removed. Unknown ids change nothing. */
export function removeLibraryAppliedFilter<F extends LibraryFilterSets>(
  state: LibraryAppliedFilterState<F>,
  id: string
): LibraryAppliedFilterState<F> {
  if (id === PRESET_ID) return { ...state, preset: 'all' };
  const at = id.indexOf(SEPARATOR);
  if (at < 0) return state;
  const head = id.slice(0, at);
  const rest = id.slice(at + 1);
  if (head === 'pill') {
    return { ...state, pills: state.pills.filter(pill => pill.id !== rest) };
  }
  const set = FILTER_SET_FIELDS.find(([key]) => key === head)?.[0];
  if (!set || !state.filters[set].has(rest)) return state;
  const next = new Set(state.filters[set]);
  next.delete(rest);
  return { ...state, filters: { ...state.filters, [set]: next } };
}

type ProviderSource = {
  readonly providers: readonly {
    readonly key: string;
    readonly label: string;
  }[];
};

/** Provider key to its display label, from the providers on these rows. */
export function libraryProviderLabels(
  assets: readonly ProviderSource[]
): ReadonlyMap<string, string> {
  return new Map(
    assets.flatMap(asset =>
      asset.providers.map(provider => [provider.key, provider.label] as const)
    )
  );
}

/**
 * Work's applied filters as chips, with the handlers that remove one or all.
 * Clearing resets the view preset, the panel and the quick-suggestion pills,
 * and leaves the stage tabs and the search alone.
 */
export function useLibraryAppliedFilters<F extends LibraryFilterSets>({
  preset,
  filters,
  pills,
  assets,
  presetLabel,
  assetKindLabel,
  onPreset,
  onFilters,
  onPills,
  emptyFilters,
}: LibraryAppliedFilterState<F> & {
  readonly assets: readonly ProviderSource[];
  readonly presetLabel: (id: string) => string;
  readonly assetKindLabel: (kind: string) => string | undefined;
  readonly onPreset: (id: string) => void;
  readonly onFilters: (filters: F) => void;
  readonly onPills: (pills: FilterPill[]) => void;
  readonly emptyFilters: () => F;
}) {
  const providerLabels = useMemo(() => libraryProviderLabels(assets), [assets]);
  const appliedFilters = useMemo(
    () =>
      buildLibraryAppliedFilters(
        { preset, filters, pills },
        {
          preset: presetLabel,
          value: (set, value) => {
            switch (set) {
              case 'approvalStatuses':
                return formatLibraryApprovalStatus(
                  value as LibraryApprovalStatus
                );
              case 'statuses':
                return formatReleaseStatus(
                  value as LibraryReleaseAsset['status']
                );
              case 'releaseTypes':
                return formatReleaseType(
                  value as LibraryReleaseAsset['releaseType']
                );
              case 'assetKinds':
                return assetKindLabel(value) ?? value;
              case 'providers':
                return providerLabels.get(value) ?? capitalizeFirst(value);
            }
          },
          pillValue: (pill, value) =>
            pill.field === 'status'
              ? formatReleaseStatus(value as LibraryReleaseAsset['status'])
              : value,
        }
      ),
    [assetKindLabel, filters, pills, preset, presetLabel, providerLabels]
  );
  const removeFilter = useCallback(
    (id: string) => {
      const next = removeLibraryAppliedFilter({ preset, filters, pills }, id);
      if (next.preset !== preset) onPreset(next.preset);
      if (next.filters !== filters) onFilters(next.filters);
      if (next.pills !== pills) onPills([...next.pills]);
    },
    [filters, onFilters, onPills, onPreset, pills, preset]
  );
  const clearFilters = useCallback(() => {
    onPreset('all');
    onFilters(emptyFilters());
    onPills([]);
  }, [emptyFilters, onFilters, onPills, onPreset]);
  return { appliedFilters, removeFilter, clearFilters };
}
