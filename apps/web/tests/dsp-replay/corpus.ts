/**
 * Corpus loading, validation and the release-level train/holdout split
 * (harness spec §8.2–§8.4).
 *
 * On disk one case is a directory:
 *
 *   corpus/<stratum>/<case-id>/case.json
 *   corpus/<stratum>/<case-id>/cassettes/<provider>__<hash>.json
 *   corpus/_shared/cassettes/<provider>__<hash>.json
 *
 * `_shared` holds responses many cases legitimately share (a provider's
 * "nothing here" body, a token response). A case directory wins on a key
 * collision, so an individual case can override a shared fixture.
 */

import { readdir, readFile, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import { z } from 'zod';

import { type DspCassette, validateCassette } from './cassette';
import { cassetteFileName } from './cassette-key';

export const CORPUS_SCHEMA = 'dsp-corpus/1';

export const entityLabelSchema = z.strictObject({
  title: z.string().optional(),
  artist: z.string().optional(),
  isrc: z.string().optional(),
  upc: z.string().optional(),
});

export type EntityLabel = z.infer<typeof entityLabelSchema>;

export const outageMutationSchema = z.strictObject({
  /** `all` fails every provider the case can reach (a total outage). */
  provider: z.enum(['spotify', 'apple', 'deezer', 'musicbrainz', 'all']),
  failure: z.enum([
    '429',
    '500',
    '503',
    'timeout',
    'malformed',
    'empty',
    'html',
  ]),
});

export const corpusCaseSchema = z.strictObject({
  id: z.string().regex(/^S\d{1,2}-[A-Z0-9-]+$/),
  release: z.string().min(1).max(200),
  input: z.strictObject({
    kind: z.enum(['artist', 'track', 'album']).default('artist'),
    input: z.string().min(1).max(500),
    artist: z.string().min(1).max(200).optional(),
    territory: z
      .string()
      .regex(/^[A-Za-z]{2}$/)
      .optional(),
  }),
  expect: z.strictObject({
    status: z.enum([
      'resolved',
      'ambiguous',
      'no_match',
      'invalid_input',
      'upstream_error',
    ]),
    entity: entityLabelSchema.optional(),
    must_not_match: z.array(entityLabelSchema).default([]),
    links_acceptable: z.array(z.string().min(1)).default([]),
    links_min: z.number().int().min(0).default(0),
    /** Cases that must abstain rather than guess. */
    ambiguous: z.boolean().optional(),
    outage: outageMutationSchema
      .extend({
        acceptable: z
          .array(
            z.enum([
              'resolved_same_result',
              'clean_retryable_error',
              'degraded_but_flagged',
            ])
          )
          .min(1),
      })
      .optional(),
  }),
  tags: z.array(z.string().min(1)).default([]),
  notes: z.string().max(2_000).optional(),
});

export type CorpusCaseDoc = z.infer<typeof corpusCaseSchema>;

export const corpusManifestSchema = z.strictObject({
  schema: z.literal(CORPUS_SCHEMA),
  id: z.string().min(1),
  version: z.number().int().min(1),
  seed: z.string().min(1),
  latency_model_version: z.string().min(1),
  strata: z.record(
    z.string().regex(/^S\d{1,2}$/),
    z.strictObject({
      title: z.string().min(1),
      proves: z.array(z.string().min(1)).default([]),
      holdout: z.boolean().optional(),
    })
  ),
});

export type CorpusManifest = z.infer<typeof corpusManifestSchema>;

export interface LoadedCase {
  readonly doc: CorpusCaseDoc;
  readonly stratum: string;
  readonly directory: string;
  /** Cassettes this case ships itself; `cassettes` is merged with `_shared`. */
  readonly ownCassetteCount: number;
  readonly cassettes: readonly DspCassette[];
}

export interface LoadedCorpus {
  readonly root: string;
  readonly manifest: CorpusManifest;
  readonly cases: readonly LoadedCase[];
  readonly sharedCassetteCount: number;
  readonly problems: readonly string[];
}

async function readJson(path: string): Promise<unknown> {
  return JSON.parse(await readFile(path, 'utf8'));
}

async function readCassetteDir(directory: string): Promise<{
  readonly cassettes: DspCassette[];
  readonly problems: string[];
}> {
  const cassettes: DspCassette[] = [];
  const problems: string[] = [];
  const entries = await readdir(directory).catch(() => null);
  if (entries === null) return { cassettes, problems };
  for (const file of entries.sort()) {
    if (!file.endsWith('.json')) continue;
    const path = join(directory, file);
    const { cassette, problems: issues } = validateCassette(
      await readJson(path)
    );
    if (!cassette) {
      problems.push(`${path}: ${issues.join('; ')}`);
      continue;
    }
    const expectedName = cassetteFileName(cassette.key);
    if (file.replace(/\.json$/, '') !== expectedName) {
      problems.push(`${path}: expected file name ${expectedName}.json`);
    }
    cassettes.push(cassette);
  }
  return { cassettes, problems };
}

export async function loadCorpus(rootInput: string): Promise<LoadedCorpus> {
  const root = resolve(rootInput);
  const manifestPath = join(root, 'manifest.json');
  const manifestInfo = await stat(manifestPath).catch(() => null);
  if (!manifestInfo?.isFile()) {
    throw new Error(`Corpus manifest not found: ${manifestPath}`);
  }
  const parsedManifest = corpusManifestSchema.safeParse(
    await readJson(manifestPath)
  );
  if (!parsedManifest.success) {
    throw new Error(
      `Invalid corpus manifest: ${parsedManifest.error.issues
        .map(issue => `${issue.path.join('.')}: ${issue.message}`)
        .join('; ')}`
    );
  }
  const manifest = parsedManifest.data;
  const problems: string[] = [];
  const shared = await readCassetteDir(join(root, '_shared', 'cassettes'));
  problems.push(...shared.problems);

  const cases: LoadedCase[] = [];
  for (const stratum of (await readdir(root)).sort()) {
    if (!manifest.strata[stratum]) continue;
    const stratumDir = join(root, stratum);
    if (!(await stat(stratumDir).catch(() => null))?.isDirectory()) continue;
    for (const entry of (await readdir(stratumDir)).sort()) {
      const caseDir = join(stratumDir, entry);
      if (!(await stat(caseDir).catch(() => null))?.isDirectory()) continue;
      const casePath = join(caseDir, 'case.json');
      if (!(await stat(casePath).catch(() => null))?.isFile()) {
        problems.push(`${caseDir}: missing case.json`);
        continue;
      }
      const parsedCase = corpusCaseSchema.safeParse(await readJson(casePath));
      if (!parsedCase.success) {
        problems.push(
          `${casePath}: ${parsedCase.error.issues
            .map(issue => `${issue.path.join('.')}: ${issue.message}`)
            .join('; ')}`
        );
        continue;
      }
      const doc = parsedCase.data;
      if (!doc.id.startsWith(`${stratum}-`)) {
        problems.push(
          `${casePath}: id ${doc.id} does not belong to ${stratum}`
        );
      }
      const own = await readCassetteDir(join(caseDir, 'cassettes'));
      problems.push(...own.problems);
      const byKey = new Map<string, DspCassette>();
      for (const cassette of shared.cassettes)
        byKey.set(cassette.key, cassette);
      for (const cassette of own.cassettes) byKey.set(cassette.key, cassette);
      const cassettes = [...byKey.values()].sort((a, b) =>
        a.key.localeCompare(b.key)
      );
      const ownCassetteCount = own.cassettes.length;
      // Cassette completeness is proven where it matters: a replay miss fails
      // the case. A case that cannot possibly call a provider must ship none.
      if (doc.expect.status === 'invalid_input' && ownCassetteCount > 0) {
        problems.push(
          `${casePath}: invalid-input cases must not ship provider cassettes`
        );
      }
      cases.push({
        doc,
        stratum,
        directory: caseDir,
        ownCassetteCount,
        cassettes,
      });
    }
  }

  const seen = new Set<string>();
  for (const loaded of cases) {
    if (seen.has(loaded.doc.id))
      problems.push(`duplicate case id ${loaded.doc.id}`);
    seen.add(loaded.doc.id);
  }

  return {
    root,
    manifest,
    cases: cases.sort((a, b) => a.doc.id.localeCompare(b.doc.id)),
    sharedCassetteCount: shared.cassettes.length,
    problems,
  };
}

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;

/** Structural, provenance and hygiene checks used by `eval:corpus:check`. */
export function checkCorpus(corpus: LoadedCorpus): {
  readonly ok: boolean;
  readonly problems: readonly string[];
  readonly stats: {
    readonly cases: number;
    readonly cassettes: number;
    readonly strata: Record<string, number>;
  };
} {
  const problems = [...corpus.problems];
  const strata: Record<string, number> = {};
  const uniqueCassettes = new Set<string>();
  for (const loaded of corpus.cases) {
    strata[loaded.stratum] = (strata[loaded.stratum] ?? 0) + 1;
    for (const cassette of loaded.cassettes) uniqueCassettes.add(cassette.key);
    for (const cassette of loaded.cassettes) {
      const serialized = JSON.stringify(cassette);
      if (EMAIL.test(serialized)) {
        problems.push(
          `${loaded.doc.id}: cassette ${cassette.key} looks like it carries an email`
        );
      }
    }
  }
  return {
    ok: problems.length === 0,
    problems,
    stats: {
      cases: corpus.cases.length,
      cassettes: uniqueCassettes.size,
      strata,
    },
  };
}

export interface CorpusSplit {
  readonly train: readonly LoadedCase[];
  readonly holdout: readonly LoadedCase[];
}

/**
 * Release-level split: every case for the same `release` lands on the same
 * side, so near-duplicates cannot leak into both halves.
 */
export function splitCorpus(
  cases: readonly LoadedCase[],
  options: { readonly holdoutRatio?: number; readonly seed: string }
): CorpusSplit {
  const ratio = options.holdoutRatio ?? 0.2;
  const releases = [...new Set(cases.map(loaded => loaded.doc.release))].sort();
  const ranked = releases
    .map(release => ({
      release,
      rank: Number.parseInt(
        Buffer.from(`${options.seed}:${release}`).toString('hex').slice(0, 8),
        16
      ),
    }))
    .sort((a, b) =>
      a.rank === b.rank ? a.release.localeCompare(b.release) : a.rank - b.rank
    );
  const holdoutCount = Math.min(
    ranked.length,
    Math.round(ranked.length * ratio)
  );
  const holdoutReleases = new Set(
    ranked.slice(0, holdoutCount).map(entry => entry.release)
  );
  return {
    train: cases.filter(loaded => !holdoutReleases.has(loaded.doc.release)),
    holdout: cases.filter(loaded => holdoutReleases.has(loaded.doc.release)),
  };
}
