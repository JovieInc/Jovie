// Drawer rows read as list items, not buttons: no visible border/elevation at rest,
// subtle hover-only background + subtle rounding, brighter primary text.
// Keyboard focus gets a visible ring (WCAG 2.4.11 AA — 3:1 contrast) in
// addition to the background tint, since the native outline is suppressed.
export const PROFILE_DRAWER_MENU_ITEM_CLASS =
  'flex w-full items-center profile-drawer-row gap-4 rounded-xl text-left text-base font-book text-primary-token transition-colors duration-subtle ease-subtle hover:bg-interactive-hover focus-visible:bg-interactive-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-inset active:bg-interactive-active';

export const PROFILE_DRAWER_DANGER_ITEM_CLASS =
  'flex w-full items-center profile-drawer-row gap-4 rounded-xl text-left text-base font-book text-error transition-colors duration-subtle ease-subtle hover:bg-error-subtle focus-visible:bg-error-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-error focus-visible:ring-inset active:bg-error-subtle';

export const PROFILE_DRAWER_CONTACT_CLASS = `${PROFILE_DRAWER_MENU_ITEM_CLASS} profile-drawer-contact justify-between focus-within:ring-2 focus-within:ring-inset focus-within:ring-focus`;

export const PROFILE_DRAWER_TITLE_CLASS =
  'text-base leading-tight font-book text-primary-token';
export const PROFILE_DRAWER_META_CLASS =
  'profile-drawer-meta leading-tight font-normal text-tertiary-token';
