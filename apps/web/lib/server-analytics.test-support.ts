import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

export async function countProductionCallSites(
  directory: string
): Promise<number> {
  let count = 0;

  for (const item of await readdir(directory, { withFileTypes: true })) {
    const entry = item.name;
    if (['.next', 'coverage', 'node_modules'].includes(entry)) continue;
    const path = join(directory, entry);
    if (item.isDirectory()) {
      count += await countProductionCallSites(path);
      continue;
    }
    if (!/\.(?:ts|tsx)$/.test(entry) || /\.test\.|\.spec\./.test(entry)) {
      continue;
    }
    if (path.endsWith(join('lib', 'server-analytics.ts'))) continue;

    count +=
      (await readFile(path, 'utf8')).match(/\btrackServerEvent\s*\(/g)
        ?.length ?? 0;
  }

  return count;
}
