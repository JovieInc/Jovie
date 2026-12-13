/**
 * Offline DSP replay harness (Phase 2A).
 *
 * Deterministic, zero-network replay of the resolve path over a reviewed
 * cassette corpus, with the scorecard from the harness spec. Entry points:
 *
 * - `runCorpus` — one deterministic pass over a corpus.
 * - `loadCorpus` / `checkCorpus` / `splitCorpus` — corpus plumbing.
 * - `computeScorecard` — the four pillars and six guardrails.
 * - `installDspReplay` — the fail-closed fetch shim, for a custom runner.
 */

export {
  CASSETTE_BODY_MAX_BYTES,
  CASSETTE_SCHEMA,
  CassetteValidationError,
  cassetteBytes,
  cassetteProfile,
  createCassetteStore,
  type DspCassette,
  DuplicateCassetteError,
  keyForCassetteRequest,
  validateCassette,
} from './cassette';
export {
  CASSETTE_KEY_PREFIX,
  canonicalRequestParts,
  cassetteFileName,
  cassetteKey,
  providerForUrl,
  VOLATILE_QUERY_PARAMS,
} from './cassette-key';
export {
  type CorpusCaseDoc,
  type CorpusManifest,
  checkCorpus,
  type LoadedCase,
  type LoadedCorpus,
  loadCorpus,
  splitCorpus,
} from './corpus';
export {
  DEFAULT_START_MS,
  type Determinism,
  installDeterminism,
} from './determinism';
export {
  type DspReplay,
  DspReplayMissError,
  DspReplayTimeoutError,
  installDspReplay,
  probeNetworkGuard,
  type ReplayMutation,
} from './fetch-shim';
export {
  DEFAULT_LATENCY,
  type LatencyProfile,
  PROVIDER_LATENCY,
  sampleLatencyMs,
} from './latency';
export { installVirtualMusicBrainzLimiter } from './rate-limit-shim';
export {
  type CorpusRun,
  type CorpusRunOptions,
  createDefaultResolveSeam,
  HARNESS_VERSION,
  type ResolveSeam,
  runCorpus,
} from './runner';
export {
  type CaseObservation,
  computeScorecard,
  evaluateGuardrails,
  METRIC_SPECS,
  renderMarkdown,
  type Scorecard,
} from './scorecard';
export {
  DEFAULT_PROVIDER_BUDGETS,
  type ProviderBudget,
  ReplayTracker,
} from './tracker';
