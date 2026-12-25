import { MUSIC_DEGRADED_SOURCES } from './degraded-contract';
import type {
  MusicDegradedSource,
  MusicSourceDegradation,
} from './in-house-contracts';
import type { ProviderHealth, ProviderStatus } from './provider-outcome';

const FAILURE_REASONS = {
  rate_limited: 'rate_limited',
  timeout: 'timeout',
  upstream_error: 'unavailable',
} as const satisfies Partial<
  Record<ProviderStatus, MusicSourceDegradation['reason']>
>;

const SOURCES = new Set<string>(MUSIC_DEGRADED_SOURCES);

function isSource(value: string): value is MusicDegradedSource {
  return SOURCES.has(value);
}

/** Failed lookups only. A clean no-match, a skip, and a caller abort stay out. */
export function degradationsFromHealth(
  health: ProviderHealth
): readonly MusicSourceDegradation[] {
  return MUSIC_DEGRADED_SOURCES.flatMap(source => {
    const status = health.statuses()[source];
    if (!status || !(status in FAILURE_REASONS)) return [];
    const reason = FAILURE_REASONS[status as keyof typeof FAILURE_REASONS];
    return reason ? [{ source, reason }] : [];
  });
}

/**
 * Keep an explicit entry when a source is already named. Append health
 * failures the explicit list did not cover, in source order.
 */
export function mergeSourceDegradation(
  existing: readonly MusicSourceDegradation[] | undefined,
  health: ProviderHealth | undefined
): readonly MusicSourceDegradation[] | undefined {
  const fromHealth = health ? degradationsFromHealth(health) : [];
  const seen = new Set(
    (existing ?? []).flatMap(item =>
      isSource(item.source) ? [item.source] : []
    )
  );
  const merged = [
    ...(existing ?? []),
    ...fromHealth.filter(item => !seen.has(item.source)),
  ];
  return merged.length > 0 ? merged : undefined;
}
