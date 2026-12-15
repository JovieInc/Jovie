/**
 * Deterministic latency model (Phase 1A harness, spec §7.5).
 *
 * Wall-clock latency is not reproducible, so replay never waits on a real
 * timer. Each cassette carries a lognormal profile; the sample is derived from
 * the cassette key, not from a global RNG, so the same request always costs
 * the same simulated time and concurrency interleaving is reproducible.
 *
 * The consequence is intentional: measured end-to-end latency becomes a pure
 * function of code structure (call count, sequential depth, batching), which
 * is the only thing an autoresearch loop can change.
 */

import { createHash } from 'node:crypto';

import { providerForUrl } from './cassette-key';

export interface LatencyProfile {
  readonly p50_ms: number;
  readonly p95_ms: number;
  readonly model: 'lognormal';
}

export interface LatencySample {
  readonly latency_ms: number;
  readonly profile: LatencyProfile;
}

/**
 * Published/observed provider norms. Replace on the first real trace; the
 * numbers only set relative cost between providers, never an accuracy claim.
 */
export const PROVIDER_LATENCY: Readonly<Record<string, LatencyProfile>> =
  Object.freeze({
    spotify: { p50_ms: 90, p95_ms: 350, model: 'lognormal' },
    apple: { p50_ms: 120, p95_ms: 450, model: 'lognormal' },
    deezer: { p50_ms: 140, p95_ms: 600, model: 'lognormal' },
    musicbrainz: { p50_ms: 220, p95_ms: 900, model: 'lognormal' },
  });

export const DEFAULT_LATENCY: LatencyProfile = {
  p50_ms: 120,
  p95_ms: 400,
  model: 'lognormal',
};

/** p95/p50 = exp(1.6449 * sigma) for a lognormal distribution. */
const Z95 = 1.6448536269514722;

export function lognormalParameters(profile: LatencyProfile): {
  readonly mu: number;
  readonly sigma: number;
} {
  const p50 = Math.max(1, profile.p50_ms);
  const p95 = Math.max(p50, profile.p95_ms);
  return {
    mu: Math.log(p50),
    sigma: p95 <= p50 ? 0 : Math.log(p95 / p50) / Z95,
  };
}

/** Uniform in (0, 1) from a string, so no caller can shift the draw. */
function seededUniform(seed: string): number {
  const digest = createHash('sha256').update(seed).digest();
  // 52 bits keep the value exact inside a double.
  const numerator =
    digest.readUInt32BE(0) * 2 ** 21 + (digest.readUInt32BE(4) >>> 11);
  return (numerator + 1) / (2 ** 53 + 1);
}

/** Acklam's inverse normal CDF; enough precision for a latency model. */
function inverseNormal(probability: number): number {
  // Acklam's coefficients; tuples keep every index a `number`.
  const a: readonly [number, number, number, number, number, number] = [
    -3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2,
    1.38357751867269e2, -3.066479806614716e1, 2.506628277459239,
  ];
  const b: readonly [number, number, number, number, number] = [
    -5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2,
    6.680131188771972e1, -1.328068155288572e1,
  ];
  const c: readonly [number, number, number, number, number, number] = [
    -7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838,
    -2.549732539343734, 4.374664141464968, 2.938163982698783,
  ];
  const d: readonly [number, number, number, number] = [
    7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996,
    3.754408661907416,
  ];
  const low = 0.02425;
  const high = 1 - low;
  if (probability <= 0) return -Infinity;
  if (probability >= 1) return Infinity;
  if (probability < low) {
    const q = Math.sqrt(-2 * Math.log(probability));
    return (
      (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
    );
  }
  if (probability > high) {
    const q = Math.sqrt(-2 * Math.log(1 - probability));
    return -(
      (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
    );
  }
  const q = probability - 0.5;
  const r = q * q;
  return (
    ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) *
      q) /
    (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1)
  );
}

export function profileForUrl(
  url: string,
  overrides: Readonly<Record<string, LatencyProfile>> = {}
): LatencyProfile {
  const provider = providerForUrl(url);
  return overrides[provider] ?? PROVIDER_LATENCY[provider] ?? DEFAULT_LATENCY;
}

/**
 * Simulated latency for one request. The upper clamp keeps one outlier from
 * dominating a run while staying above p99 for the declared profile.
 */
export function sampleLatencyMs(
  key: string,
  profile: LatencyProfile = DEFAULT_LATENCY
): number {
  const { mu, sigma } = lognormalParameters(profile);
  const z = inverseNormal(seededUniform(key));
  const raw = Math.exp(mu + sigma * z);
  return Math.min(Math.max(1, Math.round(raw)), profile.p95_ms * 4);
}

export function sampleLatency(
  key: string,
  profile?: LatencyProfile
): LatencySample {
  const resolved = profile ?? DEFAULT_LATENCY;
  return { latency_ms: sampleLatencyMs(key, resolved), profile: resolved };
}
