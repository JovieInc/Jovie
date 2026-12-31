#!/usr/bin/env node
/**
 * Factory ratchet registry check (CAMT-90).
 * --check  fail if a ratchet is unregistered, a named metric is missing, or a live metric is older than its SLA
 * --write  rebuild .github/factory/ratchets.json and docs/metrics/factory-ratchets-latest.json
 * --emit   rewrite the board/Ovie snapshot from the committed registry
 */
import { writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  buildRegistry,
  checkRegistry,
  EMIT_PATH,
  emitRegistry,
  loadRegistry,
  serializeEmit,
  writeRegistry,
} from './lib/factory-ratchet-registry.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export function main(argv = process.argv.slice(2), repoRoot = ROOT) {
  const write = argv.includes('--write');
  const emit = argv.includes('--emit');
  if (write) {
    const registry = buildRegistry(repoRoot);
    writeRegistry(repoRoot, registry);
  } else if (emit) {
    const registry = loadRegistry(repoRoot);
    writeFileSync(
      join(repoRoot, EMIT_PATH),
      serializeEmit(emitRegistry(registry, repoRoot))
    );
  }
  const errors = checkRegistry(repoRoot);
  if (errors.length > 0) {
    for (const error of errors) process.stderr.write(`${error}\n`);
    process.stderr.write(`factory-ratchet-registry: FAIL (${errors.length})\n`);
    return 1;
  }
  process.stdout.write('factory-ratchet-registry: ok\n');
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(main());
}
