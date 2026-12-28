import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { load as loadYaml } from 'js-yaml';
import { describe, expect, it, vi } from 'vitest';
import { SOURCE_GUARDS } from '../../ci-fast-lanes.mjs';
import {
  dispatchSyntheticCanary,
  main,
} from '../../synthetic-canary-liveness.mjs';
import { workflowOutcomeProof } from '../workflow-outcome-proof.mjs';
import {
  githubFor,
  installSplitSuiteHooks,
  iso,
  job,
  NOW,
  repo,
  root,
  run,
} from './synthetic-canary-liveness.fixtures.mjs';

installSplitSuiteHooks();
describe('watchdog wiring', () => {
  /** @typedef {{name?: string, id?: string, uses?: string, run?: string, if?: string,
   * env?: Record<string, string>, with?: Record<string, string>, 'continue-on-error'?: boolean}} Step */
  /** @typedef {{name?: string, needs?: string, if?: string, permissions?: {contents?: string, actions?: string},
   * outputs?: Record<string, string>, steps: Step[]}} ObserverJob */
  /** @typedef {{on: {schedule?: unknown, workflow_run: {workflows: string[]}},
   * concurrency?: {group?: string, queue?: string, 'cancel-in-progress'?: boolean},
   * jobs: Record<string, ObserverJob>, 'run-name'?: string}} Workflow */
  const load = name =>
    /** @type {Workflow} */ (
      loadYaml(readFileSync(join(root, '.github/workflows', name), 'utf8'))
    );
  const observer = load('automation-liveness.yml');
  const producer = load('synthetic-monitoring.yml');
  const steps = observer.jobs.liveness.steps;

  it('isolates the Gem dispatch from the browser and paid probes', () => {
    expect(producer.on.schedule).toBeUndefined();
    expect(producer.on).toMatchObject({
      repository_dispatch: { types: ['clock_dogfood_truth'] },
    });
    const truth = producer.jobs['dogfood-truth'];
    expect(truth.needs).toBe('prod-pause');
    expect(truth.if).toContain(
      "needs.prod-pause.outputs.skip_prod_http != 'true'"
    );
    expect(truth.if).toContain("github.event.action == 'clock_dogfood_truth'");
    expect(truth.if).toContain("github.event_name == 'workflow_dispatch'");
    for (const [id, job] of Object.entries(producer.jobs)) {
      if (id === 'prod-pause' || id === 'dogfood-truth') continue;
      if (id === 'report-outcome') {
        expect(job.if).toContain("github.event_name != 'repository_dispatch'");
      } else {
        expect(job.if).toMatch(
          /github.event_name == 'workflow_dispatch' [|][|] github.event.schedule == '[^']+'[)]? }}/
        );
      }
    }
  });

  it('uses exactly the synthetic failure alert action, channel and webhook', () => {
    const failure = producer.jobs['synthetic-test'].steps.find(
      step => step.name === 'Send Slack Alert on Failure'
    );
    const alarm = steps.find(
      step => step.name === 'Send Slack Alert on Synthetic Silence'
    );
    expect(alarm.uses).toBe(failure.uses);
    expect(alarm.with.channel).toBe(failure.with.channel);
    expect(alarm.with.author_name).toBe(failure.with.author_name);
    expect(alarm.env).toEqual(failure.env);
    expect(alarm.if).toContain('always()');
    expect(alarm.if).toContain(
      "steps.synthetic-heartbeat.outcome != 'success'"
    );
    expect(alarm.if).toContain(
      "steps.synthetic-heartbeat.outputs.test_status != 'deferred'"
    );
    expect(alarm.with.custom_payload).toContain(
      'heartbeat check did not complete'
    );
    const intake = steps.find(
      step => step.name === 'File synthetic heartbeat Linear issue'
    );
    const failureIntake = producer.jobs['synthetic-test'].steps.find(
      step => step.name === 'File or resolve the synthetic Linear issue'
    );
    expect(intake.run).toBe('node scripts/synthetic-monitoring-intake.mjs');
    expect(failureIntake.run).toContain(
      'node scripts/synthetic-monitoring-intake.mjs'
    );
    expect(intake.env.LINEAR_API_KEY).toBe(failureIntake.env.LINEAR_API_KEY);
    expect(intake.env.REMEDIATION_TRIGGERS_DISABLED).toBe(
      failureIntake.env.REMEDIATION_TRIGGERS_DISABLED
    );
    expect(intake.env.TEST_STATUS).toBe('failed');
    expect(intake.env.FAILED_TESTS).toContain(
      'heartbeat check did not complete'
    );
    expect(intake.if).toBe(alarm.if);
  });

  it('verifies the recovery streak only after the real scheduled deep job completes', () => {
    const postrun = producer.jobs['report-outcome'];
    expect(postrun.needs).toContain('synthetic-test');
    const recover = postrun.steps.find(
      step => step.name === 'Resolve the verified synthetic recovery'
    );
    expect(recover).toBeDefined();
    expect(recover?.if).toContain("github.event.schedule == '17 */6 * * *'");
    expect(recover?.if).toContain("needs.synthetic-test.result == 'success'");
    expect(recover?.env?.TEST_STATUS).toContain(
      'needs.synthetic-test.outputs.test_status'
    );
    expect(recover?.env?.SYNTHETIC_SCHEDULE_PROOF).toContain(
      'needs.synthetic-test.outputs.recovery_identity'
    );
    expect(recover?.env?.GITHUB_TOKEN).toBeUndefined();
    expect(postrun.permissions?.actions).toBeUndefined();
    const deepJob = producer.jobs['synthetic-test'];
    expect(deepJob.permissions?.actions).toBe('read');
    expect(deepJob.outputs?.recovery_identity).toContain(
      'steps.scheduled-deep-proof.outputs.recovery_identity'
    );
    const producerStep = deepJob.steps.find(
      step => step.id === 'scheduled-deep-proof'
    );
    expect(producerStep?.if).toContain("outputs.test_status == 'passed'");
    expect(producerStep?.run).toContain('writeScheduledSyntheticRecoveryProof');
    const inJobIntake = producer.jobs['synthetic-test'].steps.find(
      step => step.name === 'File or resolve the synthetic Linear issue'
    );
    expect(inJobIntake?.if).toContain("outputs.test_status != 'passed'");
    expect(recover?.run).toContain(
      'node scripts/synthetic-monitoring-intake.mjs'
    );
  });

  it('passes scheduled deep evidence to the generic workflow recovery path', () => {
    const postrun = producer.jobs['report-outcome'];
    const qualify = postrun.steps.find(step => step.id === 'workflow-evidence');
    expect(qualify?.env?.SCHEDULED_RECOVERY).toContain(
      'steps.scheduled-deep-recovery.outputs.recovery_qualified'
    );
    const report = postrun.steps.find(
      step => step.uses === './.github/actions/report-outcome'
    );
    expect(report?.with?.results).toContain(
      'steps.workflow-evidence.outputs.results'
    );
  });

  it('keeps generic red handling and prevents skipped or single-green recovery', () => {
    const step = producer.jobs['report-outcome'].steps.find(
      candidate => candidate.id === 'workflow-evidence'
    );
    const temp = mkdtempSync(join(tmpdir(), 'synthetic-workflow-evidence-'));
    const filterResults = (results, recovery) => {
      const outputPath = join(temp, 'workflow-outputs');
      rmSync(outputPath, { force: true });
      execFileSync('bash', ['-c', step.run], {
        env: {
          ...process.env,
          GITHUB_OUTPUT: outputPath,
          RESULTS: JSON.stringify(results),
          SCHEDULED_RECOVERY: recovery,
        },
      });
      return readFileSync(outputPath, 'utf8').trim().slice('results='.length);
    };
    const deepFailure = {
      'synthetic-test': { result: 'failure', outputs: {} },
    };
    const source = 'synthetic-monitoring.yml';
    const red = workflowOutcomeProof({
      cached: '',
      source,
      results: filterResults(deepFailure, ''),
      conclusion: 'failure',
      identity: { id: 1, number: 1, attempt: 1, sha: 'a'.repeat(40) },
    });
    try {
      expect(red.action).toBe('red');
      expect(JSON.parse(filterResults(deepFailure, ''))).toEqual(deepFailure);
      const decide = (results, recovery) =>
        workflowOutcomeProof({
          cached: JSON.stringify(red.state),
          source,
          results: filterResults(results, recovery),
          conclusion: 'success',
          identity: { id: 2, number: 2, attempt: 1, sha: 'b'.repeat(40) },
        });
      expect(
        decide({ 'web-ai-health': { result: 'success' } }, '').action
      ).toBe('hold');
      const deepSuccess = {
        'synthetic-test': { result: 'success', outputs: {} },
      };
      expect(decide(deepSuccess, 'false').action).toBe('hold');
      expect(decide(deepSuccess, 'true').action).toBe('green');
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  });

  it('alerts before preserving failure, using the existing backstop without a cron or flag', () => {
    expect(observer.on.schedule).toBeUndefined();
    expect(observer.on.workflow_run.workflows).toEqual([
      'Production Continuity Guard',
    ]);
    expect(producer['run-name']).toContain('github.event.schedule');
    const probe = steps.find(step => step.id === 'synthetic-heartbeat');
    expect(probe.run).toBe('node scripts/synthetic-canary-liveness.mjs');
    expect(probe['continue-on-error']).toBeUndefined();
    expect(probe.if).toBe('${{ always() }}');
    const preserve = steps.find(
      step => step.name === 'Preserve synthetic dead-man failure'
    );
    expect(preserve.run).toContain('exit 1');
    expect(preserve.if).toBe(
      steps.find(step => step.name === 'Send Slack Alert on Synthetic Silence')
        .if
    );
    expect(preserve.if).toContain(
      "steps.synthetic-heartbeat.outputs.test_status != 'deferred'"
    );
    expect(steps.indexOf(preserve)).toBeGreaterThan(
      steps.findIndex(
        step => step.name === 'Send Slack Alert on Synthetic Silence'
      )
    );
    expect(preserve.if).toContain('always()');
  });

  it('enforces behavior coverage in source and merge-group CI for every changed input', () => {
    const guard = SOURCE_GUARDS.find(
      item => item.id === 'synthetic-canary-liveness'
    );
    expect(guard.prOnly).toBe(false);
    for (const file of [
      '.github/workflows/automation-liveness.yml',
      '.github/workflows/synthetic-monitoring.yml',
      'scripts/synthetic-canary-liveness.mjs',
      'scripts/lib/__tests__/synthetic-canary-liveness.cases.mjs',
      'scripts/lib/__tests__/synthetic-canary-liveness.test.mjs',
    ]) {
      expect(guard.inputs.test(file)).toBe(true);
    }
    expect(guard.command).toContain(
      'lib/__tests__/synthetic-canary-liveness.test.mjs'
    );
    expect(guard.command).toContain('run --coverage');
    expect(guard.command).toContain(
      '--coverage.include=synthetic-canary-liveness.mjs'
    );
    expect(guard.command).toContain('--coverage.thresholds.lines=90');
  });

  it('catches up one missed slot from this backstop without a new cron or dispatch flag', () => {
    expect(observer.on.schedule).toBeUndefined();
    expect(observer.jobs.liveness.outputs.missed_slot).toBe(
      '${{ steps.synthetic-heartbeat.outputs.missed_slot }}'
    );
    const catchup = observer.jobs['synthetic-canary-catchup'];
    expect(catchup.needs).toBe('liveness');
    expect(catchup['runs-on']).toBe('ubuntu-24.04');
    expect(catchup.if).toBe(
      "${{ always() && needs.liveness.outputs.missed_slot == 'true' }}"
    );
    expect(catchup.permissions).toEqual({
      contents: 'read',
      actions: 'write',
    });
    const dispatch = catchup.steps.find(step =>
      step.run?.includes('scripts/synthetic-canary-catchup.mjs')
    );
    expect(dispatch?.run).toBe('node scripts/synthetic-canary-catchup.mjs');
    expect(dispatch?.env).toEqual({ GH_TOKEN: '${{ github.token }}' });
    expect(dispatch?.env?.SYNTHETIC_CANARY_DISPATCH).toBeUndefined();
    const probe = observer.jobs.liveness.steps.find(
      step => step.id === 'synthetic-heartbeat'
    );
    expect(probe?.env?.SYNTHETIC_CANARY_DISPATCH).toBeUndefined();
    expect(producer.concurrency?.queue).toBe('max');
    expect(producer.concurrency?.['cancel-in-progress']).toBe(false);
  });
});

describe('missed-slot dispatch fallback', () => {
  const staleRun = () => [run({ id: 110, created_at: iso(421) })];
  const withPost = (github, status) => {
    github.rest.mockImplementation(async (method, path) => {
      if (method === 'POST') return { status };
      return {
        status: 200,
        json: () => ({ workflow_runs: staleRun() }),
      };
    });
    return github;
  };

  it('re-dispatches the canary on a missed slot without softening the verdict', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const dir = mkdtempSync(join(tmpdir(), 'synthetic-dispatch-'));
    const env = {
      GITHUB_REPOSITORY: repo,
      SYNTHETIC_CANARY_DISPATCH: '1',
      GITHUB_OUTPUT: join(dir, 'output'),
      GITHUB_STEP_SUMMARY: join(dir, 'summary'),
    };
    try {
      const github = withPost(githubFor(staleRun()), 204);
      expect(await main({ github, env, now: NOW })).toBe(1);
      const post = github.rest.mock.calls.find(([method]) => method === 'POST');
      expect(post[1]).toBe(
        `/repos/${repo}/actions/workflows/synthetic-monitoring.yml/dispatches`
      );
      expect(post[2]).toEqual({ ref: 'main' });
      expect(post[3]).toEqual({
        priority: 'poll',
        timeoutMs: 10_000,
        maxAttempts: 1,
        maxWaitMs: 5_000,
      });
      expect(readFileSync(env.GITHUB_OUTPUT, 'utf8')).toContain(
        'test_status=failed\n'
      );
      expect(readFileSync(env.GITHUB_STEP_SUMMARY, 'utf8')).toContain(
        'canary re-dispatched'
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('never dispatches while the gate is off, on a failed canary, or with a run in flight', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const off = githubFor(staleRun());
    expect(
      await main({ github: off, env: { GITHUB_REPOSITORY: repo }, now: NOW })
    ).toBe(1);
    expect(off.rest.mock.calls.every(([method]) => method === 'GET')).toBe(
      true
    );
    const failed = githubFor(
      [run({ id: 111, created_at: iso(30), conclusion: 'failure' })],
      { 111: [job()] }
    );
    await main({
      github: failed,
      env: { GITHUB_REPOSITORY: repo, SYNTHETIC_CANARY_DISPATCH: '1' },
      now: NOW,
    });
    expect(failed.rest.mock.calls.every(([method]) => method === 'GET')).toBe(
      true
    );
    // The fallback's own aftermath: its dispatched run is still queued above
    // the stale scheduled run — the alarm holds, the re-kick does not repeat.
    const inFlight = run({ id: 112, status: 'queued', conclusion: null });
    const aftermath = githubFor(
      [inFlight, run({ id: 113, created_at: iso(421) })],
      { 112: [], 113: [] }
    );
    await main({
      github: aftermath,
      env: { GITHUB_REPOSITORY: repo, SYNTHETIC_CANARY_DISPATCH: '1' },
      now: NOW,
    });
    expect(
      aftermath.rest.mock.calls.every(([method]) => method === 'GET')
    ).toBe(true);
  });

  it('keeps the dead-man red when the dispatch is rejected or errors', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const dir = mkdtempSync(join(tmpdir(), 'synthetic-dispatch-rejected-'));
    try {
      const rejected = withPost(githubFor(staleRun()), 403);
      expect(
        await main({
          github: rejected,
          env: {
            GITHUB_REPOSITORY: repo,
            SYNTHETIC_CANARY_DISPATCH: '1',
            GITHUB_STEP_SUMMARY: join(dir, 's'),
          },
          now: NOW,
        })
      ).toBe(1);
      const posts = rejected.rest.mock.calls.filter(
        ([method]) => method === 'POST'
      );
      expect(posts).toHaveLength(1);
      expect(posts[0][1]).toBe(
        `/repos/${repo}/actions/workflows/synthetic-monitoring.yml/dispatches`
      );
      expect(posts[0][2]).toEqual({ ref: 'main' });
      await expect(
        dispatchSyntheticCanary({ github: rejected, repo })
      ).rejects.toThrow('dispatch-rejected');
      const throwing = githubFor(staleRun());
      throwing.rest.mockImplementation(async method => {
        if (method === 'POST') throw new Error('sensitive response body');
        return {
          status: 200,
          json: () => ({ workflow_runs: staleRun() }),
        };
      });
      expect(
        await main({
          github: throwing,
          env: { GITHUB_REPOSITORY: repo, SYNTHETIC_CANARY_DISPATCH: '1' },
          now: NOW,
        })
      ).toBe(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
