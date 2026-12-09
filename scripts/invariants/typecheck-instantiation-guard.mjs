#!/usr/bin/env node
/**
 * Structural gate: generic Zod schema factories are a known tsc hotspot
 * (variance comparisons on z.ZodSchema<T>). Prefer explicit per-schema validators.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const TYPECHECK_INSTANTIATION_GUARD_ID = 'JOV-INV-049';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SCHEMA_DIR = resolve(ROOT, 'apps/web/lib/validation/schemas');
const FORBIDDEN = [
  {
    pattern: /function\s+createValidator\s*</,
    message: 'generic createValidator factories',
  },
  {
    pattern: /:\s*z\.ZodSchema\s*</,
    message:
      'z.ZodSchema<T> parameter types (use z.ZodType or per-schema parsers)',
  },
];

function main() {
  const errors = [];
  for (const file of readdirSync(SCHEMA_DIR)) {
    if (!file.endsWith('.ts')) continue;
    const path = join(SCHEMA_DIR, file);
    const source = readFileSync(path, 'utf8');
    for (const rule of FORBIDDEN) {
      if (rule.pattern.test(source)) {
        errors.push(`${path}: ${rule.message}`);
      }
    }
  }

  if (errors.length) {
    console.error(
      `${TYPECHECK_INSTANTIATION_GUARD_ID} failed:\n- ${errors.join('\n- ')}`
    );
    process.exit(1);
  }
  console.log(`${TYPECHECK_INSTANTIATION_GUARD_ID} ok`);
}

main();
