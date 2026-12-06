// ci-lane: script-contract-vitest
import { describe, expect, it } from 'vitest';
import {
  changedTestFiles,
  HYGIENE_TOOLING,
  hygieneScanMode,
} from '../test-hygiene-scope.mjs';

describe('test-hygiene Aff PR scope', () => {
  it('keeps a full-tree scan when hygiene rules or baselines changed', () => {
    expect(
      hygieneScanMode(['scripts/lib/test-hygiene.mjs', 'apps/web/x.test.ts'])
    ).toBe('full');
    expect(hygieneScanMode(['scripts/lib/test-hygiene-landmines.mjs'])).toBe(
      'full'
    );
    expect(
      hygieneScanMode(['scripts/test-quality/test-hygiene-baseline.json'])
    ).toBe('full');
    expect(hygieneScanMode(['scripts/test-hygiene.mjs'])).toBe('changed');
    expect(hygieneScanMode(['scripts/lib/test-hygiene-scope.mjs'])).toBe(
      'changed'
    );
    expect(HYGIENE_TOOLING.test('scripts/ci-fast-lanes.mjs')).toBe(false);
  });

  it('scopes to changed test files for ordinary Aff diffs', () => {
    const paths = [
      'scripts/lib/__tests__/merge-group-failure-hold.test.mjs',
      '.github/workflows/source-validation.yml',
      'README.md',
    ];
    expect(hygieneScanMode(paths)).toBe('changed');
    expect(changedTestFiles(paths)).toEqual([
      'scripts/lib/__tests__/merge-group-failure-hold.test.mjs',
    ]);
  });

  it('returns an empty changed set when no test files moved', () => {
    expect(
      changedTestFiles(['scripts/lib/ci-source-guard-pool.mjs', 'docs/a.md'])
    ).toEqual([]);
  });
});
