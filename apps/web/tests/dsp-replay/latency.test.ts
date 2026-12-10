import { describe, expect, it } from 'vitest';

import {
  DEFAULT_LATENCY,
  lognormalParameters,
  PROVIDER_LATENCY,
  profileForUrl,
  sampleLatencyMs,
} from './latency';

describe('deterministic latency', () => {
  it('derives a positive sigma from p50/p95', () => {
    const { mu, sigma } = lognormalParameters(PROVIDER_LATENCY.apple!);
    expect(Math.exp(mu)).toBeCloseTo(120, 5);
    expect(sigma).toBeGreaterThan(0);
    expect(Math.exp(mu + 1.6448536269514722 * sigma)).toBeCloseTo(450, 3);
  });

  it('is a pure function of the cassette key', () => {
    const profile = PROVIDER_LATENCY.spotify!;
    const first = sampleLatencyMs('v1:spotify:sha256:aaa', profile);
    const again = sampleLatencyMs('v1:spotify:sha256:aaa', profile);
    const other = sampleLatencyMs('v1:spotify:sha256:bbb', profile);
    expect(first).toBe(again);
    expect(first).not.toBe(other);
    expect(first).toBeGreaterThanOrEqual(1);
    expect(first).toBeLessThanOrEqual(profile.p95_ms * 4);
  });

  it('samples inside a plausible band for a known profile', () => {
    const profile = PROVIDER_LATENCY.musicbrainz!;
    const samples = Array.from({ length: 500 }, (_, index) =>
      sampleLatencyMs(`v1:musicbrainz:sha256:${index}`, profile)
    );
    const sorted = [...samples].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)]!;
    expect(median).toBeGreaterThan(80);
    expect(median).toBeLessThan(700);
  });

  it('resolves a provider profile per URL with per-run overrides', () => {
    expect(profileForUrl('https://api.deezer.com/search')).toEqual(
      PROVIDER_LATENCY.deezer
    );
    expect(profileForUrl('https://unknown.test/x')).toEqual(DEFAULT_LATENCY);
    const override = { p50_ms: 10, p95_ms: 20, model: 'lognormal' as const };
    expect(
      profileForUrl('https://api.deezer.com/search', { deezer: override })
    ).toEqual(override);
  });
});
