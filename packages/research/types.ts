import type { ResearchRequirements } from './requirements.mjs';
import sourcesJson from './sources.json' with { type: 'json' };

export type { ResearchRequirements } from './requirements.mjs';

export type Freshness = 'live' | 'day' | 'week' | 'month' | 'evergreen';
export type Mode = 'quick' | 'standard' | 'deep';
export type Billing = 'free' | 'credits' | 'plan-credits' | 'paid';
export type SourceKind =
  | 'search'
  | 'fetch'
  | 'social'
  | 'deep'
  | 'answer'
  | 'judge';

export interface Caps {
  readonly dailyCalls?: number;
  readonly monthlyCalls?: number;
  readonly dailyUsd?: number;
  readonly monthlyUsd?: number;
}

export interface SourceSpec {
  readonly tier: number;
  readonly kind: SourceKind;
  readonly billing: Billing;
  readonly apiProvider?: string;
  readonly usdPerCall?: number;
  readonly creditsPerCall?: number;
  readonly caps?: Caps;
  readonly agentId?: string;
  readonly note: string;
}

export interface SourcesConfig {
  readonly schema: 'jovie-research-sources/v1';
  readonly reviewed: string;
  readonly freshnessTtlMs: Readonly<Record<Freshness, number>>;
  readonly judge: {
    readonly order: readonly string[];
    readonly keepScore: number;
    readonly goodScore: number;
    readonly enoughGood: Readonly<Record<Mode, number>>;
  };
  readonly sources: Readonly<Record<string, SourceSpec>>;
}

export const SOURCES = sourcesJson as SourcesConfig;

export interface ResearchRequest {
  readonly query: string;
  readonly freshness?: Freshness;
  readonly mode?: Mode;
  /** Include social/last-30-days sources (slow; off by default). */
  readonly social?: boolean;
  /** Stop after local sources (never spend). */
  readonly localOnly?: boolean;
  /** Highest tier allowed (0 local, 1 credits/free, 2 paid). */
  readonly maxTier?: number;
  /** Required evidence coverage; strengthens the deterministic task policy. */
  readonly requirements?: Partial<ResearchRequirements>;
  /** Trusted caller's repository/revision/policy/access scope digest. */
  readonly scope?: string;
  /** Skip the cache read (still writes). */
  readonly refresh?: boolean;
  /** Persist the result as a gbrain research page (default true). */
  readonly persist?: boolean;
  /** Caller label recorded in metrics (agent, skill, lane). */
  readonly caller?: string;
}

export interface Hit {
  readonly source: string;
  readonly title: string;
  readonly url: string;
  readonly snippet: string;
  readonly publishedAt?: string;
  /** Evidence kind established by the adapter, never inferred from page prose. */
  readonly sourceKind?: string;
  /** When the adapter actually retrieved this evidence. */
  readonly retrievedAt?: string;
  /** Fetched page text (fetch sources only), bounded. */
  readonly content?: string;
  /** Judge relevance 0..3 (junk, tangential, relevant, answers). */
  score?: number;
}

export interface SourceRun {
  readonly source: string;
  readonly tier: number;
  readonly ok: boolean;
  readonly hits: number;
  readonly ms: number;
  readonly usd: number;
  readonly skipped?: string;
  readonly error?: string;
  readonly status?:
    | 'ok'
    | 'no-results'
    | 'partial'
    | 'rate-limited'
    | 'auth-failed'
    | 'payment-required'
    | 'error'
    | 'skipped';
  /** Native per-source outcomes, when a provider aggregates several sources. */
  readonly sourceStatus?: Readonly<Record<string, string>>;
  readonly retrievedAt?: string;
  readonly costBasis?: 'reported' | 'estimated' | 'unknown';
  readonly usage?: {
    readonly calls: number;
    readonly promptTokens: number;
    readonly completionTokens: number;
    readonly totalTokens: number;
  } | null;
}

export interface ResearchResult {
  readonly schema: 'jovie-research-result/v1';
  readonly verdict: 'ok' | 'degraded';
  readonly reasons: readonly string[];
  readonly query: string;
  readonly key: string;
  readonly freshness: Freshness;
  readonly mode: Mode;
  readonly social?: boolean;
  /** Absent on legacy entries; those cannot satisfy a new scoped cache read. */
  readonly requirements?: ResearchRequirements;
  readonly scope?: string;
  readonly localOnly?: boolean;
  /** Environment/access namespace supplied by the trusted runtime, not the task. */
  readonly namespace?: string;
  readonly maxTier?: number;
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly cache: 'miss' | 'local' | 'similar' | 'gbrain' | 'inflight';
  readonly stoppedAtTier: number;
  readonly escalated: boolean;
  readonly hits: readonly Hit[];
  readonly dropped: number;
  readonly runs: readonly SourceRun[];
  readonly judge: {
    readonly model: string | null;
    readonly usd: number;
    readonly ms: number;
  };
  readonly usd: number;
  readonly costComplete?: boolean;
  readonly ms: number;
  readonly answer?: string;
  readonly gbrainSlug?: string;
  readonly priorDecisions: readonly { slug: string; title: string }[];
}

export interface Verdict {
  readonly model: string;
  readonly scores: number[];
  /** Probability that the kept hits together answer the query. */
  readonly answered: number;
  readonly usd: number;
  readonly ms: number;
}

export interface Judge {
  readonly name: string;
  judge(query: string, hits: readonly Hit[]): Promise<Verdict>;
}
