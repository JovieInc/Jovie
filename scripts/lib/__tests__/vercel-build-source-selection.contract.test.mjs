import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildAffectedTestPlan } from '../../run-affected-tests.mjs';
import { VERCEL_BUILD_SOURCE_INPUTS } from '../vercel-build-source-test-producers.mjs';

// JOV-17307: PR #29407 added a postbuild helper that .vercelignore stripped.
// PR CI passed because affected-test selection never picked the Vercel
// build-source closure test, which reads its inputs from disk; the merge group
// full suite caught it and ejected the PR. Build inputs must select the test.
const CLOSURE_TEST = 'apps/web/scripts/vercel-build-source-closure.test.mjs';
const ROOT = resolve(import.meta.dirname, '../../..');

describe('Vercel build-source closure selection', () => {
  it.each([
    ['.vercelignore'],
    ['apps/web/scripts/standalone-alias-hydration.mjs'],
    ['apps/web/scripts/sync-standalone-assets.mjs'],
  ])('runs the closure test on a PR that changes only %s', file => {
    const plan = buildAffectedTestPlan([file]);

    expect(plan.mode).toBe('selected');
    expect(plan.selectedTests).toEqual([CLOSURE_TEST]);
  });

  it('adds nothing for docs', () => {
    expect(buildAffectedTestPlan(['README.md']).mode).toBe('none');
  });

  it('lists exactly the build scripts .vercelignore keeps', () => {
    const kept = readFileSync(resolve(ROOT, '.vercelignore'), 'utf8')
      .split('\n')
      .map(line => line.trim())
      .filter(line => /^!apps\/web\/scripts\/[^/*]+\.[cm]?js$/u.test(line))
      .map(line => line.slice(1));

    expect([...VERCEL_BUILD_SOURCE_INPUTS].sort()).toEqual(
      [...new Set(['.vercelignore', 'apps/web/package.json', ...kept])].sort()
    );
  });
});
