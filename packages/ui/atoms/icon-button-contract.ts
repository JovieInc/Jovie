/**
 * Server-safe canonical IconButton contract (JOV-4871 / Drift T2.1).
 *
 * One size/variant registry for every icon-only button in the product.
 * The client `IconButton` (./icon-button) is the only implementation — web
 * alias shims (App/Header/Circle/Inline/DrawerInline/TableIconButton) are
 * retired; callsites use this contract (+ TooltipShortcut when needed).
 *
 * Sizes map 1:1 onto the base Button `icon-*` sizes (24/28/32/40/44px
 * containers). Every size below 44px keeps the Button 44px pseudo-element
 * hit target; `xl` is 44px by construction. All variants share the base
 * Button focus ring and `motion-reduce:transition-none`.
 */
export const ICON_BUTTON_VARIANT_NAMES = [
  'surface',
  'frosted',
  'ghost',
  'secondary',
  'outline',
  'pearl',
  'pearlQuiet',
  'control',
  'inline',
] as const;

export const ICON_BUTTON_SIZE_NAMES = ['xs', 'sm', 'md', 'lg', 'xl'] as const;

export type IconButtonVariant = (typeof ICON_BUTTON_VARIANT_NAMES)[number];
export type IconButtonSize = (typeof ICON_BUTTON_SIZE_NAMES)[number];

/**
 * Modifier for inline affordances that stay visible without parent hover.
 * Prefer `IconButton` `fade="visible"` — do not pass these as className
 * (opacity/padding trip `shadcn/no-restyle` at callsites).
 */
export const ICON_BUTTON_VISIBLE_CLASSNAME =
  'p-0.5 opacity-60 hover:opacity-100 focus-visible:opacity-100';

/**
 * Modifier for inline affordances revealed on parent hover/focus.
 * Prefer `IconButton` `fade="parent"`.
 */
export const ICON_BUTTON_FADE_CLASSNAME =
  'p-0.5 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100';

export const ICON_BUTTON_ROW_FADE_CLASSNAME =
  'p-0.5 opacity-0 group-hover/row:opacity-100 group-has-focus-visible/row:opacity-100 focus:opacity-100 aria-expanded:opacity-100 [@media(hover:none)]:opacity-100';

/**
 * Canonical Pen master for the icon-button family: `XYhft` on the founder's
 * canonical Pen file (live-canvas skill PASS 2026-08-14 — JOV-5095). One
 * master for the whole family; no descendant override slots are verified yet,
 * so content/icon overrides fail closed until the Pen lane returns same-root
 * receipts.
 */
export const ICON_BUTTON_PEN_CONTRACT = {
  rootId: 'XYhft',
  descendants: {},
} as const;
