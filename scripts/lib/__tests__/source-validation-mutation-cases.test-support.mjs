import assert from 'node:assert/strict';
import {
  DISK_READ_GUARD,
  PREPARE_MERGED,
  SOURCE_CONTRACT,
  UNIT_WEB,
} from './source-validation-migration-constants.test-support.mjs';
/** @typedef {import('./source-validation-migration-constants.test-support.mjs').Workflow} Workflow */
import { assertOriginalJobsRetained } from './source-validation-original-jobs.test-support.mjs';

/** @param {Workflow} workflow @param {Workflow} baseline */
export function assertOriginalJobMutationRejection(workflow, baseline) {
  for (const mutate of [
    copy => {
      copy.jobs.coverage.strategy.matrix.proof.pop();
    },
    copy => {
      copy.jobs.coverage.steps.find(
        step => step.name === 'Run changed-behavior coverage ratchet'
      ).if = 'false';
    },
    copy => {
      copy.jobs.coverage.steps.find(
        step => step.name === 'Enforce route render modes and HTML weight'
      ).run = 'true';
    },
    copy => {
      copy.jobs.coverage.steps.find(
        step => step.name === 'Build exact PR head'
      ).env.NEXT_PUBLIC_AUTH_MOCK = '0';
    },
    copy => {
      copy.jobs.deterministic.strategy.matrix.lane.pop();
    },
    ...[
      ['Lint changed workflows and actions (actionlint)', 'control'],
      ['Verify changed CLI publication behavior', 'workflows'],
    ].map(([name, lane]) => copy => {
      copy.jobs.deterministic.steps.find(step => step.name === name).if =
        `(matrix.lane == '${lane}') && (steps.reuse.outputs.reuse != 'true')`;
    }),
    copy => {
      copy.jobs.deterministic.steps.find(
        step => step.name === 'Evaluate repository instruction contracts'
      ).if = "matrix.lane == 'workflows'";
    },
    copy => {
      const step = copy.jobs.deterministic.steps.find(
        step => step.name === SOURCE_CONTRACT
      );
      step.run = step.run.replace('pnpm ci:control:test', 'true');
    },
    copy => {
      const step = copy.jobs.deterministic.steps.find(
        step => step.name === SOURCE_CONTRACT
      );
      step.run = step.run.replace(
        'if selected control-contracts; then',
        'if false; then'
      );
    },
    copy => {
      const matrix = copy.jobs.unit.strategy.matrix;
      if (matrix.include) matrix.include.pop();
      else matrix.shard.pop();
    },
    ...['stories-scripts', 'cli', 'control-contracts'].map(lane => copy => {
      copy.jobs.deterministic.strategy.matrix.lane =
        copy.jobs.deterministic.strategy.matrix.lane.filter(
          value => value !== lane
        );
    }),
    copy => {
      copy.jobs.deterministic.steps.find(
        step => step.uses === './.github/actions/setup-node-pnpm'
      ).if = "matrix.lane == 'types'";
    },
    copy => {
      copy.jobs.deterministic.steps.find(
        step => step.name === 'Setup workflow download runtime'
      ).if = 'false';
    },
    copy => {
      copy.jobs.deterministic.steps.find(
        step => step.name === 'Prime workflow download runtime'
      ).uses = 'untrusted/prime@main';
    },
    copy => {
      copy.jobs.unit.steps.find(
        step => step.name === UNIT_WEB
      ).env.VITEST_SOURCE_PREPARTITION = 'false';
    },
    copy => {
      delete copy.jobs.unit.steps.find(step => step.name === UNIT_WEB).env
        .VITEST_SOURCE_PREPARTITION;
    },
    copy => {
      copy.jobs.unit.steps.find(step => step.name === DISK_READ_GUARD).if =
        'false';
    },
    copy => {
      const step = copy.jobs['source-base'].steps.find(
        step => step.id === 'reuse'
      );
      step.run = step.run.replace(
        'unique | length == 8',
        'unique | length >= 1'
      );
    },
    copy => {
      const step = copy.jobs.unit.steps.find(step => step.id === 'reuse');
      step.run = step.run.replace('reuse=false', 'reuse=true');
    },
    copy => {
      copy.jobs['source-base'].outputs.reuse = 'true';
    },
    copy => {
      copy.jobs.unit.steps.find(
        step => step.name === PREPARE_MERGED
      ).env.SOURCE_BASE_SHA = '${{ github.event.pull_request.head.sha }}';
    },
    copy => {
      delete copy.jobs.unit.needs;
    },
    copy => {
      copy.jobs.unit.env.SOURCE_REUSE_BASE_SHA =
        '${{ github.event.pull_request.base.sha }}';
    },
    copy => {
      delete copy.jobs.unit.env;
    },
    copy => {
      copy.jobs['source-base'].steps[0].run = copy.jobs[
        'source-base'
      ].steps[0].run.replace(
        '[[ "$live_head" != "$SOURCE_HEAD_SHA" ]] || break',
        'break'
      );
    },
    copy => {
      const step = copy.jobs['source-base'].steps[0];
      step.run = step.run.replace('in 2 4 8 12 0;', 'in 2 4 8 12 24 0;');
    },
    copy => {
      copy.jobs['source-base'].permissions = { contents: 'write' };
    },
    copy => {
      assert.ok(Array.isArray(copy.jobs.ready.needs));
      copy.jobs.ready.needs = copy.jobs.ready.needs.filter(
        name => name !== 'source-base'
      );
    },
    copy => {
      copy.jobs.deterministic.permissions = { contents: 'write' };
    },
    copy => {
      copy.jobs.deterministic.steps.find(
        step =>
          step.name === 'Check brand spelling in PR text and commit messages'
      ).if = 'false';
    },
    copy => {
      copy.jobs.deterministic['runs-on'] = 'changed-runner';
    },
    copy => {
      copy.jobs.deterministic.steps.shift();
    },
    copy => {
      copy.jobs.deterministic.steps.push({
        name: 'Unregistered extra step',
        run: 'true',
      });
    },
    copy => {
      copy.jobs.deterministic.steps.find(
        step =>
          step.name === 'Check brand spelling in PR text and commit messages'
      )['continue-on-error'] = true;
    },
    // TIM-248: the fleet-evidence wait may not become a way to pass, to fail
    // differently, to spin, or to read a different proof.
    ...[
      run =>
        run.replace(
          /completed\/failure\)[^\n]*/,
          'completed/failure) exit 0 ;;'
        ),
      run => run.replace('exit 75', 'exit 0'),
      run => run.replace('sleep "$EVIDENCE_POLL_SECONDS"', 'true'),
      run => run.replace(/max_attempts=\$\(\([^\n]*\)\)/, 'max_attempts=3'),
      run =>
        run.replace('[.workflow_runs[]', '[.workflow_runs[] | select(null)'),
    ].map(mutate => copy => {
      const step = copy.jobs.ready.steps.find(
        step => step.name === 'Require fleet-rule evidence'
      );
      const before = step.run;
      step.run = mutate(step.run);
      assert.notEqual(step.run, before, 'the wait mutation must apply');
    }),
  ]) {
    const copy = structuredClone(workflow);
    mutate(copy);
    assert.throws(
      () => assertOriginalJobsRetained(copy, baseline),
      assert.AssertionError
    );
  }
}
