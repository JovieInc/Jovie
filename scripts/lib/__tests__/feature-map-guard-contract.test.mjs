import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SOURCE_GUARDS } from '../../ci-fast-lanes.mjs';

const REPO_ROOT = resolve(import.meta.dirname, '..', '..', '..');

describe('feature-map product guard', () => {
  it('points at node:test coverage and is not PR-only', () => {
    const guard = SOURCE_GUARDS.find(item => item.id === 'feature-map');
    expect(guard.prOnly).toBe(false);
    expect(
      readFileSync(
        join(REPO_ROOT, 'scripts/feature-map/check.test.mjs'),
        'utf8'
      ),
      'feature-map'
    ).toContain("from 'node:test'");
  });
});
