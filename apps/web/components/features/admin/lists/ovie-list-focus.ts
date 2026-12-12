/**
 * Shell primary-focus registration for Ovie list member search (JOV-16975).
 * `data-primary-focus-target` is declared here for shell-ia invariant scanning.
 */
export const OVIE_LIST_SEARCH_PRIMARY_FOCUS_TARGET =
  'ovie-list-search' as const;

export const OVIE_LIST_SEARCH_PRIMARY_FOCUS_PROPS = {
  'data-primary-focus-target': OVIE_LIST_SEARCH_PRIMARY_FOCUS_TARGET,
} as const;
