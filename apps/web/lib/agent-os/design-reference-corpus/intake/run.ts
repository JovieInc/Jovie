import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';

import { ingestDesignReference } from '../corpus';
import { computeDHash, hammingDistance } from '../perceptual-hash';
import type {
  DesignReference,
  DesignReferenceCorpus,
  DesignReferenceVariable,
} from '../types';
import {
  type DesignRefsIntakeConfig,
  expandSurfaceTags,
  type IntakeSurfaceId,
  isScheduledIntakeEnabled,
  loadDesignRefsIntakeConfig,
} from './config';
import { coverageReport } from './coverage';
import { assertIntakeCapturePassesAntiCopyGuard } from './guard';
import { loadScoutSeeds } from './seeds';
import { IntakeSpendBudget } from './spend';

export interface IntakeViewportCapture {
  readonly width: number;
  readonly height: number;
  readonly suffix: string;
}

export interface IntakeRunnerDeps {
  readonly dir: string;
  readonly cacheDir: string;
  readonly loadCorpus: () => DesignReferenceCorpus;
  readonly writeCorpus: (corpus: DesignReferenceCorpus) => void;
  readonly captureUrl: (
    url: URL,
    viewport: IntakeViewportCapture
  ) => Promise<{
    jpeg: Buffer;
    title: string;
    via: NonNullable<DesignReference['media']>['capturedVia'];
  }>;
  readonly now: () => Date;
  readonly log: (line: string) => void;
  readonly scheduled: boolean;
}

export interface IntakeRunOptions {
  readonly dry: boolean;
  readonly surface?: string;
  readonly limitPerSurface?: number;
  readonly includeStaging: boolean;
}

const SCOUT_UNCHANGED_DISTANCE = 72;

function refSlug(text: string): string {
  return text
    .toLowerCase()
    .replace(/^https?:\/\//u, '')
    .replace(/^www\./u, '')
    .replace(/[^a-z0-9]+/gu, '-')
    .replace(/^-|-$/gu, '')
    .slice(0, 72);
}

function captureHash(jpeg: Buffer): string {
  return createHash('sha256').update(jpeg).digest('hex');
}

async function hasStoredCapture(
  cacheDir: string,
  reference: DesignReference
): Promise<boolean> {
  const media = reference.media;
  if (!media || media.file !== basename(media.file)) return false;
  try {
    const jpeg = await readFile(join(cacheDir, media.file));
    return media.sha256 === `sha256:${captureHash(jpeg)}`;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  }
}

async function buildCapturedReference(input: {
  url: URL;
  id: string;
  pageType: string;
  variable: DesignReferenceVariable;
  summary: string;
  surfaces: string[];
  mood: string[];
  technique: string[];
  jpeg: Buffer;
  title: string;
  via: NonNullable<DesignReference['media']>['capturedVia'];
  width: number;
  height: number;
  capturedAt: string;
}): Promise<DesignReference> {
  const dhash = await computeDHash(input.jpeg);
  const sha256 = captureHash(input.jpeg);
  const file = `${sha256}.jpg`;
  return {
    id: input.id,
    source: {
      kind: 'live-page',
      title: input.title.slice(0, 500),
      url: input.url.href,
      author: null,
      publishedAt: null,
      capturedAt: input.capturedAt,
    },
    pageType: input.pageType,
    sections: [
      {
        id: `${input.id}-${input.variable}`,
        designVariable: input.variable,
        pageType: input.pageType,
        summary: input.summary,
        excerpt: null,
        mediaRef: file,
      },
    ],
    notes: `${input.width}x${input.height}, dark-first intake`,
    ingestedAt: input.capturedAt,
    tags: {
      surfaces: input.surfaces,
      mood: input.mood,
      technique: input.technique,
      palette: [],
      motion: [],
    },
    media: {
      file,
      sha256: `sha256:${sha256}`,
      dhash,
      width: input.width,
      height: input.height,
      capturedVia: input.via,
    },
  };
}

export async function runDesignRefsIntake(
  deps: IntakeRunnerDeps,
  options: IntakeRunOptions
): Promise<number> {
  if (deps.scheduled && !isScheduledIntakeEnabled()) {
    deps.log(
      'design-refs intake: scheduled run skipped (set DESIGN_REFS_SCHEDULED_ENABLED=1 after Tim approves the spend cap)'
    );
    return 0;
  }

  const config = await loadDesignRefsIntakeConfig(deps.dir);
  const seeds = await loadScoutSeeds(deps.dir);
  const viewports: IntakeViewportCapture[] = [
    config.viewports.desktop,
    config.viewports.mobile,
  ];
  const stamp = deps.now().toISOString().slice(0, 10).replaceAll('-', '');
  const surfaceFilter = options.surface?.toLowerCase();

  const targetSurfaces = config.surfaces
    .map(entry => entry.id as IntakeSurfaceId)
    .filter(id => {
      if (!surfaceFilter) return true;
      const expanded = expandSurfaceTags(config, id);
      return id === surfaceFilter || expanded.has(surfaceFilter);
    });

  if (!targetSurfaces.length) {
    deps.log(`Unknown intake surface: ${options.surface}`);
    return 1;
  }
  if (options.dry) {
    for (const surface of targetSurfaces) {
      const count = seeds.filter(seed =>
        seed.surfaces.some(tag => referenceSurfaceOverlap(config, tag, surface))
      ).length;
      deps.log(`plan ${surface}: ${count} seeds, desktop and mobile`);
    }
    deps.log(
      `plan cap: ${config.spendCap.maxBrowserCapturesPerRun} browser captures, $0 model spend`
    );
    return 0;
  }

  const budget = new IntakeSpendBudget(config.spendCap);
  let corpus = deps.loadCorpus();
  const stored = new Set<string>();
  for (const { reference } of Object.values(corpus.references)) {
    if (await hasStoredCapture(deps.cacheDir, reference))
      stored.add(reference.id);
  }

  async function persist(
    reference: DesignReference,
    jpeg: Buffer,
    capturedAt: string
  ) {
    if (!reference.media) throw new Error('Intake capture has no media');
    const matching = Object.values(corpus.references).find(
      record =>
        record.status !== 'rejected' &&
        record.reference.source.url === reference.source.url &&
        record.reference.media?.width === reference.media?.width &&
        record.reference.media?.sha256 === reference.media?.sha256
    );
    const target = matching?.reference ?? reference;
    const media = target.media;
    if (!media || media.file !== basename(media.file)) {
      throw new Error('Invalid intake capture filename');
    }
    const updated = matching
      ? corpus
      : ingestDesignReference(corpus, reference, capturedAt);
    const temp = await mkdtemp(join(deps.cacheDir, '.intake-'));
    try {
      const path = join(temp, 'capture.jpg');
      await writeFile(path, jpeg);
      await rename(path, join(deps.cacheDir, media.file));
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
    corpus = updated;
    stored.add(target.id);
    return target.id;
  }

  const attemptedSeeds = new Set<string>();
  const before = corpus;
  const limit = options.limitPerSurface ?? config.minReferencesPerSurface;
  if (!Number.isSafeInteger(limit) || limit < 1) {
    deps.log('Intake limit must be a positive integer.');
    return 1;
  }
  const queues = targetSurfaces.map(surface => ({
    surface,
    added: 0,
    seeds: seeds
      .filter(seed =>
        seed.surfaces.some(tag => referenceSurfaceOverlap(config, tag, surface))
      )
      .values(),
  }));

  while (budget.canCapture(viewports.length)) {
    let attempted = false;
    for (const queue of queues) {
      if (queue.added >= limit || !budget.canCapture(viewports.length))
        continue;
      let next = queue.seeds.next();
      while (!next.done && attemptedSeeds.has(next.value.url)) {
        next = queue.seeds.next();
      }
      if (next.done) continue;
      const seed = next.value;
      const surface = queue.surface;
      attempted = true;
      attemptedSeeds.add(seed.url);
      const base = refSlug(seed.url);
      const url = new URL(seed.url);
      for (const viewport of viewports) {
        const id = `${base}-${viewport.suffix}`;
        const existing = Object.values(corpus.references)
          .filter(
            ({ reference, status }) =>
              status !== 'rejected' &&
              stored.has(reference.id) &&
              reference.source.url === url.href &&
              reference.media?.width === viewport.width
          )
          .sort((a, b) =>
            b.reference.ingestedAt.localeCompare(a.reference.ingestedAt)
          )[0]?.reference.media;
        try {
          budget.recordBrowserCapture();
          const captured = await deps.captureUrl(url, viewport);
          const capturedAt = deps.now().toISOString();
          const reference = await buildCapturedReference({
            url,
            id: corpus.references[id]
              ? `${id}-${captureHash(captured.jpeg).slice(0, 16)}`
              : id,
            pageType: surface,
            variable: 'hero',
            summary: seed.why,
            surfaces: [
              surface,
              ...seed.surfaces.filter(tag => tag !== surface),
            ],
            mood: seed.mood,
            technique: seed.technique,
            jpeg: captured.jpeg,
            title: captured.title,
            via: captured.via,
            width: viewport.width,
            height: viewport.height,
            capturedAt,
          });
          const hash = reference.media?.dhash ?? '';
          const drift = existing ? hammingDistance(hash, existing.dhash) : null;
          await assertIntakeCapturePassesAntiCopyGuard({
            jpeg: captured.jpeg,
            corpus,
            excludeReferenceIds: Object.values(corpus.references).flatMap(
              ({ reference, status }) =>
                reference.source.url === url.href && status !== 'rejected'
                  ? [reference.id]
                  : []
            ),
          });
          if (drift !== null && drift <= SCOUT_UNCHANGED_DISTANCE) {
            deps.log(`unchanged: ${seed.url} (${viewport.suffix})`);
            continue;
          }
          const storedId = await persist(reference, captured.jpeg, capturedAt);
          deps.log(
            `stored ${storedId} surface=${surface} viewport=${viewport.suffix}`
          );
          queue.added += 1;
        } catch (error) {
          deps.log(
            `skipped: ${seed.url} (${viewport.suffix}): ${(error as Error).message}`
          );
        }
      }
    }
    if (!attempted) break;
  }

  if (options.includeStaging) {
    for (const entry of config.jovieStagingPaths) {
      if (!budget.canCapture(viewports.length)) break;
      if (
        surfaceFilter &&
        !entry.surfaces.some(tag =>
          expandSurfaceTags(config, tag).has(surfaceFilter)
        )
      ) {
        continue;
      }
      const origin = config.jovieStagingOrigin.replace(/\/$/u, '');
      const url = new URL(entry.path, `${origin}/`);
      for (const viewport of viewports) {
        try {
          budget.recordBrowserCapture();
          const captured = await deps.captureUrl(url, viewport);
          const capturedAt = deps.now().toISOString();
          const base = refSlug(`staging-${entry.path}`);
          const reference = await buildCapturedReference({
            url,
            id: `${base}-${viewport.suffix}-${stamp}-${captureHash(captured.jpeg).slice(0, 16)}`,
            pageType: entry.surfaces[0],
            variable: entry.variable as DesignReferenceVariable,
            summary: `Jovie staging capture ${entry.path}`,
            surfaces: entry.surfaces,
            mood: ['premium'],
            technique: ['product-shot'],
            jpeg: captured.jpeg,
            title: captured.title,
            via: captured.via,
            width: viewport.width,
            height: viewport.height,
            capturedAt,
          });
          await assertIntakeCapturePassesAntiCopyGuard({
            jpeg: captured.jpeg,
            corpus,
          });
          await persist(reference, captured.jpeg, capturedAt);
          deps.log(`added staging ${reference.id}`);
        } catch (error) {
          deps.log(
            `skipped staging ${entry.path} (${viewport.suffix}): ${(error as Error).message}`
          );
        }
      }
    }
  }

  if (corpus !== before) deps.writeCorpus(corpus);

  const ledger = budget.snapshot();
  deps.log(
    `spend: ${ledger.browserCaptures} browser capture(s), estimatedUsd=${ledger.estimatedUsd.toFixed(2)}`
  );
  const verifiedCorpus = {
    ...corpus,
    references: Object.fromEntries(
      Object.entries(corpus.references).filter(
        ([id, { reference }]) =>
          stored.has(id) &&
          reference.source.url &&
          new URL(reference.source.url).origin !== config.jovieStagingOrigin
      )
    ),
  };
  const coverage = coverageReport(config, verifiedCorpus)
    .filter(row => targetSurfaces.includes(row.surface))
    .map(row => {
      const distinctCaptures = new Set(
        row.referenceIds.map(id => {
          const { reference } = verifiedCorpus.references[id];
          return `${reference.source.url} ${reference.media?.width}`;
        })
      );
      return {
        ...row,
        referenceCount: distinctCaptures.size,
        meetsMinimum: distinctCaptures.size >= config.minReferencesPerSurface,
      };
    });
  for (const row of coverage) {
    deps.log(
      `coverage ${row.surface}: ${row.referenceCount}/${config.minReferencesPerSurface}${row.meetsMinimum ? ' ok' : ' below minimum'}`
    );
  }
  return coverage.every(row => row.meetsMinimum) ? 0 : 1;
}

function referenceSurfaceOverlap(
  config: DesignRefsIntakeConfig,
  seedSurface: string,
  targetSurface: string
): boolean {
  const left = expandSurfaceTags(config, seedSurface);
  const right = expandSurfaceTags(config, targetSurface);
  for (const tag of left) {
    if (right.has(tag)) return true;
  }
  return false;
}
