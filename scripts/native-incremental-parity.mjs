#!/usr/bin/env node
/**
 * Prove native incremental matches cold on selected mutations (local only).
 * Writes exit codes and STDERR paths to the log file; do not pipe typecheck.
 */
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  clearNativeIncrementalCache,
  prepareNativeIncremental,
} from './lib/native-incremental-buildinfo.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WEB = resolve(ROOT, 'apps/web');
const DISPATCHER = resolve(ROOT, 'scripts/typecheck-compiler.mjs');
const LOG =
  process.argv[2] ?? resolve(ROOT, '.cache/native-incremental-parity.log');
const BUTTON_CONTRACT = resolve(ROOT, 'packages/ui/atoms/button-contract.ts');

const FORWARDED = [
  '-p',
  'tsconfig.typecheck.json',
  '--noEmit',
  '--incremental',
  '--tsBuildInfoFile',
  '.cache/tsbuildinfo',
];

function run(label, env = {}) {
  const stderrPath = `${LOG}.${label}.stderr`;
  const result = spawnSync(process.execPath, [DISPATCHER, ...FORWARDED], {
    cwd: WEB,
    env: { ...process.env, ...env },
    encoding: 'utf8',
  });
  writeFileSync(stderrPath, `${result.stdout ?? ''}${result.stderr ?? ''}`);
  const line = `${label}\texit=${result.status ?? 'null'}`;
  writeFileSync(LOG, `${readLog()}${line}\n`);
  return { status: result.status, stderrPath };
}

function readLog() {
  try {
    return readFileSync(LOG, 'utf8');
  } catch {
    return '';
  }
}

function warm() {
  clearNativeIncrementalCache(WEB);
  rmSync(resolve(WEB, '.cache/tsbuildinfo'), { force: true });
  const cold = run('warm_prime_cold', { JOVIE_TYPECHECK_NATIVE_COLD: '1' });
  const inc = run('warm_prime_incremental');
  return { cold, inc };
}

function backup(path) {
  const copy = `${path}.parity-bak`;
  writeFileSync(copy, readFileSync(path, 'utf8'));
  return copy;
}

function restore(copy, path) {
  writeFileSync(path, readFileSync(copy, 'utf8'));
  rmSync(copy, { force: true });
}

mkdirSync(dirname(LOG), { recursive: true });
writeFileSync(LOG, 'native-incremental-parity\n');

warm();

// Cross-file: narrow ButtonVariant so primary buttons fail in web importers.
const contractBackup = backup(BUTTON_CONTRACT);
const contractText = readFileSync(BUTTON_CONTRACT, 'utf8');
writeFileSync(
  BUTTON_CONTRACT,
  contractText.replace(
    'export type ButtonVariant = (typeof BUTTON_VARIANT_NAMES)[number];',
    'export type ButtonVariant = Exclude<(typeof BUTTON_VARIANT_NAMES)[number], "primary">;'
  )
);
const crossCold = run('cross_file_cold', { JOVIE_TYPECHECK_NATIVE_COLD: '1' });
run('cross_file_incremental');
restore(contractBackup, BUTTON_CONTRACT);
run('cross_file_revert_clean_incremental');

// Local-only seed file with importer.
const seedDir = resolve(WEB, 'lib/parity-seed');
mkdirSync(seedDir, { recursive: true });
const seedFile = resolve(seedDir, 'native-inc-parity-export.ts');
const seedConsumer = resolve(seedDir, 'native-inc-parity-consumer.ts');
writeFileSync(seedFile, 'export type ParityExport = { readonly ok: true };\n');
writeFileSync(
  seedConsumer,
  "import type { ParityExport } from './native-inc-parity-export';\nexport const x: ParityExport = { ok: true };\n"
);
run('seed_warm_incremental');

writeFileSync(seedFile, 'export type ParityExport = { readonly ok: false };\n');
run('seed_type_mismatch_incremental');
run('seed_type_mismatch_cold', { JOVIE_TYPECHECK_NATIVE_COLD: '1' });

const seedFileBackup = backup(seedFile);
rmSync(seedFile, { force: true });
run('seed_delete_export_incremental');
restore(seedFileBackup, seedFile);

const renamed = resolve(seedDir, 'native-inc-parity-consumer-renamed.ts');
if (existsSync(seedConsumer)) renameSync(seedConsumer, renamed);
run('seed_rename_consumer_incremental');
if (existsSync(renamed)) renameSync(renamed, seedConsumer);

rmSync(seedDir, { recursive: true, force: true });

// Corrupt native buildinfo
const plan = prepareNativeIncremental({
  cwd: WEB,
  projectPath: resolve(WEB, 'tsconfig.typecheck.json'),
  repoRoot: ROOT,
  env: {},
});
if (plan) {
  run('before_corrupt_warm');
  writeFileSync(plan.buildInfoFile, 'corrupt-buildinfo-json');
  run('corrupt_buildinfo_incremental');
  clearNativeIncrementalCache(WEB);
}

// Error then unchanged rerun still fails
const stickyBackup = backup(BUTTON_CONTRACT);
writeFileSync(
  BUTTON_CONTRACT,
  readFileSync(BUTTON_CONTRACT, 'utf8').replace(
    'export type ButtonVariant = (typeof BUTTON_VARIANT_NAMES)[number];',
    'export type ButtonVariant = Exclude<(typeof BUTTON_VARIANT_NAMES)[number], "primary">;'
  )
);
run('sticky_error_first_incremental');
run('sticky_error_second_unchanged_incremental');
run('sticky_error_third_unchanged_incremental');
restore(stickyBackup, BUTTON_CONTRACT);

// Concurrent incremental runs (no singleflight)
const a = spawnSync(process.execPath, [DISPATCHER, ...FORWARDED], {
  cwd: WEB,
  env: process.env,
  encoding: 'utf8',
});
const b = spawnSync(process.execPath, [DISPATCHER, ...FORWARDED], {
  cwd: WEB,
  env: process.env,
  encoding: 'utf8',
});
writeFileSync(
  LOG,
  `${readLog()}concurrent_a=${a.status}\tconcurrent_b=${b.status}\n`
);

console.log(`parity log: ${LOG}`);
console.log(`cross_file_cold=${crossCold.status}`);
process.exit(crossCold.status === 2 ? 0 : 1);
