import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import {
  BASELINE_PATH,
  BASELINE_SCHEMA,
  checkDeadJobs,
  findDeadJobs,
  isDeadCondition,
  main,
  triggersOf,
} from './dead-event-jobs.mjs';

const CI_TRIGGERS = ['merge_group', 'push', 'workflow_dispatch'];

describe('isDeadCondition', () => {
  test('a pull_request-only job in a workflow without pull_request is dead', () => {
    assert.equal(
      isDeadCondition(
        "github.event_name == 'pull_request' && needs.ci-path-changes.outputs.run_pen_diff == 'true'",
        CI_TRIGGERS
      ),
      true
    );
  });

  test('a job that also accepts a declared trigger is alive', () => {
    assert.equal(
      isDeadCondition(
        "always() && ((github.event_name == 'merge_group' && needs.a.result == 'success') || (github.event_name == 'pull_request' && needs.a.outputs.x == 'true'))",
        CI_TRIGGERS
      ),
      false
    );
  });

  test('the wrapper, case, negation and contains(fromJSON) are understood', () => {
    assert.equal(
      isDeadCondition("${{ github.event_name == 'Pull_Request' }}", [
        'pull_request',
      ]),
      false
    );
    assert.equal(
      isDeadCondition("github.event_name != 'workflow_dispatch'", [
        'workflow_dispatch',
      ]),
      true
    );
    assert.equal(
      isDeadCondition("!(github.event_name == 'push')", ['push']),
      true
    );
    const list = `contains(fromJSON('["pull_request","merge_group"]'), github.event_name)`;
    assert.equal(isDeadCondition(list, ['push']), true);
    assert.equal(isDeadCondition(list, ['merge_group']), false);
  });

  test('conditions that do not pin the event stay alive', () => {
    assert.equal(
      isDeadCondition("needs.scope.outputs.run == 'true'", ['pull_request']),
      false
    );
    assert.equal(
      isDeadCondition("startsWith(github.ref, 'refs/tags/')", ['push']),
      false
    );
    assert.equal(
      isDeadCondition("github.event.inputs['mode'] == 'x'", ['push']),
      false
    );
    assert.equal(isDeadCondition(true, ['push']), false);
    assert.equal(isDeadCondition(false, ['push']), true);
  });
});

describe('triggersOf', () => {
  test('reads string, list and map forms', () => {
    assert.deepEqual(triggersOf('push'), ['push']);
    assert.deepEqual(triggersOf(['push', 'pull_request']), [
      'push',
      'pull_request',
    ]);
    assert.deepEqual(triggersOf({ merge_group: null, push: {} }), [
      'merge_group',
      'push',
    ]);
  });
});

describe('findDeadJobs', () => {
  const ci = {
    file: 'ci.yml',
    doc: {
      on: { merge_group: null, push: null },
      jobs: {
        pen: { if: "github.event_name == 'pull_request'" },
        after: { needs: ['pen'] },
        report: { needs: 'pen', if: 'always()' },
        alive: { if: "github.event_name == 'merge_group'" },
      },
    },
  };

  test('flags the dead job and the job that only waits on it', () => {
    assert.deepEqual(findDeadJobs([ci]), ['ci.yml#after', 'ci.yml#pen']);
  });

  test('reusable workflows inherit the caller event and are skipped', () => {
    const reusable = {
      file: 'r.yml',
      doc: {
        on: { workflow_call: null },
        jobs: { j: { if: "github.event_name == 'pull_request'" } },
      },
    };
    assert.deepEqual(findDeadJobs([reusable]), []);
  });
});

describe('checkDeadJobs', () => {
  test('new dead jobs fail and cleared baseline entries are stale', () => {
    assert.deepEqual(
      checkDeadJobs(['a#x', 'b#y'], { jobs: { 'a#x': '', 'c#z': '' } }),
      {
        added: ['b#y'],
        stale: ['c#z'],
      }
    );
  });
});

describe('main check', () => {
  function repo(workflow, jobs) {
    const root = mkdtempSync(join(tmpdir(), 'dead-event-jobs-'));
    mkdirSync(join(root, '.github/workflows'), { recursive: true });
    mkdirSync(join(root, 'scripts/invariants'), { recursive: true });
    writeFileSync(join(root, '.github/workflows/ci.yml'), workflow);
    writeFileSync(
      join(root, BASELINE_PATH),
      JSON.stringify({ schema: BASELINE_SCHEMA, jobs })
    );
    return root;
  }
  const planted = [
    'on:',
    '  merge_group:',
    'jobs:',
    '  looks-right:',
    "    if: github.event_name == 'pull_request'",
    '    runs-on: ubuntu-24.04',
    '    steps: [{ run: "true" }]',
    '',
  ].join('\n');

  test('a planted pull_request-only job in a merge_group workflow fails', () => {
    const errors = [];
    const code = main(['check'], {
      root: repo(planted, {}),
      out: () => {},
      err: e => errors.push(e),
    });
    assert.equal(code, 1);
    assert.match(errors.join('\n'), /ci\.yml#looks-right/);
  });

  test('a baselined dead job passes', () => {
    const code = main(['check'], {
      root: repo(planted, { 'ci.yml#looks-right': '' }),
      out: () => {},
      err: () => {},
    });
    assert.equal(code, 0);
  });

  test('the repository has no dead job outside the baseline', () => {
    const errors = [];
    const code = main(['check'], { out: () => {}, err: e => errors.push(e) });
    assert.equal(code, 0, errors.join('\n'));
  });
});
