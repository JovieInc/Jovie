/**
 * Cassette schema, validation and lookup (harness spec §7.3).
 *
 * A cassette is one recorded request/response pair for one provider. Cassettes
 * are code: they land through PR review, carry provenance, and a recording of
 * a 429 or 5xx is never used as a fixture body (those are simulated from a
 * healthy cassette by the outage generator).
 */

import { z } from 'zod';

import { canonicalRequestParts, cassetteKey } from './cassette-key';
import type { LatencyProfile } from './latency';

export const CASSETTE_SCHEMA = 'dsp-cassette/1';
export const CASSETTE_BODY_MAX_BYTES = 256 * 1024;

const keyPattern = /^v1:[^:]+:sha256:[0-9a-f]{64}$/;

export const cassetteRequestSchema = z.strictObject({
  method: z.string().min(1).max(10),
  url: z.url(),
  headers: z.record(z.string(), z.string()).optional(),
  body: z.unknown().optional(),
});

export const cassetteResponseSchema = z.strictObject({
  status: z.number().int().min(100).max(599),
  headers: z.record(z.string(), z.string()).optional(),
  body_encoding: z.enum(['json', 'text']),
  body: z.unknown(),
});

export const cassetteLatencySchema = z.strictObject({
  p50_ms: z.number().positive(),
  p95_ms: z.number().positive(),
  model: z.literal('lognormal'),
  seed_source: z.string().optional(),
});

export const cassetteMetaSchema = z.strictObject({
  recorded_at: z.string().optional(),
  probe_source: z
    .enum(['bounded-manual', 'synthetic', 'outage-simulation'])
    .optional(),
  provider: z.string().optional(),
  ttl_class: z.string().optional(),
  schema_version: z.string().optional(),
  notes: z.string().max(2_000).optional(),
});

export const dspCassetteSchema = z.strictObject({
  schema: z.literal(CASSETTE_SCHEMA),
  key: z.string().regex(keyPattern),
  request: cassetteRequestSchema,
  response: cassetteResponseSchema,
  latency: cassetteLatencySchema.optional(),
  meta: cassetteMetaSchema.optional(),
});

export type DspCassette = z.infer<typeof dspCassetteSchema>;
export type DspCassetteRequest = z.infer<typeof cassetteRequestSchema>;
export type DspCassetteResponse = z.infer<typeof cassetteResponseSchema>;

export class CassetteValidationError extends Error {
  readonly code = 'CASSETTE_INVALID' as const;
  constructor(
    readonly key: string,
    readonly problems: readonly string[]
  ) {
    super(`Invalid cassette ${key}: ${problems.join('; ')}`);
    this.name = 'CassetteValidationError';
  }
}

export function cassetteBytes(cassette: DspCassette): number {
  return Buffer.byteLength(JSON.stringify(cassette.response.body), 'utf8');
}

export function cassetteProfile(cassette: DspCassette): LatencyProfile | null {
  if (!cassette.latency) return null;
  return {
    p50_ms: cassette.latency.p50_ms,
    p95_ms: cassette.latency.p95_ms,
    model: 'lognormal',
  };
}

/** The key a cassette's own request must derive; also the re-key operation. */
export function keyForCassetteRequest(
  request: Pick<DspCassetteRequest, 'method' | 'url' | 'body'>
): string {
  return cassetteKey({
    url: request.url,
    method: request.method,
    body: request.body,
  });
}

/**
 * Every structural rule the corpus check enforces. Returns problems instead of
 * throwing so `eval:corpus:check` can report all of them at once.
 */
export function validateCassette(value: unknown): {
  readonly cassette: DspCassette | null;
  readonly problems: readonly string[];
} {
  const parsed = dspCassetteSchema.safeParse(value);
  if (!parsed.success) {
    const describedKey =
      value && typeof value === 'object' && 'key' in value
        ? String((value as { key: unknown }).key).slice(0, 120)
        : 'unknown';
    return {
      cassette: null,
      problems: [
        describedKey,
        ...parsed.error.issues.map(
          issue => `${issue.path.join('.') || 'root'}: ${issue.message}`
        ),
      ],
    };
  }
  const cassette = parsed.data;
  const problems: string[] = [];
  const expected = keyForCassetteRequest(cassette.request);
  if (expected !== cassette.key) {
    problems.push(
      `key mismatch: declared ${cassette.key}, derived ${expected}`
    );
  }
  const parts = canonicalRequestParts({
    url: cassette.request.url,
    method: cassette.request.method,
    body: cassette.request.body,
  });
  if (cassette.meta?.provider && cassette.meta.provider !== parts.provider) {
    problems.push(
      `meta.provider ${cassette.meta.provider} does not match ${parts.provider}`
    );
  }
  if (cassetteBytes(cassette) > CASSETTE_BODY_MAX_BYTES) {
    problems.push(
      `response body ${cassetteBytes(cassette)} bytes exceeds ${CASSETTE_BODY_MAX_BYTES}`
    );
  }
  if (cassette.response.status >= 500 || cassette.response.status === 429) {
    problems.push(
      `recorded ${cassette.response.status} response: outages are simulated, not recorded`
    );
  }
  return { cassette: problems.length ? null : cassette, problems };
}

export class DuplicateCassetteError extends Error {
  constructor(readonly key: string) {
    super(`Duplicate cassette for ${key}`);
    this.name = 'DuplicateCassetteError';
  }
}

export interface CassetteStore {
  readonly size: number;
  has(key: string): boolean;
  get(key: string): DspCassette | undefined;
  keys(): readonly string[];
}

export function createCassetteStore(
  cassettes: readonly DspCassette[]
): CassetteStore {
  const byKey = new Map<string, DspCassette>();
  for (const cassette of cassettes) {
    const existing = byKey.get(cassette.key);
    if (existing && JSON.stringify(existing) !== JSON.stringify(cassette)) {
      throw new DuplicateCassetteError(cassette.key);
    }
    byKey.set(cassette.key, cassette);
  }
  return {
    size: byKey.size,
    has: key => byKey.has(key),
    get: key => byKey.get(key),
    keys: () => [...byKey.keys()].sort(),
  };
}
