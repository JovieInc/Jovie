import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  listWebUnitShardStructuralCiExcludes,
  UNIT_SHARD_ONLY_CI_UNIT_TESTS,
} from './web-unit-shard-structural-ci-excludes.mjs';

describe('web-unit-shard-structural-ci-excludes', () => {
  it('peels every tests/unit/ci contract except the merge-group Playwright receipt', () => {
    const excludes = listWebUnitShardStructuralCiExcludes('apps/web');
    assert.ok(excludes.length > 10);
    assert.ok(
      excludes.includes('tests/unit/ci/ios-testflight-authorization.test.ts')
    );
    for (const only of UNIT_SHARD_ONLY_CI_UNIT_TESTS) {
      assert.ok(!excludes.includes(only));
    }
  });
});
