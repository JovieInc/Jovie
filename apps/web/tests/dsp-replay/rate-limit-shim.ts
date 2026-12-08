/**
 * Virtual provider limiter (harness spec §7.2, "Server → Redis" row).
 *
 * The deployed MusicBrainz client enforces 1 request/second through a
 * distributed limiter and *rejects* anything inside the window. Replay cannot
 * let that rejection happen, or every multi-call resolve would end in a
 * simulated 429 that production only exhibits under contention. So the harness
 * replaces that one limiter with an admission gate that spends the window in
 * virtual time instead of failing, and records the wait for D10.
 */

import type { Determinism } from './determinism';

export interface VirtualLimiterConfig {
  readonly calls: number;
  readonly windowMs: number;
}

export interface VirtualLimiterHandle {
  readonly waits: number;
  readonly waitMs: number;
  restore(): void;
}

interface LimitResult {
  success: boolean;
  limit: number;
  remaining: number;
  reset: Date;
}

/** The limiter's grant method, which replay substitutes. */
type LimiterHolder = {
  limit: (identifier: string) => Promise<LimitResult>;
};

export function installVirtualMusicBrainzLimiter(
  clock: Determinism,
  config: VirtualLimiterConfig = { calls: 1, windowMs: 1_000 }
): Promise<VirtualLimiterHandle> {
  return (async () => {
    const { musicBrainzLookupLimiter } = await import('@/lib/rate-limit');
    const holder = musicBrainzLookupLimiter as LimiterHolder;
    const original = holder.limit;
    let lastGranted: number | null = null;
    let waits = 0;
    let waitMs = 0;
    const pace = Math.ceil(config.windowMs / config.calls) + 1;

    holder.limit = async (_identifier: string): Promise<LimitResult> => {
      const now = clock.now();
      if (lastGranted !== null && now < lastGranted + pace) {
        const wait = lastGranted + pace - now;
        clock.advance(wait);
        waits += 1;
        waitMs += wait;
      }
      lastGranted = clock.now();
      return {
        success: true,
        limit: config.calls,
        remaining: 0,
        reset: new Date(lastGranted + config.windowMs),
      };
    };

    return {
      get waits() {
        return waits;
      },
      get waitMs() {
        return waitMs;
      },
      restore() {
        holder.limit = original;
      },
    };
  })();
}
