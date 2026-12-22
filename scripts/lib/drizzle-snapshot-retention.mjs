// Drizzle snapshot retention (repo hygiene, JOV-6671 / JOV-17838).
//
// drizzle-kit writes a ~1.3 MiB full-schema snapshot per migration and reads
// only the newest. `drizzle:generate` prunes past the cap, and
// repo-hygiene-guard fails a PR that adds a snapshot while the tree is over
// it. A change that adds no snapshot is never blamed for the backlog. Policy:
// docs/ci/repository-health.md.

import { readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { MAX_RETAINED_DRIZZLE_SNAPSHOTS } from './repo-hygiene-limits.mjs';

export const DRIZZLE_META_DIR = 'apps/web/drizzle/migrations/meta';
const SNAPSHOT_NAME = /^\d+_snapshot\.json$/;

const isSnapshotPath = path =>
  path.startsWith(`${DRIZZLE_META_DIR}/`) &&
  SNAPSHOT_NAME.test(path.slice(DRIZZLE_META_DIR.length + 1));

const migrationNumber = path => Number.parseInt(path.split('/').at(-1), 10);

/** Snapshots past the cap, oldest first. Anything else in `paths` is ignored. */
export function supersededSnapshots(
  paths,
  cap = MAX_RETAINED_DRIZZLE_SNAPSHOTS
) {
  const snapshots = [...new Set(paths)]
    .filter(isSnapshotPath)
    .sort((a, b) => migrationNumber(a) - migrationNumber(b));
  return snapshots.slice(0, Math.max(0, snapshots.length - cap));
}

/** Blocking errors for a change that adds a snapshot and leaves too many. */
export function snapshotRetentionErrors({
  addedPaths,
  trackedPaths,
  cap = MAX_RETAINED_DRIZZLE_SNAPSHOTS,
}) {
  if (!addedPaths.some(isSnapshotPath)) return [];
  const superseded = supersededSnapshots(trackedPaths, cap);
  if (superseded.length === 0) return [];
  const misnumbered = superseded.filter(path => addedPaths.includes(path));
  if (misnumbered.length > 0) {
    return [
      `${misnumbered.join(' ')}: this change's schema snapshot is numbered below older ones, so the next generate would ignore it. Keep it, and renumber the migration's SQL, snapshot and journal tag past the newest migration.`,
    ];
  }
  return [
    `${DRIZZLE_META_DIR}: ${superseded.length + cap} schema snapshots tracked (cap ${cap}) and this change adds one; only the newest is read, so remove the oldest: git rm ${superseded.join(' ')}`,
  ];
}

/** Delete snapshots past the cap from the worktree; returns removed paths. */
export function pruneSnapshots(root, cap = MAX_RETAINED_DRIZZLE_SNAPSHOTS) {
  const paths = readdirSync(join(root, DRIZZLE_META_DIR)).map(
    name => `${DRIZZLE_META_DIR}/${name}`
  );
  const removed = supersededSnapshots(paths, cap);
  for (const path of removed) rmSync(join(root, path));
  return removed;
}
