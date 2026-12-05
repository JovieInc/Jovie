import { OvieProgramError } from '@/lib/ovie/program';

/**
 * OV chat must not generate as artist Jovie and must not self-identify as
 * Ovie. Missing or disabled Summer transport fails closed — never these.
 */
export const FORBIDDEN_SUMMER_FALLBACKS = [
  'jovie',
  'eve-as-speaker',
  'ovie-as-persona',
  'zoe',
  'openclaw',
  'mock',
  'empty-persona',
] as const;

export type ForbiddenSummerFallback =
  (typeof FORBIDDEN_SUMMER_FALLBACKS)[number];

export function assertNotForbiddenFallback(label: string): void {
  const normalized = label.trim().toLowerCase();
  for (const fallback of FORBIDDEN_SUMMER_FALLBACKS) {
    if (normalized === fallback || normalized.includes(fallback)) {
      throw new OvieProgramError(
        'ovie-forbidden-fallback',
        `Ovie door cannot fall back to ${fallback}`
      );
    }
  }
}
