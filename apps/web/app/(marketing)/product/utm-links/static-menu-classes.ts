import {
  MENU_ITEM_COMPACT,
  subMenuContentClasses,
} from '@jovie/ui/lib/dropdown-styles';

/** Interaction-only utilities: a static picture never hovers or animates. */
const INTERACTION_ONLY = new Set([
  'cursor-default',
  'select-none',
  'outline-none',
  'transition-colors',
  'duration-fast',
  'ease-interactive',
  'z-popover',
  '[&_svg]:pointer-events-none',
  'max-h-96',
  'overflow-y-auto',
  'overflow-x-hidden',
]);

/**
 * The app's menu class tokens, cut to what a static, open menu shows: base
 * utilities, `[&_svg]:` icon sizing and the highlighted row state. Hover,
 * focus, disabled and open/close animation variants only matter to a live
 * menu.
 */
export function staticMenuClasses(token: string): readonly string[] {
  return token.split(/\s+/).filter(name => {
    if (!name || INTERACTION_ONLY.has(name)) return false;
    const variant = name
      .replace(/^data-\[highlighted\]:/, '')
      .replace(/^\[&_svg\]:/, '');
    return !variant.includes(':');
  });
}

/**
 * Tailwind's boolean data variant for the token's highlighted-row variant:
 * the same attribute selector, without an arbitrary value.
 */
const HIGHLIGHTED_VARIANT = 'data-highlighted:';

/** Prefixes each class with a Tailwind variant, such as `*:`. */
export function withVariant(classes: readonly string[], variant: string) {
  return classes.map(name => `${variant}${name}`).join(' ');
}

/**
 * The three menus and their rows wear the live submenu surface token and
 * the compact row token, set once on the menus' wrapper through Tailwind's
 * `*:` child variant (`*:*:` for rows), so no menu or row repeats them in
 * the page HTML. Written out because Tailwind only generates classes it
 * reads in source; a unit test keeps them equal to the tokens.
 */
export const SHARE_MENU_WRAPPER_CLASSES =
  '*:min-w-48 *:overflow-hidden *:rounded-(--system-b-radius-overlay) *:border *:border-default *:bg-surface-elevated *:text-primary-token *:shadow-popover *:p-1 *:*:relative *:*:flex *:*:min-h-8 *:*:items-center *:*:gap-2 *:*:rounded-(--system-b-radius-overlay-inner) *:*:px-2.5 *:*:py-1 *:*:text-xs *:*:font-normal *:*:leading-4 *:*:text-secondary-token *:*:data-highlighted:bg-surface-hover *:*:data-highlighted:text-primary-token *:*:[&_svg]:h-4 *:*:[&_svg]:w-4 *:*:[&_svg]:shrink-0 *:*:[&_svg]:text-tertiary-token *:*:data-highlighted:[&_svg]:text-primary-token';

export function wrapperClassesFromTokens(
  menuToken: string = subMenuContentClasses,
  rowToken: string = MENU_ITEM_COMPACT
) {
  const rows = staticMenuClasses(rowToken).map(name =>
    name.replace(/^data-\[highlighted\]:/, HIGHLIGHTED_VARIANT)
  );
  return `${withVariant(staticMenuClasses(menuToken), '*:')} ${withVariant(rows, '*:*:')}`;
}
