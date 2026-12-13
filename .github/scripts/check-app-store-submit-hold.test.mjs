import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import {
  fastfileViolations,
  workflowViolations,
} from './check-app-store-submit-hold.mjs';

const guardPath = '.github/scripts/app-store-submit-hold.sh';
const holdVariable = '$' + '{{ vars.APP_STORE_SUBMIT_HOLD }}';

test('only the exact released value opens the runtime gate', () => {
  for (const value of [
    undefined,
    '',
    'held',
    'true',
    'Released',
    'released ',
    'released',
  ]) {
    const env = value === undefined ? {} : { APP_STORE_SUBMIT_HOLD: value };
    const result = spawnSync('bash', [guardPath], { env, encoding: 'utf8' });
    assert.ifError(result.error);
    assert.equal(result.status, value === 'released' ? 0 : 1, String(value));
  }
});

test('rejects an unguarded Fastlane App Review submission', () => {
  assert.deepEqual(
    fastfileViolations(
      'lane :release do\n  deliver(submit_for_review: true)\nend'
    ).length,
    1
  );
});

test('permits internal TestFlight and requires a guard for external beta review', () => {
  const lane = value =>
    '  upload_to_testflight(\n    distribute_external: ' + value + ',\n  )';
  assert.deepEqual(fastfileViolations(lane('false')), []);
  assert.equal(fastfileViolations(lane('true')).length, 1);
  assert.deepEqual(
    fastfileViolations('  sh("bash ' + guardPath + '")\n' + lane('true')),
    []
  );
  assert.deepEqual(
    fastfileViolations(
      '  sh("bash ' + guardPath + '")\n  deliver(submit_for_review: true)'
    ),
    []
  );
});

test('requires the repository variable and a fail-closed guard inside the submission step', () => {
  const workflow = steps => JSON.stringify({ jobs: { publish: { steps } } });
  for (const run of [
    'bundle exec fastlane deliver',
    'curl -X POST https://api.appstoreconnect.apple.com/v1/reviewSubmissions',
    'curl -X POST https://api.appstoreconnect.apple.com/v1/appStoreVersionReleaseRequests',
  ]) {
    const guard = 'bash ' + guardPath + ' || exit 1';
    const guarded = {
      shell: 'bash',
      env: { APP_STORE_SUBMIT_HOLD: holdVariable },
      run: guard + '\n' + run,
    };
    assert.equal(
      workflowViolations(workflow([{ run: guard }, { run }])).length,
      1
    );
    assert.equal(
      workflowViolations(workflow([{ ...guarded, env: {} }])).length,
      1
    );
    assert.equal(
      workflowViolations(workflow([{ ...guarded, run: run + '\n' + guard }]))
        .length,
      1
    );
    assert.deepEqual(workflowViolations(workflow([guarded])), []);
  }
});
