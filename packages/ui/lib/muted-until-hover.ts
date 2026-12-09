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
 *
 * Never put this class on an element whose subtree renders text: `opacity-70`
 * composites the label below the WCAG AA 4.5:1 floor (4.02:1 at 10px on the
 * dark canvas, JOV-15001). Mute the decorative mark only; the Storybook axe
 * lane catches the regression.
 */
export const MUTED_AT_REST_SATURATION = 0.3;
export const MUTED_AT_REST_OPACITY = 0.7;

export const MUTED_UNTIL_HOVER_CLASS = [
  'saturate-30 opacity-70',
  'transition-muted-mark duration-fast ease-interactive motion-reduce:transition-none',
  'group-hover/muted:saturate-100 group-hover/muted:opacity-100',
  'group-focus-within/muted:saturate-100 group-focus-within/muted:opacity-100',
].join(' ');
