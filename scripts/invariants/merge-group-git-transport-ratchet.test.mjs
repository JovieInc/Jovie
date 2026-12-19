import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  compare,
  countWorkflow,
  scan,
  triggersMergeGroup,
} from './merge-group-git-transport-ratchet.mjs';

const workflow = `
on:
  pull_request:
  merge_group:
jobs:
  raw:
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1
      - run: |
          # git fetch origin main is only a comment
          git fetch --no-tags origin main
          git -c gc.auto=0 -c "http.https://github.com/.extraheader=$H" fetch --unshallow origin
          git log -1; git -C repo fetch origin
          bash .github/scripts/ci/fetch-base.sh
  bounded:
    runs-on: ubuntu-24.04
    steps:
      - uses: JovieInc/ci/actions/merge-group-checkout@3fc0da55c75a099dd8c423d53633579718d61d95
      - uses: JovieInc/ci/actions/git-retry@3fc0da55c75a099dd8c423d53633579718d61d95
        with:
          args: fetch
      - run: echo "git fetching is not a fetch" && git diff --stat
`;

const scripts = {
  '.github/scripts/ci/fetch-base.sh':
    'set -e\ngit fetch --depth=1 origin "$SHA"\n',
};

test('counts raw checkouts and bare fetches, including fetches in called scripts', () => {
  assert.deepEqual(
    countWorkflow('ci.yml', workflow, path => scripts[path]),
    {
      'ci.yml#raw': { checkout: 1, fetch: 4 },
    }
  );
});

test('ignores workflows that never run in the merge queue', () => {
  assert.deepEqual(
    countWorkflow('pr.yml', workflow.replace('  merge_group:\n', '')),
    {}
  );
  assert.equal(triggersMergeGroup('merge_group'), true);
  assert.equal(triggersMergeGroup(['push', 'merge_group']), true);
  assert.equal(triggersMergeGroup({ push: null }), false);
});

test('new raw transport fails, paydown asks for a baseline write, and an equal baseline holds', () => {
  const baseline = {
    'ci.yml#raw': { checkout: 1, fetch: 2 },
    'ci.yml#gone': { checkout: 1, fetch: 0 },
  };
  const found = {
    'ci.yml#raw': { checkout: 1, fetch: 3 },
    'ci.yml#new': { checkout: 1, fetch: 0 },
  };
  const { violations, shrinkable } = compare(found, baseline);
  assert.deepEqual(violations, [
    { key: 'ci.yml#raw', kind: 'fetch', now: 3, allowed: 2 },
    { key: 'ci.yml#new', kind: 'checkout', now: 1, allowed: 0 },
  ]);
  assert.deepEqual(shrinkable, [
    { key: 'ci.yml#gone', kind: 'checkout', now: 0, allowed: 1 },
  ]);
  assert.deepEqual(compare(baseline, baseline), {
    violations: [],
    shrinkable: [],
  });
});

test('the checked-in baseline matches the live workflows', () => {
  const baseline = JSON.parse(
    readFileSync(
      new URL(
        './merge-group-git-transport-ratchet.baseline.json',
        import.meta.url
      ),
      'utf8'
    )
  );
  assert.deepEqual(compare(scan(), baseline), {
    violations: [],
    shrinkable: [],
  });
});
