/**
 * Fail-closed replay of `globalThis.fetch` (harness spec §7.2, §7.5).
 *
 * Installed around a run, the shim answers every outbound request from the
 * cassette store, advances the virtual clock by that request's simulated
 * latency, and records the call. A request without a cassette throws
 * `DspReplayMissError` — a run never silently degrades into live traffic or
 * into an unstubbed 200.
 */

import {
  type CassetteStore,
  cassetteBytes,
  type DspCassette,
} from './cassette';
import { cassetteKey, providerForUrl } from './cassette-key';
import type { Determinism } from './determinism';
import { type LatencyProfile, profileForUrl, sampleLatencyMs } from './latency';
import { installNetworkGuard, type NetworkGuard } from './network-guard';
import { type ReplayTracker } from './tracker';

export class DspReplayMissError extends Error {
  readonly code = 'DSP_CASSETTE_MISS' as const;
  constructor(
    readonly descriptor: {
      readonly method: string;
      readonly url: string;
      readonly key: string;
      readonly provider: string;
    }
  ) {
    super(
      `No cassette for ${descriptor.method} ${descriptor.url} (${descriptor.key}). Record it deliberately; replay never falls back to the network.`
    );
    this.name = 'DspReplayMissError';
  }
}

export interface DspReplayMiss {
  readonly method: string;
  readonly url: string;
  readonly key: string;
  readonly provider: string;
}

export type ReplayFailure =
  | '429'
  | '500'
  | '503'
  | 'timeout'
  | 'malformed'
  | 'empty'
  | 'html';

export interface ReplayMutation {
  readonly provider: string;
  readonly failure: ReplayFailure;
}

export class DspReplayTimeoutError extends Error {
  readonly code = 'DSP_SIMULATED_TIMEOUT' as const;
  constructor(readonly provider: string) {
    super(`Simulated ${provider} timeout`);
    this.name = 'TimeoutError';
  }
}

function mutatedResponse(provider: string, failure: ReplayFailure): Response {
  const headers = new Headers({ 'content-type': 'application/json' });
  switch (failure) {
    case '429':
      return new Response(
        JSON.stringify({
          error: { code: 'RATE_LIMITED', message: 'simulated 429' },
        }),
        { status: 429, headers }
      );
    case '500':
      return new Response(
        JSON.stringify({
          error: { code: 'SERVER_ERROR', message: 'simulated 500' },
        }),
        { status: 500, headers }
      );
    case '503':
      return new Response(
        JSON.stringify({
          error: { code: 'UNAVAILABLE', message: 'simulated 503' },
        }),
        { status: 503, headers }
      );
    case 'html':
      return new Response('<html><body>Rate limited</body></html>', {
        status: 200,
        headers: new Headers({ 'content-type': 'text/html' }),
      });
    case 'malformed':
      return new Response('{"results":', { status: 200, headers });
    case 'empty':
      return new Response('', { status: 200, headers });
    case 'timeout':
      throw new DspReplayTimeoutError(provider);
  }
}

function mutationBytes(failure: ReplayFailure): number {
  switch (failure) {
    case '429':
      return 64;
    case '500':
      return 62;
    case '503':
      return 66;
    case 'html':
      return 42;
    case 'malformed':
      return 11;
    case 'empty':
      return 0;
    case 'timeout':
      return 0;
  }
}

export interface DspReplayOptions {
  readonly cassettes: CassetteStore;
  readonly clock: Determinism;
  readonly tracker: ReplayTracker;
  /** Per-run latency overrides, keyed by provider. */
  readonly latency?: Readonly<Record<string, LatencyProfile>>;
  /** Disable simulated latency (still deterministic; every call is instant). */
  readonly simulateLatency?: boolean;
  /** Also block sockets/DNS/http clients while installed. Default true. */
  readonly guardNetwork?: boolean;
  /**
   * Partial-outage simulation: a provider fails for every call in the case.
   * Generated from a healthy cassette, never recorded (spec §8.3).
   */
  readonly mutations?: readonly ReplayMutation[];
}

export interface DspReplay {
  readonly misses: readonly DspReplayMiss[];
  readonly matchedCount: number;
  readonly network: NetworkGuard | null;
  restore(): void;
}

function requestBodyText(body: unknown): string | undefined {
  if (body === undefined || body === null) return undefined;
  if (typeof body === 'string') return body;
  if (body instanceof Uint8Array) return Buffer.from(body).toString('utf8');
  if (body instanceof URLSearchParams) return body.toString();
  return undefined;
}

function describeRequest(
  input: unknown,
  init: unknown
): {
  readonly url: string;
  readonly method: string;
  readonly body?: string;
} {
  const initRecord =
    init && typeof init === 'object' ? (init as Record<string, unknown>) : {};
  if (typeof input === 'string' || input instanceof URL) {
    return {
      url: String(input),
      method: String(initRecord.method ?? 'GET').toUpperCase(),
      body: requestBodyText(initRecord.body),
    };
  }
  if (input && typeof input === 'object') {
    const candidate = input as {
      url?: unknown;
      method?: unknown;
      body?: unknown;
    };
    if (typeof candidate.url === 'string') {
      return {
        url: candidate.url,
        method: String(
          candidate.method ?? initRecord.method ?? 'GET'
        ).toUpperCase(),
        body: undefined,
      };
    }
  }
  throw new TypeError('Replay fetch: unsupported request input');
}

function buildResponse(cassette: DspCassette): Response {
  const encoding = cassette.response.body_encoding;
  const body =
    encoding === 'json'
      ? JSON.stringify(cassette.response.body ?? null)
      : String(cassette.response.body ?? '');
  const headers = new Headers(cassette.response.headers ?? {});
  if (!headers.has('content-type')) {
    headers.set(
      'content-type',
      encoding === 'json' ? 'application/json' : 'text/plain; charset=utf-8'
    );
  }
  if (cassette.response.status === 204) {
    return new Response(null, { status: 204, headers });
  }
  return new Response(body, {
    status: cassette.response.status,
    headers,
  });
}

export function installDspReplay(options: DspReplayOptions): DspReplay {
  const { cassettes, clock, tracker } = options;
  const realFetch = globalThis.fetch;
  const misses: DspReplayMiss[] = [];
  let matchedCount = 0;
  const simulateLatency = options.simulateLatency ?? true;
  const network = options.guardNetwork === false ? null : installNetworkGuard();

  const replayFetch = (async (input: unknown, init?: unknown) => {
    const request = describeRequest(input, init);
    const key = cassetteKey({
      url: request.url,
      method: request.method,
      body: request.body,
    });
    const provider = providerForUrl(request.url);
    const mutation = options.mutations?.find(
      candidate => candidate.provider === provider
    );
    if (mutation) {
      const startedAt = clock.now();
      const ticket = tracker.begin({
        provider,
        key,
        url: request.url,
        method: request.method,
      });
      const latencyMs = simulateLatency
        ? sampleLatencyMs(key, profileForUrl(request.url, options.latency))
        : 0;
      await Promise.resolve();
      clock.advanceTo(startedAt + latencyMs);
      matchedCount += 1;
      tracker.finish(ticket, {
        url: request.url,
        method: request.method,
        status:
          mutation.failure === 'timeout'
            ? 599
            : Number(mutation.failure) || 200,
        bytes: mutationBytes(mutation.failure),
        latencyMs,
        startedAt,
      });
      return mutatedResponse(provider, mutation.failure);
    }
    const cassette = cassettes.get(key);
    if (!cassette) {
      const miss: DspReplayMiss = {
        method: request.method,
        url: request.url,
        key,
        provider,
      };
      misses.push(miss);
      throw new DspReplayMissError(miss);
    }
    const startedAt = clock.now();
    const ticket = tracker.begin({
      provider,
      key,
      url: request.url,
      method: request.method,
    });
    const profile =
      cassette.latency !== undefined
        ? {
            p50_ms: cassette.latency.p50_ms,
            p95_ms: cassette.latency.p95_ms,
            model: 'lognormal' as const,
          }
        : profileForUrl(request.url, options.latency);
    const latencyMs = simulateLatency ? sampleLatencyMs(key, profile) : 0;
    // One microtask so every call issued in the same tick keeps the same
    // virtual start instant: a concurrent fan-out is one wave, and only a call
    // that depends on a response starts in the next one.
    await Promise.resolve();
    clock.advanceTo(startedAt + latencyMs);
    matchedCount += 1;
    tracker.finish(ticket, {
      url: request.url,
      method: request.method,
      status: cassette.response.status,
      bytes: cassetteBytes(cassette),
      latencyMs,
      startedAt,
    });
    return buildResponse(cassette);
  }) as unknown as typeof fetch;

  globalThis.fetch = replayFetch;

  return {
    misses,
    get matchedCount() {
      return matchedCount;
    },
    network,
    restore() {
      globalThis.fetch = realFetch;
      network?.restore();
    },
  };
}

export interface ZeroNetworkProbe {
  readonly ok: boolean;
  readonly surfaces: readonly string[];
  readonly failures: readonly string[];
}

/**
 * Proves the guard is real before a run spends time on cases: a raw socket, a
 * TLS connect and a DNS lookup must each fail. Uses only loopback and a
 * reserved `.invalid` name so a broken guard still cannot reach a provider.
 */
export async function probeNetworkGuard(
  replay: Pick<DspReplay, 'network'>
): Promise<ZeroNetworkProbe> {
  const failures: string[] = [];
  const net = await import('node:net');
  const dns = await import('node:dns');
  const tls = await import('node:tls');

  const socket = new net.Socket();
  try {
    socket.connect(9, '127.0.0.1');
    failures.push('net.Socket#connect was not blocked');
  } catch {
    // Expected.
  } finally {
    socket.destroy();
  }

  try {
    tls.connect({ host: '127.0.0.1', port: 9 });
    failures.push('tls.connect was not blocked');
  } catch {
    // Expected.
  }

  try {
    await new Promise<void>((resolve, reject) => {
      try {
        dns.lookup('127.0.0.1', () => resolve());
      } catch (error) {
        reject(error);
      }
    });
    failures.push('dns.lookup was not blocked');
  } catch {
    // Expected.
  }

  return {
    ok: failures.length === 0,
    surfaces: replay.network?.surfaces ?? [],
    failures,
  };
}
