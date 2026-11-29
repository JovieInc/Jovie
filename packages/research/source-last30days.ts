/** Bounded adapter for the installed /last30days engine's versioned agent export. */
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { clip, sourceEvidence } from './source-evidence.ts';
import type { SourceOutput } from './sources-web.ts';
import type { Freshness } from './types.ts';

const run = promisify(execFile);
const DAYS: Record<Freshness, number> = {
  live: 1,
  day: 2,
  week: 8,
  month: 30,
  evergreen: 30,
};

// ---- last30days social research (free sources, tier 1) --------------------

export function last30daysScript(home = homedir()): string | null {
  const path = join(
    home,
    '.claude',
    'skills',
    'last30days',
    'scripts',
    'last30days.py'
  );
  return existsSync(path) ? path : null;
}

function python312(): string {
  for (const bin of [
    '/opt/homebrew/bin/python3.14',
    '/opt/homebrew/bin/python3.13',
    '/opt/homebrew/bin/python3.12',
  ]) {
    if (existsSync(bin)) return bin;
  }
  return 'python3';
}

const SOCIAL_SOURCES = new Set([
  'reddit',
  'x',
  'twitter',
  'hackernews',
  'hn',
  'youtube',
  'github',
  'bluesky',
  'tiktok',
  'instagram',
  'stackoverflow',
  'digg',
]);
const CLEAN_SOURCE_STATES = new Set(['ok', 'no-results']);

function object(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function tokenUsage(value: unknown): SourceOutput['usage'] {
  const usage = object(value);
  if (!usage) return null;
  const keys = [
    'calls',
    'promptTokens',
    'completionTokens',
    'totalTokens',
  ] as const;
  if (
    !keys.every(
      key => Number.isSafeInteger(usage[key]) && Number(usage[key]) >= 0
    )
  )
    return null;
  if (
    Number(usage.totalTokens) !==
    Number(usage.promptTokens) + Number(usage.completionTokens)
  )
    return null;
  return {
    calls: Number(usage.calls),
    promptTokens: Number(usage.promptTokens),
    completionTokens: Number(usage.completionTokens),
    totalTokens: Number(usage.totalTokens),
  };
}

/** Consume the versioned agent export; legacy raw results remain explicitly partial. */
export function parseLast30days(
  value: unknown,
  retrievedAt: string
): SourceOutput {
  const body = object(value);
  if (!body) throw new Error('last30days schema-drift: expected an object');
  const versioned = typeof body.schema_version === 'string';
  if (
    versioned &&
    (!/^1\.\d+$/.test(String(body.schema_version)) || body.kind === 'discovery')
  )
    throw new Error('last30days schema-drift: unsupported research export');
  if (body.comparison === true) {
    if (
      !Array.isArray(body.reports) ||
      body.reports.length === 0 ||
      body.reports.length > 8
    )
      throw new Error('last30days schema-drift: invalid comparison reports');
    const reports = body.reports.map((item, i) => {
      const report = object(object(item)?.report);
      if (!report || report.comparison === true)
        throw new Error('last30days schema-drift: invalid comparison report');
      return { index: i, result: parseLast30days(report, retrievedAt) };
    });
    const sourceStatus = Object.fromEntries(
      reports.flatMap(({ index, result }) =>
        Object.entries(result.sourceStatus ?? {}).map(([source, status]) => [
          `${index}:${source}`,
          status,
        ])
      )
    );
    const hits = reports
      .flatMap(({ index, result }) =>
        result.hits.map(hit => ({
          ...hit,
          source: `last30days:${index}:${hit.source.slice('last30days:'.length)}`,
        }))
      )
      .slice(0, 10);
    const complete = reports.every(
      ({ result }) => result.status === 'ok' || result.status === 'no-results'
    );
    const usage = reports.every(
      ({ result }) => result.usage !== null && result.usage !== undefined
    )
      ? reports.reduce(
          (sum, { result }) => ({
            calls: sum.calls + result.usage!.calls,
            promptTokens: sum.promptTokens + result.usage!.promptTokens,
            completionTokens:
              sum.completionTokens + result.usage!.completionTokens,
            totalTokens: sum.totalTokens + result.usage!.totalTokens,
          }),
          { calls: 0, promptTokens: 0, completionTokens: 0, totalTokens: 0 }
        )
      : null;
    return {
      hits,
      sourceStatus,
      status: complete ? (hits.length ? 'ok' : 'no-results') : 'partial',
      costBasis: 'unknown',
      usage,
    };
  }

  const rows = versioned ? body.results : body.ranked_candidates;
  if (!Array.isArray(rows))
    throw new Error('last30days schema-drift: missing evidence results');
  if (
    versioned &&
    (typeof body.generated_at !== 'string' ||
      !Number.isFinite(Date.parse(body.generated_at)))
  )
    throw new Error('last30days schema-drift: missing generation timestamp');
  const nativeStatuses = object(body.source_status);
  const sourceStatus: Record<string, string> = nativeStatuses
    ? Object.fromEntries(
        Object.entries(nativeStatuses).map(([source, status]) => [
          source,
          typeof status === 'string' ? status : 'schema-drift',
        ])
      )
    : { last30days: 'schema-drift' };
  const hits = rows
    .flatMap(value => {
      const row = object(value);
      if (!row || typeof row.url !== 'string' || !/^https?:\/\//.test(row.url))
        return [];
      const source = typeof row.source === 'string' ? row.source : 'web';
      const status = sourceStatus[source];
      if (versioned && !status) {
        sourceStatus[source] = 'schema-drift';
        return [];
      }
      if (status && status !== 'ok' && status !== 'partial') return [];
      const published = row.published_at ?? row.publishedAt ?? row.date;
      return [
        sourceEvidence(
          {
            source: `last30days:${source}`,
            title: clip(row.title, 200) || row.url,
            url: row.url,
            snippet: clip(versioned ? row.summary : row.snippet, 500),
            publishedAt:
              typeof published === 'string' &&
              Number.isFinite(Date.parse(published))
                ? published
                : undefined,
            sourceKind: SOCIAL_SOURCES.has(source) ? 'social' : undefined,
          },
          retrievedAt
        ),
      ];
    })
    .slice(0, 10);
  const complete =
    versioned &&
    Object.keys(sourceStatus).length > 0 &&
    Object.values(sourceStatus).every(status =>
      CLEAN_SOURCE_STATES.has(status)
    );
  return {
    hits,
    sourceStatus,
    status: complete ? (hits.length ? 'ok' : 'no-results') : 'partial',
    // The engine reports token usage, not dollars. Unknown is never reported as free.
    costBasis: 'unknown',
    usage: tokenUsage(body.usage),
  };
}

export async function last30days(
  query: string,
  freshness: Freshness
): Promise<SourceOutput> {
  const script = last30daysScript();
  if (!script) throw new Error('last30days skill not installed');
  const days = Math.min(30, DAYS[freshness] ?? 30);
  const { stdout } = await run(
    python312(),
    [script, query, '--emit=json', '--quick', '--days', String(days)],
    { timeout: 240_000, maxBuffer: 32 * 1024 * 1024 }
  );
  return parseLast30days(JSON.parse(stdout), new Date().toISOString());
}
