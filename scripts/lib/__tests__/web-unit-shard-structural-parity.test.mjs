import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { describe, it } from 'node:test';
import {
  listWebUnitShardStructuralCiExcludes,
  UNIT_SHARD_ONLY_CI_UNIT_TESTS,
} from '../web-unit-shard-structural-ci-excludes.mjs';

describe('web unit shard / structural lane parity', () => {
  it('peels every tests/unit/ci contract the structural directory run covers', () => {
    const webRoot = 'apps/web';
    const allCi = execFileSync('git', ['ls-files', '--', 'tests/unit/ci'], {
      cwd: webRoot,
      encoding: 'utf8',
    })
      .split('\n')
      .map(line => line.trim())
      .filter(line => /\.test\.(?:ts|tsx)$/u.test(line));
    const peeled = new Set(listWebUnitShardStructuralCiExcludes(webRoot));
    const allow = new Set(UNIT_SHARD_ONLY_CI_UNIT_TESTS);
    for (const file of allCi) {
      if (allow.has(file)) continue;
      assert.ok(
        peeled.has(file),
        `expected ${file} in unit-shard structural excludes`
      );
    }
  });
});
