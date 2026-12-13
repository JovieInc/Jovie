import { describe, expect, it } from 'vitest';

import { installDeterminism } from './determinism';
import { DEFAULT_PROVIDER_BUDGETS, ReplayTracker } from './tracker';

function tracker(enforceBudgets = true) {
  const clock = installDeterminism({ seed: 'tracker' });
  return {
    clock,
    tracker: new ReplayTracker({ clock, enforceBudgets }),
  };
}

describe('replay tracker', () => {
  it('records provider calls, bytes and counts', () => {
    const { clock, tracker: telemetry } = tracker();
    try {
      const startedAt = clock.now();
      const ticket = telemetry.begin({
        provider: 'spotify',
        key: 'k1',
        url: 'https://api.spotify.com/v1/search',
        method: 'GET',
      });
      telemetry.finish(ticket, {
        url: 'https://api.spotify.com/v1/search',
        method: 'GET',
        status: 200,
        bytes: 512,
        latencyMs: 90,
        startedAt,
      });
      expect(telemetry.callCount).toBe(1);
      expect(telemetry.responseBytes()).toBe(512);
      expect(telemetry.callsByProvider()).toEqual({ spotify: 1 });
      expect(telemetry.calls[0]?.finishedAt).toBeGreaterThan(
        telemetry.calls[0]!.startedAt
      );
    } finally {
      clock.restore();
    }
  });

  it('detects a coalescing opportunity when the same key is in flight', () => {
    const { clock, tracker: telemetry } = tracker();
    try {
      const first = telemetry.begin({
        provider: 'musicbrainz',
        key: 'v1:musicbrainz:sha256:x',
        url: 'https://musicbrainz.org/ws/2/isrc/X',
        method: 'GET',
      });
      const second = telemetry.begin({
        provider: 'musicbrainz',
        key: 'v1:musicbrainz:sha256:x',
        url: 'https://musicbrainz.org/ws/2/isrc/X',
        method: 'GET',
      });
      expect(first.duplicateInFlight).toBe(false);
      expect(second.duplicateInFlight).toBe(true);
    } finally {
      clock.restore();
    }
  });

  it('spends the provider rate budget in virtual time instead of dropping a call', () => {
    const { clock, tracker: telemetry } = tracker();
    try {
      const budget = DEFAULT_PROVIDER_BUDGETS.musicbrainz!;
      const first = telemetry.begin({
        provider: 'musicbrainz',
        key: 'a',
        url: 'https://musicbrainz.org/ws/2/isrc/A',
        method: 'GET',
      });
      telemetry.finish(first, {
        url: 'https://musicbrainz.org/ws/2/isrc/A',
        method: 'GET',
        status: 200,
        bytes: 10,
        latencyMs: 10,
        startedAt: telemetry.calls[0]?.startedAt ?? clock.now(),
      });
      const before = clock.now();
      const second = telemetry.begin({
        provider: 'musicbrainz',
        key: 'b',
        url: 'https://musicbrainz.org/ws/2/isrc/B',
        method: 'GET',
      });
      expect(clock.now() - before).toBeGreaterThanOrEqual(budget.windowMs);
      expect(second.budgetWaitMs).toBeGreaterThan(0);
      expect(telemetry.rateLimitViolations).toBe(0);
    } finally {
      clock.restore();
    }
  });

  it('counts violations only when enforcement is off', () => {
    const { clock, tracker: telemetry } = tracker(false);
    try {
      const first = telemetry.begin({
        provider: 'musicbrainz',
        key: 'a',
        url: 'https://musicbrainz.org/ws/2/isrc/A',
        method: 'GET',
      });
      telemetry.finish(first, {
        url: 'https://musicbrainz.org/ws/2/isrc/A',
        method: 'GET',
        status: 200,
        bytes: 1,
        latencyMs: 1,
        startedAt: telemetry.calls[0]?.startedAt ?? 0,
      });
      const before = clock.now();
      telemetry.begin({
        provider: 'musicbrainz',
        key: 'b',
        url: 'https://musicbrainz.org/ws/2/isrc/B',
        method: 'GET',
      });
      expect(clock.now()).toBe(before);
      expect(telemetry.rateLimitViolations).toBe(1);
    } finally {
      clock.restore();
    }
  });

  it('keeps a per-case latency total that ignores concurrency', () => {
    const { clock, tracker: telemetry } = tracker();
    try {
      const base = clock.now();
      for (const key of ['a', 'b', 'c']) {
        const ticket = telemetry.begin({
          provider: 'apple',
          key,
          url: `https://itunes.apple.com/lookup?isrc=${key}`,
          method: 'GET',
        });
        telemetry.finish(ticket, {
          url: `https://itunes.apple.com/lookup?isrc=${key}`,
          method: 'GET',
          status: 200,
          bytes: 1,
          latencyMs: 100,
          startedAt: base,
        });
      }
      expect(telemetry.callDepthProxy()).toBe(1);
      expect(telemetry.waitsByProvider()).toEqual({});
    } finally {
      clock.restore();
    }
  });
});
