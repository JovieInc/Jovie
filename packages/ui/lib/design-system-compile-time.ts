/**
 * Compile-time design-system guards (JOV-18482 slice 1).
 *
 * Agents and app code should route styling through typed token unions and
 * primitive variant props. Raw hex/rgb/hsl and arbitrary Tailwind literals fail
 * at compile time when written as string literals on primitives or passed to
 * `designSystemStyle`.
 */

import { radii, spacing, typography } from '../theme/tokens';

/** Canonical spacing steps — keep aligned with ON_SCALE_STEPS in scripts/design-system-base-ratchet.mjs */
export const DESIGN_SYSTEM_SPACING_STEPS = [
  '0',
  'px',
  '0.5',
  '1',
  '1.5',
  '2',
  '2.5',
  '3',
  '3.5',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  '10',
  '11',
  '12',
  '14',
  '16',
  '20',
  '24',
  '28',
  '32',
  '40',
  '48',
  '56',
  '64',
  '72',
  '80',
  '96',
] as const;

export type DesignSystemSpacingStep =
  (typeof DESIGN_SYSTEM_SPACING_STEPS)[number];

/** Radius token keys from the shared theme contract. */
export const DESIGN_SYSTEM_RADIUS_STEPS = Object.keys(radii) as ReadonlyArray<
  keyof typeof radii
>;

export type DesignSystemRadiusStep = keyof typeof radii;

/** Tailwind `text-*` size steps from the typography contract. */
export const DESIGN_SYSTEM_TEXT_SIZE_STEPS = Object.keys(
  typography.size
) as ReadonlyArray<keyof typeof typography.size>;

export type DesignSystemTextSizeStep = keyof typeof typography.size;

/** Spacing token keys from the theme contract (CSS var map). */
export const DESIGN_SYSTEM_SPACING_TOKEN_KEYS = Object.keys(
  spacing
) as ReadonlyArray<keyof typeof spacing>;

export type DesignSystemSpacingTokenKey = keyof typeof spacing;

type Lower<S extends string> = Lowercase<S>;

export type DesignSystemOffBrandMessage<T extends string> =
  T extends `${string}#${string}`
    ? `Design-system compile: raw hex is not allowed in "${T}"`
    : T extends `${string}-[${string}`
      ? `Design-system compile: arbitrary Tailwind is not allowed in "${T}"`
      : T extends `${string}[${string}`
        ? `Design-system compile: arbitrary CSS is not allowed in "${T}"`
        : Lower<T> extends `${string}rgb(${string}`
          ? `Design-system compile: raw rgb() is not allowed in "${T}"`
          : Lower<T> extends `${string}rgba(${string}`
            ? `Design-system compile: raw rgba() is not allowed in "${T}"`
            : Lower<T> extends `${string}hsl(${string}`
              ? `Design-system compile: raw hsl() is not allowed in "${T}"`
              : Lower<T> extends `${string}hsla(${string}`
                ? `Design-system compile: raw hsla() is not allowed in "${T}"`
                : never;

/** Accepts only class literals that pass the off-brand guard. */
export type DesignSystemClassLiteral<T extends string> =
  DesignSystemOffBrandMessage<T> extends never
    ? T
    : DesignSystemOffBrandMessage<T>;

type IsOffBrandClassToken<T extends string> =
  DesignSystemOffBrandMessage<T> extends never ? false : true;

type EachDesignSystemClassToken<S extends string> =
  S extends `${infer Head} ${infer Tail}`
    ? IsOffBrandClassToken<Head> extends true
      ? DesignSystemOffBrandMessage<Head>
      : EachDesignSystemClassToken<Tail> extends Tail
        ? S
        : EachDesignSystemClassToken<Tail>
    : IsOffBrandClassToken<S> extends true
      ? DesignSystemOffBrandMessage<S>
      : S;

export type DesignSystemClassInput<T extends string | undefined> =
  T extends string
    ? string extends T
      ? string
      : EachDesignSystemClassToken<T>
    : undefined;

const OFF_BRAND_HEX = /#[0-9a-fA-F]{3,8}\b/;
const OFF_BRAND_RGB = /\b(?:rgb|rgba|hsl|hsla)\s*\(/i;
const OFF_BRAND_ARBITRARY_TAILWIND =
  /\b[a-z][a-z0-9]*(?:-[a-z0-9]+)*-\[[^\]]+\]/i;
const OFF_BRAND_ARBITRARY_PROP = /\[[a-z][a-z0-9-]*:[^\s\]]+\]/i;

export function validateDesignClassLiteral(
  value: string
): { readonly ok: true } | { readonly ok: false; readonly message: string } {
  const trimmed = value.trim();
  if (!trimmed) return { ok: true };
  if (OFF_BRAND_HEX.test(trimmed)) {
    return {
      ok: false,
      message: `Design-system compile: raw hex is not allowed in "${trimmed}"`,
    };
  }
  if (OFF_BRAND_RGB.test(trimmed)) {
    return {
      ok: false,
      message: `Design-system compile: raw color function is not allowed in "${trimmed}"`,
    };
  }
  if (
    OFF_BRAND_ARBITRARY_TAILWIND.test(trimmed) ||
    OFF_BRAND_ARBITRARY_PROP.test(trimmed)
  ) {
    return {
      ok: false,
      message: `Design-system compile: arbitrary Tailwind/CSS is not allowed in "${trimmed}"`,
    };
  }
  return { ok: true };
}

/** Runtime + compile-time guard for approved token class strings. */
export function designSystemStyle<const T extends string>(
  value: DesignSystemClassLiteral<T>
): string {
  const verdict = validateDesignClassLiteral(value);
  if (!verdict.ok) {
    throw new Error(verdict.message);
  }
  return value;
}

/** Join approved class literals; each segment is validated at compile time. */
export function designSystemStyles<const T extends readonly string[]>(
  ...parts: { [K in keyof T]: DesignSystemClassLiteral<T[K]> }
): string {
  return parts
    .map(part => {
      const verdict = validateDesignClassLiteral(part);
      if (!verdict.ok) throw new Error(verdict.message);
      return part;
    })
    .join(' ');
}
