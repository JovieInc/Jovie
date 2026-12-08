#!/usr/bin/env node
/**
 * Snapshot packages/ui exports + atom filenames for component governance.
 * Output: docs/design-system/component-inventory.generated.json
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const INDEX = join(ROOT, 'packages/ui/index.ts');
const ATOMS = join(ROOT, 'packages/ui/atoms');
const OUT = join(ROOT, 'docs/design-system/component-inventory.generated.json');

const exportNames = [
  ...readFileSync(INDEX, 'utf8').matchAll(/export\s+(?:type\s+)?\{([^}]+)\}/g),
].flatMap(match =>
  match[1]
    .split(',')
    .map(part =>
      part
        .trim()
        .split(/\s+as\s+/)[0]
        .trim()
    )
    .filter(Boolean)
);

const atomFiles = readdirSync(ATOMS)
  .filter(
    name =>
      name.endsWith('.tsx') &&
      !name.includes('.test.') &&
      !name.includes('.stories.')
  )
  .map(name => `packages/ui/atoms/${name}`)
  .sort();

const payload = {
  schema: 'jovie.component-inventory-snapshot/v1',
  generatedAt: new Date().toISOString(),
  packageExports: exportNames.sort(),
  atomFiles,
  humanInventory: 'docs/design-system/component-inventory.md',
};

writeFileSync(OUT, `${JSON.stringify(payload, null, 2)}\n`);
console.log(`[component-inventory-snapshot] wrote ${relative(ROOT, OUT)}`);
