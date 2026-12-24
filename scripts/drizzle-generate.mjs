#!/usr/bin/env node
// `pnpm --filter @jovie/web drizzle:generate`: run drizzle-kit generate with
// the caller's arguments, number the new migration after every existing one,
// then prune schema snapshots past the retention cap.

import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  journalTags,
  renumberGeneratedMigration,
} from './lib/drizzle-migration-numbering.mjs';
import { pruneSnapshots } from './lib/drizzle-snapshot-retention.mjs';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const tagsBefore = journalTags(root);
const result = spawnSync(
  resolve(root, 'apps/web/node_modules/.bin/drizzle-kit'),
  ['generate', ...process.argv.slice(2)],
  { cwd: resolve(root, 'apps/web'), stdio: 'inherit' }
);
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);
const renumbered = renumberGeneratedMigration(root, tagsBefore);
if (renumbered)
  console.log(
    `[drizzle-generate] renumbered ${renumbered.from} to ${renumbered.to}`
  );
for (const path of pruneSnapshots(root))
  console.log(`[drizzle-generate] pruned superseded snapshot ${path}`);
