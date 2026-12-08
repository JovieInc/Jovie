import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  listMergeGroupEmittedCheckNames,
  validateMergeGroupEmittedChecksSuperset,
} from '../merge-group-emitted-checks.mjs';
import { REQUIRED_MERGE_STATUSES } from '../merge-queue-guard.mjs';

const REPO_ROOT = resolve(import.meta.dirname, '..', '..', '..');

describe('merge-group emitted check names (JOV-17039)', () => {
  it('lists merge_group job display names from workflows that trigger merge_group', () => {
    const emitted = listMergeGroupEmittedCheckNames(REPO_ROOT);
    expect(emitted.length).toBeGreaterThan(5);
    expect(emitted).toContain('PR Ready');
    expect(emitted).toContain('Migration Guard');
    expect(emitted).toContain('Company guards');
    expect(emitted).toContain('PR Size Guard');
    expect(emitted).toContain('Fork PR Gate');
  });

  it('is a superset of ruleset required status checks', () => {
    const report = validateMergeGroupEmittedChecksSuperset(REPO_ROOT);
    expect(report.required).toEqual([...REQUIRED_MERGE_STATUSES]);
    expect(report.missing, report.missing.join(', ')).toEqual([]);
    expect(report.ok).toBe(true);
  });
});
