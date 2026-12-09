import 'server-only';

import { readFile } from 'node:fs/promises';
import type { GrowthBoardRow } from '@/components/features/admin/growth-board/GrowthBoard';
import { resolveAppPath, resolveMonorepoPath } from '@/lib/filesystem-paths';

const registry = ['canon', 'growth-loops.jsonl'] as const;

export async function loadCompanyGrowthBoard(): Promise<
  readonly GrowthBoardRow[]
> {
  const staged = resolveAppPath('runtime-data', ...registry);
  const source = await readFile(
    /* turbopackIgnore: true */ staged,
    'utf8'
  ).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
    const local = resolveMonorepoPath(...registry);
    return readFile(/* turbopackIgnore: true */ local, 'utf8');
  });

  const [, ...entries] = source
    .trim()
    .split('\n')
    .filter(line => line.trim());
  const loops = entries.map((line): { id: string; status: string } =>
    JSON.parse(line)
  );

  return [
    ...loops
      .filter(loop => loop.status === 'live' || loop.status === 'pilot')
      .map(({ id }) => ({
        id,
        name: id
          .replaceAll('-', ' ')
          .replace(/^./, letter => letter.toUpperCase()),
      })),
    {
      id: 'ads-retargeting',
      name: 'Retargeting ads',
      decision: { label: 'Held' },
    },
    {
      id: 'ads-prospecting',
      name: 'Prospecting ads',
      decision: { label: 'Locked' },
    },
  ];
}
