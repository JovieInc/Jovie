#!/usr/bin/env node
/**
 * Factory heartbeat SLA check (CAMT-90).
 * Fails when a registered metric or loop lacks an SLA, or a live metric is
 * older than its SLA.
 */
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { checkHeartbeatSla } from './lib/factory-heartbeat-sla.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export function main(argv = process.argv.slice(2), repoRoot = ROOT) {
  const errors = checkHeartbeatSla(repoRoot);
  if (errors.length > 0) {
    for (const error of errors) process.stderr.write(`${error}\n`);
    process.stderr.write(`factory-heartbeat-sla: FAIL (${errors.length})\n`);
    return 1;
  }
  process.stdout.write('factory-heartbeat-sla: ok\n');
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(main());
}
