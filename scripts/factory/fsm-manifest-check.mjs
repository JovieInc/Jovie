#!/usr/bin/env node
/**
 *   node scripts/factory/fsm-manifest-check.mjs
 *
 * Fails when scripts/factory/fsm-manifest.json drifts from
 * docs/metrics/stage-manifest.json or breaks FSM invariants.
 */
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkFsmManifest } from '../lib/factory-fsm-manifest.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const errors = checkFsmManifest(repoRoot);
for (const error of errors) console.error(`[factory-fsm] ✗ ${error}`);
if (errors.length) process.exitCode = 1;
else console.log('[factory-fsm] ✓ manifest aligned with stage registry');
