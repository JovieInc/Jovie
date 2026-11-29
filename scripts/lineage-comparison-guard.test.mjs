import assert from 'node:assert/strict';
import test from 'node:test';
import { scanLineageComparisons } from './lineage-comparison-guard.mjs';

test('requires an explicit semantic for moving-head equality in artifact pipelines', () => {
  for (const path of [
    '.github/workflows/production-controller.yml',
    '.github/actions/screenshot-publish/action.yml',
    '.github/scripts/changelog-publish.mjs',
    'scripts/fleet-gate/evaluate-fleet-gate.sh',
    'scripts/invariants/screen-certification.mjs',
  ]) {
    const comparison = 'if (expectedSha !== currentMainSha) return false;';
    assert.equal(scanLineageComparisons(path, comparison).length, 1, path);
    assert.deepEqual(
      scanLineageComparisons(
        path,
        `// lineage-semantic: exact-generation\n${comparison}`
      ),
      []
    );
  }
});

test('leaves exact artifact comparisons and statements without equality alone', () => {
  const path = '.github/scripts/production-marker-state.mjs';
  assert.deepEqual(
    scanLineageComparisons(path, 'marker.sha !== artifact.sha'),
    []
  );
  assert.deepEqual(
    scanLineageComparisons(path, 'const currentMainSha = await resolveMain();'),
    []
  );
});
