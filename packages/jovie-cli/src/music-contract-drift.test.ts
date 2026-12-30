import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

import { MUSIC_DEGRADED_REASONS, MUSIC_DEGRADED_SOURCES } from './music.js';

/*
 * The CLI ships on its own and copies
 * apps/web/lib/music-resolver/degraded-contract.ts. This fails the moment the
 * public degraded sources or reasons change without the CLI type.
 */
const contract = await readFile(
  new URL(
    '../../../apps/web/lib/music-resolver/degraded-contract.ts',
    import.meta.url
  ),
  'utf8'
);

function exported(name: string): string[] {
  const match = new RegExp(`export const ${name} = \\[([^\\]]+)\\]`).exec(
    contract
  );
  if (!match) throw new Error(`degraded-contract.ts no longer exports ${name}`);
  return [...match[1]!.matchAll(/'([^']*)'/g)].map(hit => hit[1]!);
}

describe('music resolve contract drift', () => {
  it('keeps the same degraded sources and reasons', () => {
    expect(exported('MUSIC_DEGRADED_SOURCES')).toEqual([
      ...MUSIC_DEGRADED_SOURCES,
    ]);
    expect(exported('MUSIC_DEGRADED_REASONS')).toEqual([
      ...MUSIC_DEGRADED_REASONS,
    ]);
  });
});
