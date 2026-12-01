/**
 * Billing journey mutation critical sets (ONB-101).
 *
 * Loads scripts/billing-mutation-journeys.json. 100% mutation coverage for a
 * journey means every valid Stryker mutant in that journey's criticalFiles is
 * killed. Opt-in via scripts/billing-mutation-suite.mjs — not a merge-queue
 * required check.
 */

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(here, '../..');
export const JOURNEYS_MANIFEST_PATH = join(
  REPO_ROOT,
  'scripts/billing-mutation-journeys.json'
);

/** @typedef {{
 *   title: string,
 *   enforceAfter: string,
 *   scope: 'high-risk' | 'all',
 *   criticalFiles: string[],
 *   adjacentFiles?: string[],
 *   sameAs?: string,
 * }} BillingMutationJourney */

/** @typedef {{
 *   schemaVersion: number,
 *   note?: string,
 *   tooling?: Record<string, string>,
 *   sequencing?: {
 *     payFirstAfter?: string,
 *     otherJourneysAfter?: string,
 *   },
 *   journeys: Record<string, BillingMutationJourney>,
 * }} BillingMutationJourneysManifest */

/**
 * @param {string} [manifestPath]
 * @returns {BillingMutationJourneysManifest}
 */
export function loadBillingMutationJourneys(
  manifestPath = JOURNEYS_MANIFEST_PATH
) {
  const raw = readFileSync(manifestPath, 'utf8');
  const parsed = JSON.parse(raw);
  if (parsed?.schemaVersion !== 1 || !parsed?.journeys) {
    throw new Error(
      `billing-mutation-journeys: expected schemaVersion 1 with journeys at ${manifestPath}`
    );
  }
  return parsed;
}

/**
 * @param {BillingMutationJourneysManifest} manifest
 * @returns {string[]}
 */
export function listBillingMutationJourneyIds(manifest) {
  return Object.keys(manifest.journeys).sort();
}

/**
 * @param {BillingMutationJourneysManifest} manifest
 * @param {string} journeyId
 * @returns {BillingMutationJourney}
 */
export function getBillingMutationJourney(manifest, journeyId) {
  const journey = manifest.journeys[journeyId];
  if (!journey) {
    const known = listBillingMutationJourneyIds(manifest).join(', ');
    throw new Error(
      `Unknown billing mutation journey "${journeyId}". Known: ${known}`
    );
  }
  return journey;
}

/**
 * Resolve the critical file list for a journey (deduped, stable order).
 * @param {BillingMutationJourney} journey
 * @returns {string[]}
 */
export function criticalFilesForJourney(journey) {
  return [...new Set(journey.criticalFiles ?? [])];
}

/**
 * @param {string[]} repoRelativePaths
 * @param {string} [repoRoot]
 * @returns {{ missing: string[], present: string[] }}
 */
export function assertJourneyFilesExist(
  repoRelativePaths,
  repoRoot = REPO_ROOT
) {
  /** @type {string[]} */
  const missing = [];
  /** @type {string[]} */
  const present = [];
  for (const rel of repoRelativePaths) {
    if (!rel.startsWith('apps/web/')) {
      missing.push(`${rel} (must be under apps/web/)`);
      continue;
    }
    const abs = join(repoRoot, rel);
    if (existsSync(abs)) present.push(rel);
    else missing.push(rel);
  }
  return { missing, present };
}

/**
 * Validate every journey's critical (+ adjacent) paths exist.
 * @param {BillingMutationJourneysManifest} manifest
 * @param {string} [repoRoot]
 * @returns {{ ok: true } | { ok: false, errors: string[] }}
 */
export function validateBillingMutationJourneys(
  manifest,
  repoRoot = REPO_ROOT
) {
  /** @type {string[]} */
  const errors = [];
  for (const id of listBillingMutationJourneyIds(manifest)) {
    const journey = manifest.journeys[id];
    if (!journey.title || typeof journey.title !== 'string') {
      errors.push(`${id}: missing title`);
    }
    if (!['high-risk', 'all'].includes(journey.scope)) {
      errors.push(`${id}: scope must be high-risk|all`);
    }
    if (
      !Array.isArray(journey.criticalFiles) ||
      journey.criticalFiles.length === 0
    ) {
      errors.push(`${id}: criticalFiles must be a non-empty array`);
      continue;
    }
    if (journey.sameAs && !manifest.journeys[journey.sameAs]) {
      errors.push(`${id}: sameAs "${journey.sameAs}" is not a journey id`);
    }
    const files = [
      ...criticalFilesForJourney(journey),
      ...(journey.adjacentFiles ?? []),
    ];
    const { missing } = assertJourneyFilesExist(files, repoRoot);
    for (const m of missing) errors.push(`${id}: missing ${m}`);
  }
  return errors.length === 0 ? { ok: true } : { ok: false, errors };
}
