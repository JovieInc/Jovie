import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../../../'
);

describe('MKT-D20 no artist-face album art on marketing', () => {
  it('fails CI on a face-led, unlisted or unclassified marketing image', () => {
    const result = spawnSync(
      'node',
      ['--test', 'scripts/invariants/art-direction/no-face-art.test.mjs'],
      { cwd: REPO_ROOT, encoding: 'utf8' }
    );
    expect(result.status, result.stderr || result.stdout).toBe(0);
  });
});
