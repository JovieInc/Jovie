// @vitest-environment node
/**
 * Drives the real smart link engine (input parsing, then the in-house
 * resolution ladder with its default provider sources) over every eval case.
 * Started by scripts/smart-link-eval/run.mjs; writes raw observations to JSON
 * and leaves scoring to run.mjs (JOV-16519).
 *
 * Only infrastructure is replaced: the Redis-backed MusicBrainz limiter, the
 * circuit breaker, logging and error reporting. Spotify has no credentials
 * here (Web API only), so its client reports unavailable, as in production
 * when Spotify is down. Provider data comes from fetch: replayed offline,
 * real (and cached) with --live.
 */

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { expect, it, vi } from 'vitest';
import { deezerFeedAllowed } from '../../apps/web/lib/music-resolver/parity/permissions';
import {
  deezerRefusalDetail,
  isDeezerQuota,
  isProviderRefusal,
  MAX_REFUSAL_ATTEMPTS,
  paceHost,
  retryDelayMs,
} from './provider-retry.mjs';
import { minimizeResponse, providerForHost, replayKey } from './replay.mjs';

vi.mock('server-only', () => ({}));
vi.mock('@sentry/nextjs', () => ({
  addBreadcrumb: () => undefined,
  captureException: () => undefined,
  captureMessage: () => undefined,
  withScope: () => undefined,
}));
vi.mock('@/lib/error-tracking', () => ({
  captureError: () => undefined,
  captureWarning: () => undefined,
}));
vi.mock('@/lib/utils/logger', () => ({
  logger: {
    debug: () => undefined,
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
  },
}));
vi.mock('@/lib/spotify/client', () => ({
  isSpotifyAvailable: () => false,
  spotifyClient: {
    requestJson: async () => {
      throw new Error('Spotify unavailable: no Web API credentials');
    },
  },
}));
vi.mock('@/lib/rate-limit', () => ({
  musicBrainzLookupLimiter: {
    limit: async () => ({
      success: true,
      limit: 1,
      remaining: 1,
      reset: new Date(),
    }),
  },
}));
vi.mock('@/lib/dsp-enrichment/circuit-breakers', () => ({
  musicBrainzCircuitBreaker: {
    execute: (fn: () => Promise<unknown>) => fn(),
    getState: () => 'CLOSED',
    getStats: () => ({ state: 'CLOSED' }),
  },
}));

interface EvalCase {
  readonly id: string;
  readonly input: string;
}

/** The slice of the engine's exports the harness calls. */
interface Engine {
  parseLinkQuery(
    raw: string
  ):
    | { kind: 'invalid'; code: string }
    | { kind: 'artist'; source: string }
    | { kind: 'album'; source: 'upc'; upc: string }
    | { kind: 'album'; source: 'url'; url: string }
    | { kind: 'track'; source: 'text'; query: string }
    | { kind: 'track'; source: 'isrc'; isrc: string }
    | { kind: 'track'; source: 'url'; url: string };
  resolveSmartLinkCreation(
    input:
      | { source: 'isrc'; isrc: string }
      | { source: 'track_url'; url: string }
  ): Promise<
    | {
        status: 'resolved';
        title: string | null;
        artist: string | null;
        isrc: string | null;
        providers: readonly { key: string; url: string }[];
        provenance: Readonly<Record<string, string>>;
      }
    | { status: 'choices'; candidates: readonly unknown[] }
    | { status: 'not_found' | 'upstream_failure' }
  >;
}

interface RecordedResponse {
  readonly status: number;
  readonly body: unknown;
  readonly origin?: string;
}

const mode = process.env.SMART_LINK_EVAL_MODE === 'live' ? 'live' : 'offline';
const casesPath = process.env.SMART_LINK_EVAL_CASES ?? '';
const recordingsPath = process.env.SMART_LINK_EVAL_RECORDINGS ?? '';
const outPath = process.env.SMART_LINK_EVAL_OUT ?? '';
const recordOut = process.env.SMART_LINK_EVAL_RECORD_OUT ?? '';
const cacheDir = process.env.SMART_LINK_EVAL_CACHE ?? '';
const scenarios = (process.env.SMART_LINK_EVAL_SCENARIOS ?? 'base')
  .split(',')
  .filter(Boolean);

const PROVIDER_USER_AGENT = 'Jovie/1.0.0 (https://jov.ie)';

const realFetch = globalThis.fetch;
const realSetTimeout = globalThis.setTimeout;
const captured: Record<string, RecordedResponse> = {};
const misses = new Set<string>();
let caseRequests = new Set<string>();

function readJson<T>(file: string, fallback: T): T {
  if (!file || !fs.existsSync(file)) return fallback;
  return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
}

const recordings =
  readJson<{
    responses?: Record<string, RecordedResponse>;
  }>(recordingsPath, {}).responses ?? {};

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body ?? {}), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function withProviderIdentity(init?: RequestInit): RequestInit {
  const headers = new Headers(init?.headers);
  if (!headers.has('accept')) headers.set('accept', 'application/json');
  if (!headers.has('user-agent')) {
    headers.set('user-agent', PROVIDER_USER_AGENT);
  }
  return { ...init, headers };
}

async function liveFetch(url: URL, init?: RequestInit): Promise<Response> {
  if (url.hostname === 'api.deezer.com' && !deezerFeedAllowed())
    throw new Error('Deezer eval not checked');
  const key = replayKey(url.href, init?.method ?? 'GET');
  const cacheFile = cacheDir
    ? path.join(
        cacheDir,
        `${createHash('sha256').update(key).digest('hex')}.json`
      )
    : '';
  let entry: RecordedResponse | null = cacheFile
    ? readJson<RecordedResponse | null>(cacheFile, null)
    : null;
  // A cached throttle is not an answer. Ask again.
  if (entry && isProviderRefusal(entry.status)) entry = null;
  if (!entry) {
    for (let attempt = 1; attempt <= MAX_REFUSAL_ATTEMPTS; attempt += 1) {
      await paceHost(url.hostname);
      const response = await realFetch(url, withProviderIdentity(init));
      const text = await response.text();
      let body: unknown = null;
      try {
        body = text ? JSON.parse(text) : null;
      } catch {
        body = null;
      }
      // Code 4 is the quota (HTTP 200). A 403 is an edge block. Neither is
      // an answer, and the raw body is logged before the minimizer can hide it.
      if (
        url.hostname === 'api.deezer.com' &&
        (response.status === 403 || isDeezerQuota(body))
      ) {
        console.error(
          deezerRefusalDetail(url.href, response.status, response.headers, text)
        );
        if (attempt === MAX_REFUSAL_ATTEMPTS) {
          throw new Error(`${url.href}: provider kept refusing (429/503)`);
        }
        const delay = retryDelayMs(
          attempt,
          response.headers.get('retry-after')
        );
        await new Promise(done => realSetTimeout(done, delay));
        continue;
      }
      if (isProviderRefusal(response.status)) {
        if (attempt === MAX_REFUSAL_ATTEMPTS) {
          throw new Error(`${url.href}: provider kept refusing (429/503)`);
        }
        const delay = retryDelayMs(
          attempt,
          response.headers.get('retry-after')
        );
        await new Promise(done => realSetTimeout(done, delay));
        continue;
      }
      entry = { status: response.status, body };
      if (cacheFile) {
        fs.mkdirSync(cacheDir, { recursive: true });
        fs.writeFileSync(cacheFile, JSON.stringify(entry));
      }
      break;
    }
  }
  if (!entry || isProviderRefusal(entry.status)) {
    throw new Error(`${url.href}: provider kept refusing (429/503)`);
  }
  const minimized = minimizeResponse(url.href, entry.body);
  if (minimized !== null) {
    captured[key] = {
      status: entry.status,
      body: minimized,
      origin: `live:${new Date().toISOString().slice(0, 10)}`,
    };
  }
  return jsonResponse(entry.status, entry.body);
}

function installFetch(down: string | null) {
  globalThis.fetch = (async (
    input: RequestInfo | URL,
    init?: RequestInit
  ): Promise<Response> => {
    const url = new URL(
      typeof input === 'string' || input instanceof URL ? input : input.url
    );
    const provider = providerForHost(url.hostname);
    caseRequests.add(replayKey(url.href, init?.method ?? 'GET'));
    if (down && provider === down) {
      throw new TypeError(`fetch failed (simulated ${down} outage)`);
    }
    if (mode === 'live') return liveFetch(url, init);
    const key = replayKey(url.href, init?.method ?? 'GET');
    const recorded = recordings[key];
    if (!recorded) {
      misses.add(key);
      return jsonResponse(404, {});
    }
    return jsonResponse(recorded.status, recorded.body);
  }) as typeof fetch;
}

// Offline replay has no real waits: provider retry backoff (0.2-5 s) runs at
// once. Request timeouts (8-10 s) keep their real timers.
function installClock() {
  if (mode !== 'offline') return;
  globalThis.setTimeout = ((
    handler: (...args: unknown[]) => void,
    delay?: number,
    ...args: unknown[]
  ) =>
    realSetTimeout(
      handler,
      typeof delay === 'number' && delay >= 200 && delay <= 5_000 ? 0 : delay,
      ...args
    )) as typeof setTimeout;
}

// Live recording spaces real provider calls (iTunes 3.1 s, MusicBrainz 1.1 s),
// so a full corpus outlasts the offline 10-minute budget; offline keeps it.
const LIVE_RECORD_TIMEOUT_MS = mode === 'live' ? 45 * 60_000 : undefined;

it(
  'runs every smart link eval case through the engine',
  async () => {
    // Specifiers held in a variable: Vitest resolves the `@/` alias at run time,
    // while scripts/tsconfig.json (nodenext, no web paths) does not follow them.
    const engine = (specifier: string): Promise<Engine> => import(specifier);
    const { parseLinkQuery } = await engine('@/lib/smart-link-mvp/parse-input');
    const { resolveSmartLinkCreation } = await engine(
      '@/lib/music-resolver/smart-link'
    );
    const cases = readJson<{ cases: EvalCase[] }>(casesPath, {
      cases: [],
    }).cases;
    expect(cases.length).toBeGreaterThan(0);
    installClock();
    const results: unknown[] = [];
    for (const scenario of scenarios) {
      installFetch(scenario === 'base' ? null : scenario);
      for (const testCase of cases) {
        caseRequests = new Set<string>();
        const started = performance.now();
        const parsed = parseLinkQuery(testCase.input);
        let outcome: Record<string, unknown> = { status: 'unparsed' };
        if (parsed.kind === 'track' && parsed.source !== 'text') {
          try {
            const resolved = await resolveSmartLinkCreation(
              parsed.source === 'isrc'
                ? { source: 'isrc', isrc: parsed.isrc }
                : { source: 'track_url', url: parsed.url }
            );
            outcome =
              resolved.status === 'resolved'
                ? {
                    status: 'resolved',
                    title: resolved.title,
                    artist: resolved.artist,
                    isrc: resolved.isrc,
                    providers: resolved.providers,
                    provenance: resolved.provenance,
                  }
                : resolved.status === 'choices'
                  ? {
                      status: 'choices',
                      candidates: resolved.candidates.length,
                    }
                  : { status: resolved.status };
          } catch (error) {
            outcome = {
              status: 'threw',
              error: error instanceof Error ? error.message : String(error),
            };
          }
        }
        results.push({
          caseId: testCase.id,
          scenario,
          parsed:
            parsed.kind === 'invalid'
              ? { kind: 'invalid', code: parsed.code }
              : { kind: parsed.kind, source: parsed.source },
          ...outcome,
          ms: Math.round((performance.now() - started) * 100) / 100,
          requests: [...caseRequests].sort(),
        });
      }
    }
    globalThis.fetch = realFetch;
    globalThis.setTimeout = realSetTimeout;
    fs.writeFileSync(
      outPath,
      JSON.stringify({ mode, results, misses: [...misses].sort() })
    );
    if (recordOut) {
      fs.writeFileSync(recordOut, JSON.stringify({ responses: captured }));
    }
  },
  LIVE_RECORD_TIMEOUT_MS
);
