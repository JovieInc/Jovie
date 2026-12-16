import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function missingPaths(canon, scripts, exists = existsSync) {
  const paths = new Set(
    [...canon.matchAll(/`(scripts\/[\w./-]+)`/g)].map(m => m[1])
  );
  const missing = [];
  for (const [, name] of canon.matchAll(/`pnpm ([\w:-]+)`/g)) {
    const path = scripts[name]?.match(/^node (scripts\/[\w./-]+)(?: |$)/)?.[1];
    if (path) paths.add(path);
    else missing.push(`pnpm ${name}`);
  }
  return [...missing, ...[...paths].filter(path => !exists(path))];
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const canon = readFileSync(process.argv[2], 'utf8');
  const { scripts } = JSON.parse(readFileSync('package.json', 'utf8'));
  const missing = missingPaths(canon, scripts);
  if (missing.length)
    throw new Error(`Missing canon targets: ${missing.join(', ')}`);
}
