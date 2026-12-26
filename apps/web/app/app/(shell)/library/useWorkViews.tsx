'use client';

import type { ReactNode } from 'react';
import {
  type ToolbarFilterSuggestion,
  ToolbarFilterSuggestions,
} from '@/components/organisms/table';
import { usePageViewIndex } from '@/contexts/ShellSidebarOverrideContext';
import {
  LIBRARY_LIFECYCLE_STAGES,
  LIBRARY_STAGE_LABELS,
} from '@/lib/library/lifecycle-stage';

const stages = ['all', ...LIBRARY_LIFECYCLE_STAGES] as const;
type Stage = (typeof stages)[number];
const views = stages.map(id => ({
  id,
  label: id === 'in_progress' ? 'In progress' : LIBRARY_STAGE_LABELS[id],
}));

/** Documents and the catalog share the same stages but guard navigation differently. */
export function useWorkViews({
  selected,
  onSelect,
  enabled,
  filter,
  suggestions,
  filtersOpen,
}: {
  readonly selected: Stage;
  readonly onSelect: (stage: Stage) => void;
  readonly enabled?: boolean;
  readonly filter?: ReactNode;
  readonly suggestions?: readonly ToolbarFilterSuggestion[];
  readonly filtersOpen?: boolean;
}) {
  const renderSuggestions = (inSidebar: boolean) =>
    suggestions && (
      <ToolbarFilterSuggestions
        data-testid='library-filter-suggestions'
        className={
          inSidebar ? 'mt-2 flex-col items-start opacity-100' : undefined
        }
        suggestions={suggestions}
        hidden={filtersOpen}
      />
    );
  const indexed = usePageViewIndex({
    page: 'Work',
    selected,
    onSelect,
    enabled,
    views,
    filter,
    suggestions: renderSuggestions(true),
  });
  return {
    indexed,
    localSuggestions: indexed ? null : renderSuggestions(false),
  };
}
