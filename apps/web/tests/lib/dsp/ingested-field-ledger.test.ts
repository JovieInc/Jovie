// @queue-drift-baseline {"baseline":"apps/web/tests/lib/dsp/ingested-field-ledger.baseline.json","semantic":"exact-match","reason":"Not migrated: a new ingest field, or a cited proof that no longer appears, fails until this JSON is updated in the same PR. Two ledger edits can fail a combined head."}
/**
 * Ingested field ledger (JOV-18011).
 *
 * Every payload column on the ingest tables, plus named MusicFetch and
 * waterfall fields, is recorded as used (a proof that still appears in the
 * cited file) or unused (a reason). A new column fails until the baseline
 * records it. A cited proof that disappears fails.
 *
 * discogTracks is legacy stop-writing. fanReleaseNotifications is an outbound
 * queue. Both stay in excludedTables so a new table in those schema files
 * cannot hide behind the omission.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getTableColumns, is } from 'drizzle-orm';
import { PgTable } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import {
  discogRecordings,
  discogReleases,
  discogReleaseTracks,
  providerLinks,
} from '@/lib/db/schema/content';
import * as catalogSchema from '@/lib/db/schema/dsp-catalog-scan';
import {
  dspCatalogMismatches,
  dspCatalogScans,
} from '@/lib/db/schema/dsp-catalog-scan';
import * as enrichmentSchema from '@/lib/db/schema/dsp-enrichment';
import {
  dspArtistMatches,
  socialLinkSuggestions,
} from '@/lib/db/schema/dsp-enrichment';

const SCHEMA = 'jovie.ingested-field-ledger/v1';
const PLUMBING = [
  'createdAt',
  'creatorProfileId',
  'deletedAt',
  'id',
  'recordingId',
  'releaseId',
  'releaseTrackId',
  'scanId',
  'trackId',
  'updatedAt',
] as const;

const SOURCE_TABLES = {
  dspArtistMatches,
  dspCatalogMismatches,
  dspCatalogScans,
  discogRecordings,
  discogReleaseTracks,
  discogReleases,
  providerLinks,
  socialLinkSuggestions,
} as const;

const SCOPED_SCHEMA_MODULES = [enrichmentSchema, catalogSchema];

interface UsedEntry {
  field: string;
  status: 'used';
  use: string;
  proof: string;
}

interface UnusedEntry {
  field: string;
  status: 'unused';
  reason: string;
}

interface ExcludedTable {
  table: string;
  reason: string;
}

interface LedgerBaseline {
  schema: string;
  plumbing: string[];
  sources: string[];
  excludedTables: ExcludedTable[];
  entries: Array<UsedEntry | UnusedEntry>;
}

const repoRoot = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../..'
);
const baselinePath = resolve(
  dirname(fileURLToPath(import.meta.url)),
  'ingested-field-ledger.baseline.json'
);

function fieldName(field: string): string {
  return field.slice(field.lastIndexOf('.') + 1);
}

function proofNamesField(proof: string, field: string): boolean {
  return new RegExp(`\\b${fieldName(field)}\\b`).test(proof);
}

function interfaceBody(source: string, name: string): string {
  const header = `export interface ${name} {`;
  const start = source.indexOf(header);
  if (start < 0) {
    throw new Error(`${name} interface not found`);
  }
  const open = source.indexOf('{', start);
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    const char = source[index];
    if (char === '{') depth += 1;
    if (char === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(open + 1, index);
    }
  }
  throw new Error(`${name} interface did not close`);
}

function namedFields(body: string): string[] {
  const fields: string[] = [];
  let depth = 0;
  for (const line of body.split('\n')) {
    if (depth === 0 && !line.includes('[key:')) {
      const hit = line.match(
        /^\s*(?:readonly\s+)?([A-Za-z_][A-Za-z0-9_]*)\??:/
      );
      if (hit?.[1]) fields.push(hit[1]);
    }
    depth += (line.match(/\{/g) ?? []).length;
    depth -= (line.match(/\}/g) ?? []).length;
  }
  return fields;
}

function waterfallFields(source: string): string[] {
  const match = source.match(
    /export const waterfallFieldNames = \[([\s\S]*?)\] as const/
  );
  if (!match?.[1]) {
    throw new Error('waterfallFieldNames not found');
  }
  return [...match[1].matchAll(/'([A-Za-z0-9_]+)'/g)].map(hit => hit[1] ?? '');
}

function tableExports(mod: object): string[] {
  return Object.entries(mod)
    .filter(([, value]) => is(value, PgTable))
    .map(([name]) => name)
    .sort();
}

function payloadFields(): string[] {
  const fields: string[] = [];
  for (const [table, value] of Object.entries(SOURCE_TABLES)) {
    for (const column of Object.keys(getTableColumns(value))) {
      if ((PLUMBING as readonly string[]).includes(column)) continue;
      fields.push(`${table}.${column}`);
    }
  }
  const runner = readFileSync(
    resolve(repoRoot, 'apps/web/lib/music-resolver/waterfall/runner.ts'),
    'utf8'
  );
  for (const name of waterfallFields(runner)) {
    fields.push(`waterfall.${name}`);
  }
  const musicfetch = readFileSync(
    resolve(repoRoot, 'apps/web/lib/dsp-enrichment/providers/musicfetch.ts'),
    'utf8'
  );
  for (const name of namedFields(
    interfaceBody(musicfetch, 'MusicFetchArtistResult')
  )) {
    fields.push(`musicfetch.artist.${name}`);
  }
  for (const name of namedFields(
    interfaceBody(musicfetch, 'MusicFetchService')
  )) {
    fields.push(`musicfetch.service.${name}`);
  }
  return fields.sort();
}

function loadBaseline(): LedgerBaseline {
  const parsed = JSON.parse(
    readFileSync(baselinePath, 'utf8')
  ) as LedgerBaseline;
  if (parsed.schema !== SCHEMA) {
    throw new Error(`ingested-field ledger schema is ${parsed.schema}`);
  }
  return parsed;
}

function ledgerDrift(
  discovered: readonly string[],
  baseline: LedgerBaseline,
  read: (path: string) => string | null
): string[] {
  const problems: string[] = [];
  const discoveredSet = new Set(discovered);
  const seen = new Set<string>();
  for (const entry of baseline.entries) {
    if (seen.has(entry.field)) problems.push(`duplicate ${entry.field}`);
    seen.add(entry.field);
    if (!discoveredSet.has(entry.field)) {
      problems.push(`baseline field no longer ingested: ${entry.field}`);
    }
    if (entry.status === 'unused') {
      if (entry.reason.trim().length < 24) {
        problems.push(`unused reason too short: ${entry.field}`);
      }
      continue;
    }
    if (!entry.use.startsWith('apps/web/') || entry.use.includes('/schema/')) {
      problems.push(`use file is not a product file: ${entry.field}`);
      continue;
    }
    if (!proofNamesField(entry.proof, entry.field)) {
      problems.push(`proof does not name the field: ${entry.field}`);
      continue;
    }
    const source = read(entry.use);
    if (source === null || !source.includes(entry.proof)) {
      problems.push(`cited use no longer contains the proof: ${entry.field}`);
    }
  }
  for (const field of discovered) {
    if (!seen.has(field)) problems.push(`unlisted ingest field: ${field}`);
  }
  return problems;
}

describe('ingested field ledger', () => {
  it('records every ingest field as used or unused', () => {
    const baseline = loadBaseline();
    const discovered = payloadFields();
    const scoped = SCOPED_SCHEMA_MODULES.flatMap(tableExports);
    const known = new Set([
      ...baseline.sources,
      ...baseline.excludedTables.map(entry => entry.table),
    ]);
    const hidden = scoped.filter(table => !known.has(table));
    const problems = [
      ...ledgerDrift(discovered, baseline, path => {
        try {
          return readFileSync(resolve(repoRoot, path), 'utf8');
        } catch {
          return null;
        }
      }),
      hidden.length > 0
        ? `ingest schema table is neither sourced nor excluded: ${hidden.join(', ')}`
        : '',
      baseline.plumbing.join() === [...PLUMBING].join()
        ? ''
        : 'plumbing list drifted',
      baseline.sources.join() === Object.keys(SOURCE_TABLES).sort().join()
        ? ''
        : 'source table list drifted',
    ].filter(Boolean);

    expect(problems, problems.join('\n')).toEqual([]);
    expect(baseline.entries.map(entry => entry.field)).toEqual(
      [...baseline.entries.map(entry => entry.field)].sort()
    );
  });

  it('fails when a new field is unlisted', () => {
    const baseline = loadBaseline();
    const problems = ledgerDrift(
      [
        ...baseline.entries.map(entry => entry.field),
        'dspArtistMatches.newColumn',
      ],
      baseline,
      () => ''
    );
    expect(problems).toContain(
      'unlisted ingest field: dspArtistMatches.newColumn'
    );
  });

  it('fails when a cited use file no longer contains the field', () => {
    const baseline: LedgerBaseline = {
      schema: SCHEMA,
      plumbing: [...PLUMBING],
      sources: [],
      excludedTables: [],
      entries: [
        {
          field: 'dspArtistMatches.externalArtistUrl',
          status: 'used',
          use: 'apps/web/lib/example.ts',
          proof: 'dspArtistMatches.externalArtistUrl',
        },
      ],
    };
    const problems = ledgerDrift(
      ['dspArtistMatches.externalArtistUrl'],
      baseline,
      () => 'const status = row.status;'
    );
    expect(problems).toContain(
      'cited use no longer contains the proof: dspArtistMatches.externalArtistUrl'
    );
  });
});
