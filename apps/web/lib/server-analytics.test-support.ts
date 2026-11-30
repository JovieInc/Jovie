import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

export function countProductionCallSites(directory: string): number {
  let count = 0;

  for (const entry of readdirSync(directory)) {
    if (['.next', 'coverage', 'node_modules'].includes(entry)) continue;
    const path = join(directory, entry);
    const stat = statSync(path);
    if (stat.isDirectory()) {
      count += countProductionCallSites(path);
      continue;
    }
    if (!/\.(?:ts|tsx)$/.test(entry) || /\.test\.|\.spec\./.test(entry)) {
      continue;
    }
    if (path.endsWith(join('lib', 'server-analytics.ts'))) continue;

    count +=
      readFileSync(path, 'utf8').match(/\btrackServerEvent\s*\(/g)?.length ?? 0;
  }

  return count;
}
