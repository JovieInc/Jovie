/**
 * Corpus runner: one deterministic pass over a corpus, producing observations,
 * a manifest and the scorecard (harness spec §7.2, §8, §9).
 *
 * Each case runs against its own cassette store and tracker under one shared
 * virtual clock, with the network guard installed for the whole case. The run
 * is a pure function of (corpus manifest, seed, latency model, harness
 * version): the report hash of two identical runs must match.
 */

import { createHash } from 'node:crypto';

import { createCassetteStore, type DspCassette } from './cassette';
import type { EntityLabel, LoadedCase, LoadedCorpus } from './corpus';
import { type Determinism, installDeterminism } from './determinism';
import {
  type DspReplayMiss,
  installDspReplay,
  type ReplayMutation,
} from './fetch-shim';
import { installVirtualMusicBrainzLimiter } from './rate-limit-shim';
import {
  type CaseObservation,
  computeScorecard,
  normalizeLabel,
  type ObservedEntity,
  type ObservedStatus,
  outcomeAcceptable,
  renderMarkdown,
  type Scorecard,
} from './scorecard';
import { ReplayTracker } from './tracker';

export const HARNESS_VERSION = '1.0.0-phase2a';

export interface ResolveInput {
  readonly kind: 'artist' | 'track' | 'album';
  readonly input: string;
  readonly artist?: string;
  readonly territory?: string;
}

export interface ResolveOutcome {
  readonly status: ObservedStatus;
  readonly entity: ObservedEntity;
  readonly links: readonly string[];
  readonly contractOk: boolean;
  readonly contractError?: string;
}

export type ResolveSeam = (input: ResolveInput) => Promise<ResolveOutcome>;

export interface CorpusRunOptions {
  readonly corpus: LoadedCorpus;
  /** Defaults to the corpus manifest seed. */
  readonly seed?: string;
  readonly simulateLatency?: boolean;
  readonly enforceBudgets?: boolean;
  readonly cliColdStartP95Ms?: number;
  readonly targetMonthlyVolume?: number;
  readonly baseline?: Scorecard;
  /** Override the resolver (tests use this; the default runs the real ladder). */
  readonly resolve?: ResolveSeam;
}

export interface RunManifest {
  readonly schema: 'dsp-replay-run/1';
  readonly harness_version: string;
  readonly git_sha: string | null;
  readonly corpus: {
    readonly id: string;
    readonly version: number;
    readonly root: string;
    readonly cases: number;
    readonly cassettes: number;
    readonly manifest_sha256: string;
  };
  readonly seed: string;
  readonly latency_model: 'lognormal';
  readonly simulate_latency: boolean;
  readonly clock_start_ms: number;
  readonly deterministic_hash: string;
}

export interface CorpusRun {
  readonly observations: readonly CaseObservation[];
  readonly misses: readonly DspReplayMiss[];
  readonly blockedNetworkCalls: number;
  readonly scorecard: Scorecard;
  readonly manifest: RunManifest;
  readonly reportHash: string;
  readonly markdown: string;
}

interface PipelineModules {
  readonly musicResolveQuery: (input: ResolveInput) => unknown;
  readonly resolveInHouse: (query: unknown) => Promise<unknown>;
  readonly createDefaultInHouseSources: () => unknown;
  readonly projectPublicMusic: (resolution: unknown) => Record<string, unknown>;
}

/**
 * Synthetic Spotify credentials. The client-credentials flow needs a 32-hex id
 * and secret to run at all; replay answers the token request from a cassette,
 * so these values never leave the machine and are not secrets.
 */
function ensureSyntheticSpotifyCredentials(): void {
  if (!process.env.SPOTIFY_CLIENT_ID) {
    process.env.SPOTIFY_CLIENT_ID = '0'.repeat(32);
  }
  if (!process.env.SPOTIFY_CLIENT_SECRET) {
    process.env.SPOTIFY_CLIENT_SECRET = '1'.repeat(32);
  }
}

async function resetProviderTokenCache(): Promise<void> {
  try {
    const { spotifyClient } = await import('@/lib/spotify/client');
    for (const method of ['invalidateToken', 'clearTokenCache'] as const) {
      const fn = Reflect.get(spotifyClient, method);
      if (typeof fn === 'function') Reflect.apply(fn, spotifyClient, []);
    }
  } catch {
    // A missing client only costs one extra cassette hit.
  }
}

async function resetProviderCaches(): Promise<void> {
  const { resetProviderCachesForTests } = await import(
    '@/lib/music-resolver/provider-read'
  );
  resetProviderCachesForTests();
}

async function loadPipeline(): Promise<PipelineModules> {
  const [publicRead, inHouse, sources, projection] = await Promise.all([
    import('@/lib/music-resolver/public-read'),
    import('@/lib/music-resolver/in-house'),
    import('@/lib/music-resolver/in-house-sources'),
    import('@/lib/music-resolver/public-projection'),
  ]);
  return {
    musicResolveQuery: input =>
      publicRead.musicResolveQuery(
        input as Parameters<typeof publicRead.musicResolveQuery>[0]
      ),
    resolveInHouse: query =>
      inHouse.resolveInHouse(
        query as Parameters<typeof inHouse.resolveInHouse>[0]
      ),
    createDefaultInHouseSources: () => sources.createDefaultInHouseSources(),
    projectPublicMusic: resolution =>
      projection.projectPublicMusic(
        resolution as Parameters<typeof projection.projectPublicMusic>[0]
      ),
  };
}

function entityFrom(
  value: Record<string, unknown> | null | undefined
): ObservedEntity {
  const text = (field: unknown): string | null =>
    typeof field === 'string' && field.trim() ? field.trim() : null;
  return {
    title: text(value?.title),
    artist: text(value?.artist),
    isrc: text(value?.isrc),
    upc: text(value?.upc),
  };
}

/** The shipped read pipeline, minus the route, parity sampling and database. */
export function createDefaultResolveSeam(
  modules: PipelineModules
): ResolveSeam {
  return async input => {
    const query = modules.musicResolveQuery(input);
    if (!query) {
      return {
        status: 'invalid_input',
        entity: { title: null, artist: null, isrc: null, upc: null },
        links: [],
        contractOk: true,
      };
    }
    const resolution = (await modules.resolveInHouse(query)) as Record<
      string,
      unknown
    >;
    let projected: Record<string, unknown>;
    try {
      projected = modules.projectPublicMusic(resolution);
    } catch (error) {
      return {
        status:
          resolution.status === 'upstream_error'
            ? 'upstream_error'
            : 'contract_violation',
        entity: entityFrom(resolution),
        links: [],
        contractOk: false,
        contractError: error instanceof Error ? error.message : String(error),
      };
    }
    const status = projected.status as ResolveOutcome['status'];
    const links = Array.isArray(projected.links)
      ? (projected.links as { provider?: unknown }[])
          .map(link => (typeof link.provider === 'string' ? link.provider : ''))
          .filter(Boolean)
      : [];
    return {
      status,
      entity: entityFrom(projected),
      links,
      contractOk: true,
    };
  };
}

const ALL_PROVIDERS = ['spotify', 'apple', 'deezer', 'musicbrainz'] as const;

function mutationsFor(loaded: LoadedCase): ReplayMutation[] {
  const outage = loaded.doc.expect.outage;
  if (!outage) return [];
  const providers =
    outage.provider === 'all' ? ALL_PROVIDERS : [outage.provider];
  return providers.map(provider => ({
    provider,
    failure: outage.failure,
  }));
}

function isSilentFailure(
  observed: ResolveOutcome,
  expected: LoadedCase['doc']['expect']
): boolean {
  if (!expected.outage) return false;
  const acceptable = expected.outage.acceptable ?? [];
  if (outcomeAcceptable(observed.status, acceptable)) return false;
  // A success that quietly drops data, or a "no such track" while every
  // upstream is down, is the single most expensive outcome the harness finds.
  return observed.status === 'resolved' || observed.status === 'no_match';
}

function toCassettes(loaded: LoadedCase): DspCassette[] {
  return [...loaded.cassettes];
}

function sanitizeHashInput(run: {
  readonly observations: readonly CaseObservation[];
  readonly seed: string;
  readonly corpusId: string;
}): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        seed: run.seed,
        corpus: run.corpusId,
        cases: run.observations.map(observation => ({
          id: observation.id,
          stratum: observation.stratum,
          status: observation.observed.status,
          entity: observation.observed.entity,
          links: [...observation.observed.links].sort(),
          calls: observation.calls,
          providers: Object.fromEntries(
            Object.entries(observation.observed.providers).sort(([a], [b]) =>
              a.localeCompare(b)
            )
          ),
          latencyMs: observation.latencyMs,
          depth: observation.depth,
          bytes: observation.bytes,
          contractOk: observation.contractOk,
          silentFailure: observation.silentFailure,
        })),
        scorecard: {
          composite: null,
        },
      })
    )
    .digest('hex');
}

/** Labels are compared after the same normalization the scorecard uses. */
export function labelKey(label: EntityLabel): string {
  if (label.isrc)
    return `isrc:${label.isrc.replace(/[-\s]/g, '').toUpperCase()}`;
  if (label.upc)
    return `upc:${label.upc.replace(/\D/g, '').replace(/^0+/, '')}`;
  return `name:${normalizeLabel(label.title)}|${normalizeLabel(label.artist)}`;
}

/**
 * One deterministic pass. The clock, PRNG and identifiers are installed for
 * the whole run and restored afterwards; each case gets a fresh tracker and a
 * cassette store scoped to that case.
 */
export async function runCorpus(options: CorpusRunOptions): Promise<CorpusRun> {
  const { corpus } = options;
  const seed = options.seed ?? corpus.manifest.seed;
  const cases = corpus.cases;
  const clock: Determinism = installDeterminism({
    seed: `${corpus.manifest.id}:${seed}`,
  });
  ensureSyntheticSpotifyCredentials();
  // A cached provider token would make the second run of a process cheaper than
  // the first, and the report hash exists to catch exactly that.
  await resetProviderTokenCache();
  const modules = await loadPipeline();
  const resolve = options.resolve ?? createDefaultResolveSeam(modules);
  const limiter = options.resolve
    ? null
    : await installVirtualMusicBrainzLimiter(clock);

  const observations: CaseObservation[] = [];
  const misses: DspReplayMiss[] = [];
  let blockedNetworkCalls = 0;

  try {
    let previousCaseEnd = clock.now();
    for (const loaded of cases) {
      // Clearing one provider window keeps a case's budgets independent of the
      // case before it, so reordering or filtering the corpus cannot change a
      // single result.
      clock.advanceTo(previousCaseEnd + 1_001);
      await resetProviderCaches();
      const startedAt = clock.now();
      const tracker = new ReplayTracker({
        clock,
        ...(options.enforceBudgets === undefined
          ? {}
          : { enforceBudgets: options.enforceBudgets }),
      });
      const replay = installDspReplay({
        cassettes: createCassetteStore(toCassettes(loaded)),
        clock,
        tracker,
        ...(options.simulateLatency === undefined
          ? {}
          : { simulateLatency: options.simulateLatency }),
        mutations: mutationsFor(loaded),
      });
      let outcome: ResolveOutcome;
      try {
        outcome = await resolve(loaded.doc.input);
      } catch (error) {
        outcome = {
          status: 'upstream_error',
          entity: { title: null, artist: null, isrc: null, upc: null },
          links: [],
          contractOk: false,
          contractError: error instanceof Error ? error.message : String(error),
        };
      } finally {
        misses.push(...replay.misses);
        blockedNetworkCalls += replay.network?.blocked ?? 0;
        replay.restore();
      }
      const latencyMs = Math.max(0, clock.now() - startedAt);
      previousCaseEnd = clock.now();
      observations.push({
        id: loaded.doc.id,
        stratum: loaded.stratum,
        release: loaded.doc.release,
        kind: loaded.doc.input.kind,
        expect: loaded.doc.expect,
        observed: {
          status: outcome.status,
          entity: outcome.entity,
          links: outcome.links,
          providers: tracker.callsByProvider(),
        },
        contractOk: outcome.contractOk,
        calls: tracker.callCount,
        latencyMs,
        depth: tracker.callDepthProxy(),
        bytes: tracker.responseBytes(),
        silentFailure: isSilentFailure(outcome, loaded.doc.expect),
        cacheHit: false,
        budgetWaitMs: tracker.budgetWaitTotalMs,
        coalescedCalls: tracker.coalescedCallCount,
        rateLimitViolations: tracker.rateLimitViolations,
      });
    }

    const scorecard = computeScorecard(observations, {
      ...(options.cliColdStartP95Ms === undefined
        ? {}
        : { cliColdStartP95Ms: options.cliColdStartP95Ms }),
      ...(options.targetMonthlyVolume === undefined
        ? {}
        : { targetMonthlyVolume: options.targetMonthlyVolume }),
      ...(options.baseline ? { baseline: options.baseline } : {}),
    });

    const reportHash = sanitizeHashInput({
      observations,
      seed,
      corpusId: corpus.manifest.id,
    });
    const cassetteCount = cases.reduce(
      (total, loaded) => total + loaded.cassettes.length,
      0
    );
    const manifest: RunManifest = {
      schema: 'dsp-replay-run/1',
      harness_version: HARNESS_VERSION,
      git_sha: process.env.GIT_SHA ?? null,
      corpus: {
        id: corpus.manifest.id,
        version: corpus.manifest.version,
        root: corpus.root,
        cases: cases.length,
        cassettes: cassetteCount,
        manifest_sha256: createHash('sha256')
          .update(JSON.stringify(corpus.manifest))
          .digest('hex'),
      },
      seed,
      latency_model: 'lognormal',
      simulate_latency: options.simulateLatency ?? true,
      clock_start_ms: clock.startMs,
      deterministic_hash: reportHash,
    };

    return {
      observations,
      misses,
      blockedNetworkCalls,
      scorecard,
      manifest,
      reportHash,
      markdown: renderMarkdown(scorecard, {
        corpusId: corpus.manifest.id,
        seed,
        gitSha: manifest.git_sha,
        caseCount: cases.length,
      }),
    };
  } finally {
    limiter?.restore();
    clock.restore();
  }
}
