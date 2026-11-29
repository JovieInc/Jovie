import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface CatalogEntry {
  readonly id: string;
  readonly route: string;
  readonly viewport: string;
  readonly consumers: readonly string[];
  readonly capturedAt?: string;
  readonly gitSha?: string;
  readonly publicExportPath?: string;
}

const FULL_SHA = /^[0-9a-f]{40}$/i;

export function readCatalog(root: string): CatalogEntry[] {
  return JSON.parse(
    readFileSync(join(root, 'screenshot-catalog/current/manifest.json'), 'utf8')
  ) as CatalogEntry[];
}

/**
 * A registry image is truthful when the capture pipeline recorded where and
 * when it came from (route, viewport, commit) and the exported file exists.
 * Returns the problems; empty means valid.
 */
export function provenanceProblems(
  root: string,
  id: string,
  catalog: readonly CatalogEntry[]
): string[] {
  const entry = catalog.find(candidate => candidate.id === id);
  if (!entry) return [`${id}: not in the screenshot catalog manifest`];
  const problems: string[] = [];
  if (!entry.consumers.includes('marketing-export')) {
    problems.push(`${id}: not tagged marketing-export`);
  }
  if (!entry.route?.startsWith('/')) problems.push(`${id}: no capture route`);
  if (!entry.viewport) problems.push(`${id}: no capture viewport`);
  if (!entry.capturedAt) problems.push(`${id}: no capturedAt`);
  if (!entry.gitSha || !FULL_SHA.test(entry.gitSha)) {
    problems.push(`${id}: no full capture commit sha`);
  }
  const exportPath = entry.publicExportPath;
  if (
    !exportPath ||
    !existsSync(join(root, 'public/product-screenshots', exportPath))
  ) {
    problems.push(`${id}: exported image missing (${exportPath ?? 'none'})`);
  }
  return problems;
}
