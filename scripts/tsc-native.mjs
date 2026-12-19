#!/usr/bin/env node
/** `tsc` for typecheck scripts, run on the native TypeScript checker (JOV-17652). */
import { spawnSync } from 'node:child_process';
import { resolveNativeTsc } from './lib/native-tsc.mjs';

const resolved = resolveNativeTsc();
if (resolved.error) {
  console.error(`[tsc-native] ${resolved.error}`);
  process.exit(1);
}
const args = process.argv.slice(2);
if (process.platform !== 'win32' && typeof process.execve === 'function') {
  process.execve(
    resolved.executable,
    [resolved.executable, ...args],
    process.env
  );
}
const result = spawnSync(resolved.executable, args, { stdio: 'inherit' });
if (result.error) {
  console.error(`[tsc-native] ${result.error.message}`);
  process.exit(1);
}
process.exit(result.status ?? 1);
