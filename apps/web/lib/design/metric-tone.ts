/** ASR-041: metric text and direction indicators are neutral. */
export const DELTA_TEXT_CLASS = 'text-tertiary-token';

export type MetricPolarity = 'higher-is-better' | 'lower-is-better' | 'neutral';
export type DeltaDirection = 'up' | 'down' | 'flat';
export type DeltaSentiment = 'positive' | 'negative' | 'neutral';

export function directionOf(delta: number): DeltaDirection {
  if (!Number.isFinite(delta) || delta === 0) return 'flat';
  return delta > 0 ? 'up' : 'down';
}

/**
 * Reads the direction from a formatted delta such as `+3`, `-16`, `−2.1%`,
 * `0%` or `flat`. Returns null when the label carries no direction (for
 * example `alive`), so callers keep their own fallback.
 */
export function directionOfLabel(label: string): DeltaDirection | null {
  const trimmed = label.trim();
  if (trimmed === 'flat' || /^[-−+]?0+(?:\.0+)?%?$/u.test(trimmed))
    return 'flat';
  if (/^[-−]\d/u.test(trimmed)) return 'down';
  if (/^\+\d/u.test(trimmed)) return 'up';
  return null;
}

export function deltaSentiment(
  direction: DeltaDirection,
  polarity: MetricPolarity
): DeltaSentiment {
  if (direction === 'flat' || polarity === 'neutral') return 'neutral';
  const improved =
    polarity === 'higher-is-better' ? direction === 'up' : direction === 'down';
  return improved ? 'positive' : 'negative';
}

export function parsePolarity(value: unknown): MetricPolarity {
  if (value === 'lower-is-better' || value === 'neutral') return value;
  if (value === false) return 'lower-is-better';
  return 'higher-is-better';
}
