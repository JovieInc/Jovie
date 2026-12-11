import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { inspectFiles } from './sync-output-buffer.mjs';

describe('sync output buffer invariant', () => {
  it('finds direct and imported synchronous unbounded commands', () => {
    const found = inspectFiles([
      {
        path: 'direct.mjs',
        source:
          "import { execFileSync } from 'node:child_process';\nexecFileSync('git', ['ls-files']);",
      },
      {
        path: 'alias.mjs',
        source:
          "import { spawnSync as run } from 'node:child_process';\nrun('rg', ['needle', '.']);",
      },
    ]);
    assert.deepEqual(found, [
      'alias.mjs:2:spawnSync',
      'direct.mjs:2:execFileSync',
    ]);
  });

  it('allows bounded commands and streaming APIs', () => {
    const found = inspectFiles([
      {
        path: 'bounded.mjs',
        source:
          "import { execFileSync } from 'node:child_process';\nexecFileSync('git', ['log'], { maxBuffer: 8 * 1024 * 1024 });",
      },
      {
        path: 'stream.mjs',
        source:
          "import { spawn } from 'node:child_process';\nspawn('git', ['ls-files']);",
      },
      {
        path: 'query.mjs',
        source:
          "import { execFileSync } from 'node:child_process';\nexecFileSync('git', ['status']);",
      },
    ]);
    assert.deepEqual(found, []);
  });
});
