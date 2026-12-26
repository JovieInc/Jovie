/**
 * Muted-until-hover color contract (Tim 2026-12-05).
 *
 * Anything that is not an accent (brand marks, DSP logos, tone tints on
 * table badges) rests at one uniform, optical desaturation and returns to
 * full color only while its owning group is hovered or holds focus. One
 * amount everywhere: never tune it per component or per brand.
 *
 * Import from `@jovie/ui/lib/muted-until-hover`. Consumers put `group/muted`
 * on the hover owner and `MUTED_UNTIL_HOVER_CLASS` on each colored
 * descendant. The filter animates on the shared `fast` motion token and is
 * instant under reduced motion.
 */
export const MUTED_AT_REST_SATURATION = 0.3;
export const MUTED_AT_REST_OPACITY = 0.7;

export const MUTED_UNTIL_HOVER_CLASS = [
  'saturate-30 opacity-70',
  'transition-muted-mark duration-fast ease-interactive motion-reduce:transition-none',
  'group-hover/muted:saturate-100 group-hover/muted:opacity-100',
  'group-focus-within/muted:saturate-100 group-focus-within/muted:opacity-100',
].join(' ');

// Accents retain more chroma than service marks. The group belongs to the
// row, so standalone portraits never enter the resting state.
export const AVATAR_REST = {
  dark: { opacity: MUTED_AT_REST_OPACITY, saturation: 0.7 },
  light: { opacity: 0.92, saturation: 0.6 },
} as const;

export const AVATAR_ROW_CLASS = [
  'transition-muted-mark duration-subtle ease-out motion-reduce:transition-none',
  'group-[:where(*)]/muted:opacity-92 group-[:where(*)]/muted:saturate-60',
  'dark:group-[:where(*)]/muted:opacity-70 dark:group-[:where(*)]/muted:saturate-70',
  'group-hover/muted:opacity-100! group-hover/muted:saturate-100!',
  'group-focus-within/muted:opacity-100! group-focus-within/muted:saturate-100!',
  'group-aria-selected/muted:opacity-100! group-aria-selected/muted:saturate-100!',
  'group-data-[selected=true]/muted:opacity-100! group-data-[selected=true]/muted:saturate-100!',
  'group-data-[state=open]/muted:opacity-100! group-data-[state=open]/muted:saturate-100!',
  'group-[.audience-current]/muted:opacity-100! group-[.audience-current]/muted:saturate-100!',
].join(' ');
