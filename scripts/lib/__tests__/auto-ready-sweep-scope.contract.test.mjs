import assert from 'node:assert/strict';
import { test } from 'node:test';
import { selectMissedCohort } from '../auto-ready-green-drafts.mjs';

const draft = (number, headRefName, extra = {}) => ({
  number,
  headRefName,
  baseRefName: 'main',
  isDraft: true,
  mergeable: 'MERGEABLE',
  mergeStateStatus: 'CLEAN',
  labels: [],
  ...extra,
});

test('the full sweep checks every draft on main whatever its branch is called (JOV-18080)', () => {
  const prs = [
    draft(21, 'capy/guard-hold-combined-tree'),
    draft(20, 'codex/listed-prefix'),
    draft(22, 'capy/ready', { isDraft: false }),
    draft(23, 'capy/child', { baseRefName: 'capy/parent' }),
  ];
  assert.deepEqual(selectMissedCohort(prs, { limit: 'all' }), [20, 21]);
});
