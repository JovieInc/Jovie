/**
 * Server-safe canonical Button contract.
 *
 * Keep names here so documentation, manifests, tests, and the client Button
 * implementation all consume one registry.
 */
export const BUTTON_VARIANT_NAMES = [
  'primary',
  'secondary',
  'tertiary',
  'ghost',
  'link',
  // Glass material family (Drift T2.3): owned by Button so IconButton /
  // native chat surfaces project through one vocabulary — no twin component.
  'frosted',
  'frosted-ghost',
  'frosted-outline',
] as const;

export const BUTTON_SIZE_NAMES = [
  'sm',
  'marketing',
  'marketing-header',
  'md',
  'lg',
  'icon',
  'icon-xs',
  'icon-sm',
  'icon-md',
  'icon-lg',
  'icon-xl',
] as const;

export type ButtonPenState = 'idle' | 'destructive';

/**
 * Deterministic key for one normalized Button visual selection. The same key
 * is produced from source `variant`/`size`/`destructive` values when declaring
 * the family map and when resolving an instance, so a selection can only ever
 * resolve to its exact declared Pen master.
 */
export type ButtonPenVariantKey =
  `button/${ButtonVariant}/${ButtonSize}/${ButtonPenState}`;

export function buttonPenVariantKey({
  variant,
  size,
  destructive = false,
}: {
  readonly variant: ButtonVariant;
  readonly size: ButtonSize;
  readonly destructive?: boolean;
}): ButtonPenVariantKey {
  return `button/${variant}/${size}/${
    destructive ? 'destructive' : 'idle'
  }` as ButtonPenVariantKey;
}

/** One reusable Pen master and its stable descendant override slots. */
export interface ButtonPenMaster {
  readonly rootId: string;
  readonly descendants: {
    readonly label: string;
    readonly leadingIcon?: string;
  };
}

/**
 * Executable Pen family for the canonical Button atom. Every entry is a
 * reusable master in the canonical active Pen file whose root and descendant
 * slot IDs were returned by the coordinated Pen lane. Selections without an
 * entry have no source-backed master and must fail closed; they never fall
 * back to another master.
 *
 * Receipts (canonical active Pen file, native save + CLI readback):
 * - `button/primary/lg/idle` → master `g3IC1`, label `iqbJo`; production refs
 *   `NRxLZ` (/download) and `w0wvCh` (footer) persist with independent label
 *   overrides. This receipt covers the lg selection only: 32px semantic CTAs
 *   use the marketing size and remain unmapped until an exact Pen master is
 *   promoted. Live Pen readback shows `g3IC1` has no leading-icon descendant, so no
 *   `leadingIcon` slot is declared and leading-icon overrides fail closed
 *   until the Pen lane returns a verified same-root icon descendant.
 */
export const BUTTON_PEN_CONTRACT: {
  readonly rootByVariantKey: Readonly<
    Partial<Record<ButtonPenVariantKey, ButtonPenMaster>>
  >;
} = {
  rootByVariantKey: {
    'button/primary/lg/idle': {
      rootId: 'g3IC1',
      descendants: {
        label: 'iqbJo',
      },
    },
  },
};

/**
 * Resolve a normalized Button selection to its exact Pen master. Returns null
 * when the combination has no source-backed master so callers fail closed
 * instead of silently falling back to the primary master.
 */
export function resolveButtonPenMaster({
  variant,
  size,
  destructive = false,
}: {
  readonly variant: ButtonVariant;
  readonly size: ButtonSize;
  readonly destructive?: boolean;
}): ButtonPenMaster | null {
  return (
    BUTTON_PEN_CONTRACT.rootByVariantKey[
      buttonPenVariantKey({ variant, size, destructive })
    ] ?? null
  );
}

export type ButtonVariant = (typeof BUTTON_VARIANT_NAMES)[number];
export type ButtonSize = (typeof BUTTON_SIZE_NAMES)[number];

/** Standard text actions grow with enlarged labels. Header chrome has its own face. */
export const ACTION_BUTTON_VISIBLE_HEIGHT_PX = 32;
export const ACTION_BUTTON_MIN_HEIGHT_CLASSNAME = 'min-h-8';
/**
 * 16px beside the label, twice the room above it (Tim, 2026-12-27). A 28px
 * header face scales to 12px. Call sites never set their own side padding.
 */
export const ACTION_BUTTON_SIDE_PADDING_CLASSNAME = 'px-4';
export const HEADER_BUTTON_VISIBLE_HEIGHT_PX = 28;
export const HEADER_CONTROL_SLOT_CLASSNAME =
  'inline-flex h-8 items-center justify-center';
export const HEADER_BUTTON_CLASSNAME = 'h-7 min-h-7';
export const ACTION_BUTTON_MOBILE_HIT_TARGET_PX = 44;
export const ACTION_BUTTON_LABEL_WEIGHT = 510;
export const ACTION_BUTTON_RADIUS_PX = 999;

/** Controlled operation truth. Presentation never manufactures completion. */
export type ButtonActionState = 'error' | 'idle' | 'pending' | 'success';

export interface ButtonStateLabels {
  readonly error: string;
  readonly pending: string;
  readonly retry: string;
  readonly success: string;
}

/** Semantic CTAs share the canonical 32px control with a 44px mobile hit. */
export const CTA_BUTTON_SIZE = 'marketing' as const satisfies ButtonSize;

/** Compatibility preset for header actions, including the page toolbar header. */
export const ACTION_BUTTON_PRESET = {
  size: CTA_BUTTON_SIZE,
  iconButtonSize: 'sm',
  visibleHeightPx: HEADER_BUTTON_VISIBLE_HEIGHT_PX,
  mobileHitTargetPx: ACTION_BUTTON_MOBILE_HIT_TARGET_PX,
  labelWeight: ACTION_BUTTON_LABEL_WEIGHT,
  radiusPx: ACTION_BUTTON_RADIUS_PX,
} as const;

/** Height utility for header chrome that also styles non-Button controls. */
export const ACTION_BUTTON_FACE_CLASSNAME = 'h-7';

export type DeprecatedButtonVariant =
  | 'accent'
  | 'outline'
  | 'destructive'
  | 'whitePill';
export type DeprecatedButtonSize = 'default' | 'xl' | 'hero';
export type ButtonVariantInput = ButtonVariant | DeprecatedButtonVariant | null;
export type ButtonSizeInput = ButtonSize | DeprecatedButtonSize | null;

const DEPRECATED_VARIANT_ALIASES: Record<
  DeprecatedButtonVariant,
  ButtonVariant
> = {
  accent: 'primary',
  outline: 'secondary',
  destructive: 'primary',
  whitePill: 'primary',
};

const DEPRECATED_SIZE_ALIASES: Record<DeprecatedButtonSize, ButtonSize> = {
  default: 'md',
  xl: 'lg',
  hero: 'lg',
};

export function normalizeButtonVariantContract({
  variant,
  destructive = false,
}: {
  readonly variant?: ButtonVariantInput;
  readonly destructive?: boolean;
}): { readonly variant: ButtonVariant; readonly destructive: boolean } {
  const requested = variant ?? 'primary';
  const replacement =
    requested in DEPRECATED_VARIANT_ALIASES
      ? DEPRECATED_VARIANT_ALIASES[requested as DeprecatedButtonVariant]
      : (requested as ButtonVariant);

  return {
    variant: replacement,
    destructive: destructive || requested === 'destructive',
  };
}

export function normalizeButtonSizeContract(
  size?: ButtonSizeInput
): ButtonSize {
  const requested = size ?? 'md';
  return requested in DEPRECATED_SIZE_ALIASES
    ? DEPRECATED_SIZE_ALIASES[requested as DeprecatedButtonSize]
    : (requested as ButtonSize);
}
