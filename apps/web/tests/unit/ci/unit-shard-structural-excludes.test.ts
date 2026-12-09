import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { listWebUnitShardStructuralCiExcludes } from '../../../../../scripts/lib/web-unit-shard-structural-ci-excludes.mjs';

const webRoot = path.resolve(__dirname, '../../..');

describe('unit shard structural CI excludes', () => {
  it('keeps merge-queue Playwright receipt in unit shards only', () => {
    const excludes = listWebUnitShardStructuralCiExcludes(webRoot);
    expect(excludes).toContain(
      'tests/unit/ci/ios-testflight-authorization.test.ts'
    );
    expect(excludes).not.toContain(
      'tests/unit/ci/playwright-artifact-secrets.test.ts'
    );
  });

  it('wires excludes into vitest.config.fast.mts', () => {
    const config = readFileSync(
      path.join(webRoot, 'vitest.config.fast.mts'),
      'utf8'
    );
    expect(config).toContain('listWebUnitShardStructuralCiExcludes');
    expect(config).toContain('structuralCiUnitExcludes');
  });
});
