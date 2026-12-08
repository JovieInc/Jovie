/**
 * Replay telemetry: provider calls, budgets, coalescing and hygiene counters
 * (harness spec §9.1 pillars C and D).
 *
 * Budgets are enforced by *waiting in virtual time*, never by sleeping and
 * never by dropping a call: a resolve that needs five MusicBrainz requests
 * must show that cost in simulated latency (C2), not hide it behind a silent
 * 429. `budgetWaits` is therefore the signal, and `rateLimitViolations` counts
 * calls that bypassed enforcement entirely.
 */

import type { Determinism } from './determinism';

export interface ProviderBudget {
  readonly calls: number;
  readonly windowMs: number;
}

/** Published provider budgets, at or below the documented limits. */
export const DEFAULT_PROVIDER_BUDGETS: Readonly<
  Record<string, ProviderBudget>
> = Object.freeze({
  musicbrainz: { calls: 1, windowMs: 1_000 },
  apple: { calls: 80, windowMs: 60_000 },
  deezer: { calls: 50, windowMs: 5_000 },
  spotify: { calls: 30, windowMs: 1_000 },
});

export interface ProviderCallRecord {
  readonly provider: string;
  readonly key: string;
  readonly url: string;
  readonly method: string;
  /** Virtual instant the request was issued. */
  readonly startedAt: number;
  /** Virtual instant the response was delivered. */
  finishedAt: number;
  readonly latencyMs: number;
  readonly status: number;
  readonly bytes: number;
  readonly budgetWaitMs: number;
  readonly duplicateInFlight: boolean;
}

export interface ReplayTrackerOptions {
  readonly clock: Determinism;
  readonly budgets?: Readonly<Record<string, ProviderBudget>>;
  /** Off only to measure how many calls *would* have violated a budget. */
  readonly enforceBudgets?: boolean;
}

export interface CallTicket {
  readonly provider: string;
  readonly key: string;
  readonly budgetWaitMs: number;
  readonly duplicateInFlight: boolean;
}

export class ReplayTracker {
  private readonly clock: Determinism;
  private readonly budgets: Readonly<Record<string, ProviderBudget>>;
  private readonly enforceBudgets: boolean;
  private readonly admitted = new Map<string, number[]>();
  private readonly inFlight = new Map<string, number>();
  private readonly records: ProviderCallRecord[] = [];
  private cacheHits = 0;
  private budgetWaitMs = 0;
  private violations = 0;
  private readonly waitByProvider = new Map<string, number>();

  constructor(options: ReplayTrackerOptions) {
    this.clock = options.clock;
    this.budgets = options.budgets ?? DEFAULT_PROVIDER_BUDGETS;
    this.enforceBudgets = options.enforceBudgets ?? true;
  }

  /** Admit a request: enforce the provider budget, then mark it in flight. */
  begin(input: {
    readonly provider: string;
    readonly key: string;
    readonly url: string;
    readonly method: string;
  }): CallTicket {
    const budget = this.budgets[input.provider];
    let budgetWaitMs = 0;
    if (budget) {
      const now = this.clock.now();
      const windowStart = now - budget.windowMs;
      const times = (this.admitted.get(input.provider) ?? []).filter(
        stamp => stamp > windowStart
      );
      if (times.length >= budget.calls) {
        const earliest = times[times.length - budget.calls] ?? now;
        const target = earliest + budget.windowMs + 1;
        if (target > now) {
          budgetWaitMs = target - now;
          if (this.enforceBudgets) {
            this.clock.advance(budgetWaitMs);
            this.budgetWaitMs += budgetWaitMs;
            this.waitByProvider.set(
              input.provider,
              (this.waitByProvider.get(input.provider) ?? 0) + budgetWaitMs
            );
          }
          times.length = 0;
        }
        if (!this.enforceBudgets && budgetWaitMs > 0) this.violations += 1;
      }
      times.push(this.clock.now());
      this.admitted.set(input.provider, times);
    }
    const duplicateInFlight = (this.inFlight.get(input.key) ?? 0) > 0;
    this.inFlight.set(input.key, (this.inFlight.get(input.key) ?? 0) + 1);
    return {
      provider: input.provider,
      key: input.key,
      budgetWaitMs,
      duplicateInFlight,
    };
  }

  /** Close a ticket with its response; returns the recorded call. */
  finish(
    ticket: CallTicket,
    input: {
      readonly url: string;
      readonly method: string;
      readonly status: number;
      readonly bytes: number;
      readonly latencyMs: number;
      readonly startedAt: number;
    }
  ): ProviderCallRecord {
    const remaining = (this.inFlight.get(ticket.key) ?? 1) - 1;
    if (remaining <= 0) this.inFlight.delete(ticket.key);
    else this.inFlight.set(ticket.key, remaining);
    const record: ProviderCallRecord = {
      provider: ticket.provider,
      key: ticket.key,
      url: input.url,
      method: input.method,
      startedAt: input.startedAt,
      finishedAt: input.startedAt + input.latencyMs,
      latencyMs: input.latencyMs,
      status: input.status,
      bytes: input.bytes,
      budgetWaitMs: ticket.budgetWaitMs,
      duplicateInFlight: ticket.duplicateInFlight,
    };
    this.records.push(record);
    return record;
  }

  recordCacheHit(): void {
    this.cacheHits += 1;
  }

  get calls(): readonly ProviderCallRecord[] {
    return this.records;
  }

  get callCount(): number {
    return this.records.length;
  }

  get cacheHitCount(): number {
    return this.cacheHits;
  }

  get budgetWaitTotalMs(): number {
    return this.budgetWaitMs;
  }

  get coalescedCallCount(): number {
    return this.records.filter(record => record.duplicateInFlight).length;
  }

  /**
   * A violation is a call issued while its provider budget was already spent
   * and enforcement was off, i.e. one we know we should not have sent.
   */
  get rateLimitViolations(): number {
    return this.violations;
  }

  callsByProvider(): Record<string, number> {
    const counts: Record<string, number> = {};
    for (const record of this.records) {
      counts[record.provider] = (counts[record.provider] ?? 0) + 1;
    }
    return counts;
  }

  waitsByProvider(): Record<string, number> {
    return Object.fromEntries([...this.waitByProvider.entries()].sort());
  }

  responseBytes(): number {
    return this.records.reduce((total, record) => total + record.bytes, 0);
  }

  /**
   * Diagnostic depth: the longest run of calls where each starts after the
   * previous one finished. Independent chains also satisfy that ordering, so
   * this over-counts and is reported per case, never scored as C4.
   */
  callDepthProxy(): number {
    const ordered = [...this.records].sort(
      (a, b) => a.startedAt - b.startedAt || a.finishedAt - b.finishedAt
    );
    const depth = new Map<ProviderCallRecord, number>();
    let deepest = 0;
    for (const call of ordered) {
      let parentDepth = 0;
      for (const candidate of ordered) {
        if (candidate === call) continue;
        if (candidate.finishedAt <= call.startedAt) {
          parentDepth = Math.max(parentDepth, depth.get(candidate) ?? 1);
        }
      }
      const value = parentDepth + 1;
      depth.set(call, value);
      if (value > deepest) deepest = value;
    }
    return deepest;
  }
}
