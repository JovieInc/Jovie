#!/usr/bin/env node
// Fail a PR that changes a mapped feature without updating its entry.
// Unmapped product files live on a shrink-only gap baseline.

import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  announceShrink,
  tightenBaseline,
} from '../lib/shrink-only-baseline.mjs';
import {
  BASELINE_PATH,
  changedFiles,
  evaluateFeatureMap,
  MAP_PATH,
  readBaseJson,
  readJson,
  resolveBase,
  walkProductFiles,
} from './lib.mjs';

/**
 * Skip or fail before reading map files. Map not on base yet: pass when HEAD
 * lacks the map (bootstrap/main-only checkout). Partial HEAD (baseline without
 * map) is treated like missing map.
 *
 * @param {string} root
 * @param {string | null} base
 * @returns {(ReturnType<typeof evaluateFeatureMap> & {
 *   base?: string | null,
 *   bootstrap?: boolean,
 *   skipped?: string
 * }) | null}
 */
function preLandSkip(root, base) {
  const baseMap = base ? readBaseJson(root, base, MAP_PATH) : null;
  const headMap = existsSync(join(root, MAP_PATH));
  const headBaseline = existsSync(join(root, BASELINE_PATH));

  if (!baseMap) {
    if (!headMap) {
      return {
        ok: true,
        errors: [],
        gaps: {},
        growth: [],
        shrink: [],
        bootstrap: true,
        base,
        skipped: 'feature-map-not-on-base',
      };
    }
    if (!headBaseline) {
      return {
        ok: false,
        errors: [`${BASELINE_PATH} missing on HEAD`],
        gaps: {},
        growth: [],
        shrink: [],
        bootstrap: false,
        base,
      };
    }
    return null;
  }

  if (!headMap || !headBaseline) {
    return {
      ok: false,
      errors: [
        `feature map artifacts missing on HEAD (${MAP_PATH}, ${BASELINE_PATH})`,
      ],
      gaps: {},
      growth: [],
      shrink: [],
      bootstrap: false,
      base,
    };
  }
  return null;
}

/**
 * @param {{ root?: string, base?: string, tighten?: boolean }} [options]
 * @returns {ReturnType<typeof evaluateFeatureMap> & {
 *   base?: string | null,
 *   bootstrap?: boolean,
 *   skipped?: string,
 *   tightened?: unknown
 * }}
 */
export function runCheck({
  root = process.cwd(),
  base: requestedBase,
  tighten = false,
} = {}) {
  const base = resolveBase(root, requestedBase);
  const skipped = preLandSkip(root, base);
  if (skipped) {
    if (skipped.ok) announceShrink('feature-map-gaps', skipped.shrink);
    return skipped;
  }

  const map = readJson(join(root, MAP_PATH));
  const baseline = readJson(join(root, BASELINE_PATH));
  const files = walkProductFiles(root);
  const baseMap = base ? readBaseJson(root, base, MAP_PATH) : null;
  const bootstrap = !baseMap;
  const changed = base ? changedFiles(root, base) : [];
  const result = evaluateFeatureMap({
    root,
    map,
    baseline,
    files,
    changed,
    baseMap,
    bootstrap,
  });

  if (tighten) {
    const next = tightenBaseline(result.gaps, baseline);
    writeFileSync(
      join(root, BASELINE_PATH),
      `${JSON.stringify(next.baseline, null, 2)}\n`
    );
    return { ...result, tightened: next.tightened, base, bootstrap };
  }

  announceShrink('feature-map-gaps', result.shrink);
  return { ...result, base, bootstrap };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const tighten = process.argv.includes('--tighten');
  const baseFlag = process.argv.indexOf('--base');
  const base = baseFlag >= 0 ? process.argv[baseFlag + 1] : undefined;
  try {
    const result = runCheck({ base, tighten });
    if (!result.ok) {
      for (const error of result.errors) console.error(`::error::${error}`);
      process.exitCode = 1;
    } else {
      console.log(
        JSON.stringify({
          ok: true,
          bootstrap: result.bootstrap,
          base: result.base,
          gaps: Object.keys(result.gaps).length,
          ...(result.skipped ? { skipped: result.skipped } : {}),
        })
      );
    }
  } catch (error) {
    console.error(`::error::${error instanceof Error ? error.message : error}`);
    process.exitCode = 1;
  }
}
