#!/usr/bin/env node

/**
 * Versioning integrity audit.
 * Validates:
 * - CalVer aligns with current UTC calendar month/year
 * - All package versions match version.json
 * - CHANGELOG latest release equals current version
 *
 * Pass --now <ISO timestamp> to replay the check at a fixed instant.
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const __dirname = dirname(fileURLToPath(import.meta.url));
// JOVIE_RELEASE_ROOT: see scripts/desktop-release-guard.mjs — lets the
// desktop-release workflow run this main-side tooling over the certified
// release tree. Unset = operate on the tree this script is checked out in.
const ROOT = process.env.JOVIE_RELEASE_ROOT ?? join(__dirname, '..');
const VERSION_PATTERN = /^(\d{2})\.(1[0-2]|[1-9])\.(\d+)$/;
const { values } = parseArgs({ options: { now: { type: 'string' } } });
const now = values.now === undefined ? new Date() : new Date(values.now);
if (Number.isNaN(now.getTime())) {
  console.error('[version-check] --now must be a valid timestamp.');
  process.exit(1);
}

const errors = [];

const currentVersion = JSON.parse(
  readFileSync(join(ROOT, 'version.json'), 'utf-8')
).version;
const parsed = currentVersion.match(VERSION_PATTERN);
if (!parsed) {
  errors.push(
    `version.json version "${currentVersion}" is not valid YY.M.PATCH.`
  );
} else {
  const year = Number(parsed[1]);
  const month = Number(parsed[2]);
  const yy = now.getUTCFullYear() % 100;
  const mm = now.getUTCMonth() + 1;
  // Stamping is main-only and happens post-merge, so version.json lawfully
  // lags the calendar between a UTC month rollover and the first release of
  // the new month. Accept the previous month as a grace window; anything
  // older is real CalVer drift (broke every branch on 2026-07-01 while main
  // still read 26.6.x).
  const prev = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)
  );
  const prevYy = prev.getUTCFullYear() % 100;
  const prevMm = prev.getUTCMonth() + 1;
  const matchesCurrent = year === yy && month === mm;
  const matchesPrevious = year === prevYy && month === prevMm;

  if (!matchesCurrent && !matchesPrevious) {
    errors.push(
      `version.json (${currentVersion}) does not match current UTC calendar (${yy}.${mm}.x) or the previous month (${prevYy}.${prevMm}.x).`
    );
  }
}

const workspacePackageJsons = ['apps', 'packages']
  .flatMap(scope =>
    readdirSync(join(ROOT, scope), { withFileTypes: true })
      .filter(entry => entry.isDirectory())
      .map(entry => `${scope}/${entry.name}/package.json`)
      .filter(rel => {
        const abs = join(ROOT, rel);
        if (!existsSync(abs)) return false;
        try {
          const content = readFileSync(abs, 'utf-8');
          return /^(\s*)"version":\s*"/m.test(content);
        } catch {
          return false;
        }
      })
  )
  .sort();

for (const rel of ['package.json', ...workspacePackageJsons]) {
  const version = JSON.parse(readFileSync(join(ROOT, rel), 'utf-8')).version;
  if (version !== currentVersion) {
    errors.push(
      `${rel} version (${version}) does not match version.json (${currentVersion}).`
    );
  }
}

const versionFile = readFileSync(join(ROOT, 'VERSION'), 'utf-8').trim();
if (versionFile !== currentVersion) {
  errors.push(
    `VERSION (${versionFile}) does not match version.json (${currentVersion}).`
  );
}

const changelog = readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf-8');

const releaseMatches = [
  ...changelog.matchAll(
    /^## \[(\d{2}\.(?:1[0-2]|[1-9])\.\d+)\] - (\d{4}-\d{2}-\d{2})$/gm
  ),
];
if (releaseMatches.length === 0) {
  errors.push('CHANGELOG.md has no released versions.');
} else {
  const latestReleased = releaseMatches[0][1];
  if (latestReleased !== currentVersion) {
    errors.push(
      `Latest CHANGELOG release (${latestReleased}) does not match version.json (${currentVersion}).`
    );
  }
}

if (errors.length > 0) {
  console.error('Versioning audit failed:');
  for (const error of errors) {
    console.error(`- ${error}`);
  }
  process.exit(1);
}

console.log('Versioning audit passed.');
