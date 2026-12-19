import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  authorizeJob,
  fixtureEnv,
  repoRoot,
  shellEpochSeconds,
  tempRoot,
  workflow,
} from './fixtures/ios-testflight-activation';

describe('iOS TestFlight job graph', () => {
  it('reserves the nonhidden lease file only after admission and gates native jobs on that lease', () => {
    const pin = authorizeJob.steps?.find(step => step.id === 'pin');
    const reserve = authorizeJob.steps?.find(
      step => step.name === 'Reserve immutable upload intent'
    );
    expect(pin?.env?.TESTFLIGHT_LEASE_PATH).toBe(
      '${{ github.workspace }}/testflight-release-lease.json'
    );
    expect(reserve?.with?.path).toBe(pin?.env?.TESTFLIGHT_LEASE_PATH);
    expect(reserve?.if).toBe("${{ steps.pin.outputs.lease != '' }}");
    expect(authorizeJob.outputs?.should_release).toContain(
      "steps.pin.outputs.lease != ''"
    );
    expect(workflow.jobs.beta.env?.TESTFLIGHT_LEASE_PATH).toBe(
      pin?.env?.TESTFLIGHT_LEASE_PATH
    );
  });
  it('runs only after Production Controller on main, serialized and uncancelled', () => {
    expect(Object.keys(workflow.on).sort()).toEqual([
      'workflow_dispatch',
      'workflow_run',
    ]);
    expect(workflow.on.workflow_run).toEqual({
      workflows: ['Production Controller'],
      types: ['completed'],
      branches: ['main'],
    });
    expect(workflow.concurrency).toEqual({
      group: 'ios-testflight',
      'cancel-in-progress': false,
    });
  });

  it('uploads only after exact authorization and the full Xcode regression', () => {
    const {
      'full-regression': regression,
      beta,
      'record-upload': record,
    } = workflow.jobs;
    expect(regression?.needs).toEqual(['authorize-release']);
    expect(regression?.uses).toBe('./.github/workflows/ios-ci.yml');
    expect(regression?.with).toMatchObject({
      'full-regression': true,
      'checkout-ref': '${{ needs.authorize-release.outputs.release_sha }}',
    });
    expect(regression?.if).toContain(
      "needs.authorize-release.outputs.should_release == 'true'"
    );
    expect(beta?.needs).toEqual(['authorize-release', 'full-regression']);
    for (const condition of [
      "needs.authorize-release.result == 'success'",
      "needs.full-regression.result == 'success'",
      "needs.authorize-release.outputs.should_release == 'true'",
    ])
      expect(beta?.if).toContain(condition);
    const betaRuns = (beta?.steps ?? []).map(step => step.run ?? '').join('\n');
    expect(betaRuns).toContain('bundle exec fastlane ios beta');
    const upload = beta?.steps?.find(
      step => step.name === 'Upload internal TestFlight build'
    );
    expect(upload?.env?.GH_API_HOLD_BUDGET_SECONDS).toBe('600');
    const guardCheckout = beta?.steps?.find(
      step => step.name === 'Checkout pinned release guard'
    );
    expect(String(guardCheckout?.with?.['sparse-checkout'])).toContain(
      '.github/scripts/gh-api-hold.sh'
    );
    // The Xcode suite already ran in full-regression; beta must not repeat it.
    expect(betaRuns).not.toContain('fastlane ios ios_tests');
    expect(JSON.stringify(beta)).not.toContain(
      'NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY'
    );
    const checkout = beta?.steps?.find(step =>
      step.uses?.startsWith('actions/checkout@')
    );
    expect(checkout?.with?.ref).toBe(
      '${{ needs.authorize-release.outputs.release_sha }}'
    );
    expect(record?.needs).toEqual(['authorize-release', 'beta']);
    expect(record?.if).toContain("needs.beta.result == 'success'");
  });

  it('marks the exact iOS inputs of a failed regression on Linux only', () => {
    const marker = workflow.jobs['record-regression-failure'];
    expect(authorizeJob.outputs?.input_digest).toBe(
      '${{ steps.select.outputs.input_digest }}'
    );
    expect(marker?.needs).toEqual(['authorize-release', 'full-regression']);
    for (const condition of [
      'always()',
      "needs.authorize-release.outputs.should_release == 'true'",
      "needs.authorize-release.outputs.input_digest != ''",
      "needs.full-regression.result == 'failure'",
    ])
      expect(marker?.if).toContain(condition);
    expect((marker as { 'runs-on'?: string })?.['runs-on']).toBe(
      'ubuntu-24.04'
    );
    const upload = marker?.steps?.find(step =>
      step.uses?.startsWith('actions/upload-artifact@')
    );
    expect(upload?.with?.name).toBe(
      'testflight-regression-failed-${{ needs.authorize-release.outputs.input_digest }}'
    );
    expect(workflow.jobs.beta?.needs).not.toContain(
      'record-regression-failure'
    );
  });

  it('records a deferred upload later and fails the workflow if that marker is skipped', () => {
    const record = workflow.jobs['record-upload'];
    const wait = workflow.jobs['wait-for-deferred-testflight-record'];
    const retry = workflow.jobs['record-deferred-upload'];
    const required = workflow.jobs['require-recorded-upload'];
    const recordStep = record?.steps?.find(step => step.id === 'record');
    const artifact = record?.steps?.find(
      step => step.name === 'Preserve upload-only TestFlight baseline marker'
    );
    const checkout = record?.steps?.find(
      step => step.name === 'Checkout the rate-limit hold'
    );
    expect(recordStep?.env?.GH_API_HOLD_BUDGET_SECONDS).toBe('180');
    expect(recordStep?.run).toContain(
      '.github/scripts/testflight-record-upload.sh'
    );
    expect(String(checkout?.with?.['sparse-checkout'])).toContain(
      '.github/scripts/gh-api-hold.sh'
    );
    expect(String(checkout?.with?.['sparse-checkout'])).toContain(
      '.github/scripts/testflight-record-upload.sh'
    );
    expect(artifact?.if).toContain("quota_deferred != 'true'");
    expect(artifact?.with?.['if-no-files-found']).toBe('error');
    expect(wait?.needs).toEqual(['record-upload']);
    expect(wait?.if).toContain(
      "needs.record-upload.outputs.quota_deferred == 'true'"
    );
    expect(wait?.['timeout-minutes']).toBe(70);
    const waitRun = String(wait?.steps?.find(step => step.run)?.run);
    expect(waitRun).toContain('3900');
    expect(waitRun).not.toContain('gh api');
    const retryStep = retry?.steps?.find(step => step.run);
    expect(retry?.needs).toEqual([
      'authorize-release',
      'wait-for-deferred-testflight-record',
    ]);
    expect(retryStep?.env?.GH_API_HOLD_BUDGET_SECONDS).toBe('180');
    expect(retryStep?.env?.TESTFLIGHT_RECORD_QUOTA_RETRY).toBe('1');
    expect(retryStep?.run).toContain(
      '.github/scripts/testflight-record-upload.sh'
    );
    expect(
      retry?.steps?.find(step =>
        step.uses?.startsWith('actions/upload-artifact')
      )?.with?.['if-no-files-found']
    ).toBe('error');
    expect(required?.needs).toEqual([
      'record-upload',
      'record-deferred-upload',
    ]);
    expect(required?.if).toContain("needs.record-upload.result == 'success'");
    const requireRun = String(required?.steps?.find(step => step.run)?.run);
    expect(requireRun).toContain(
      'Successful TestFlight upload was not recorded after the quota defer.'
    );
    const runRequire = (deferred: string, retryResult: string) =>
      spawnSync('bash', ['-c', requireRun], {
        encoding: 'utf8',
        env: {
          ...process.env,
          QUOTA_DEFERRED: deferred,
          RETRY_RESULT: retryResult,
        },
      });
    expect(runRequire('', 'skipped').status).toBe(0);
    expect(runRequire('true', 'success').status).toBe(0);
    const skipped = runRequire('true', 'skipped');
    expect(skipped.status).toBe(1);
    expect(skipped.stderr).toContain(
      'Successful TestFlight upload was not recorded after the quota defer.'
    );
    const runWait = (epoch: string) =>
      spawnSync('bash', ['-c', waitRun], {
        encoding: 'utf8',
        env: { ...process.env, QUOTA_RESET_EPOCH: epoch },
      });
    const ready = runWait(String(shellEpochSeconds() - 30));
    expect(ready.status, ready.stderr).toBe(0);
    expect(ready.stdout).toContain('Waiting 0s');
    const late = runWait(String(shellEpochSeconds() + 10_000));
    expect(late.status).toBe(1);
    expect(late.stderr).toContain('outside the 3900s retry cap');
    const malformed = runWait('nope');
    expect(malformed.status).toBe(1);
    expect(malformed.stderr).toContain('no quota reset epoch');
  });
});

describe('iOS TestFlight release routing and lane', () => {
  it('the actual Fastfile invokes the final upload guard and propagates its denial', () => {
    const root = tempRoot('jovie-testflight-fastfile-');
    const guard = join(root, 'guard.mjs');
    const called = join(root, 'called');
    writeFileSync(
      guard,
      `import {writeFileSync} from 'node:fs';
writeFileSync(process.env.FIXTURE_CALLED, process.argv[2]);
const status = Number(process.env.FIXTURE_GUARD_STATUS);
if (status !== 0) {
  console.error('::error::TestFlight lease rejected: fixture denial');
  process.exit(status);
}`
    );
    const script = `
      def default_platform(*)\nend
      def opt_out_usage\nend
      module UI
        def self.user_error!(message)\nraise message\nend
      end
      eval(File.read(ARGV.fetch(0)).split("platform :ios do").first, TOPLEVEL_BINDING, ARGV.fetch(0))
      verify_release_sha_is_current_main!
    `;
    const env = {
      ...fixtureEnv(),
      TESTFLIGHT_LEASE_PATH: join(root, 'lease.json'),
      TESTFLIGHT_GUARD_PATH: guard,
      FIXTURE_CALLED: called,
      FIXTURE_GUARD_STATUS: '0',
    };
    const fastfile = resolve(repoRoot, 'fastlane/Fastfile');
    execFileSync('ruby', ['-e', script, fastfile], { env, stdio: 'pipe' });
    expect(readFileSync(called, 'utf8')).toBe('upload');
    let denial = '';
    try {
      execFileSync('ruby', ['-e', script, fastfile], {
        env: { ...env, FIXTURE_GUARD_STATUS: '1' },
        stdio: 'pipe',
      });
    } catch (error) {
      const thrown = error as { stderr?: Buffer; message?: string };
      denial = `${thrown.stderr?.toString() ?? ''}\n${thrown.message ?? ''}`;
    }
    expect(denial).toContain(
      'TestFlight certified release lease failed final validation'
    );
    expect(denial).toContain(
      '::error::TestFlight lease rejected: fixture denial'
    );
  });
  it('classifies TestFlight release inputs into the iOS lane', async () => {
    const { classifyProductLanes } = (await import(
      '../../../../../scripts/lib/product-lane-classifier.mjs'
    )) as {
      classifyProductLanes: (paths: string[]) => { selectedLanes: string[] };
    };
    for (const path of [
      '.github/workflows/ios-testflight.yml',
      '.github/workflows/ios-ci.yml',
    ])
      expect(classifyProductLanes([path]).selectedLanes, path).toContain('ios');
  });

  it('revalidates current main between archive and upload', () => {
    const fastfile = readFileSync(
      resolve(repoRoot, 'fastlane/Fastfile'),
      'utf8'
    );
    const lastMainCheck = fastfile.lastIndexOf(
      'verify_release_sha_is_current_main!'
    );
    expect(fastfile.indexOf('gym(')).toBeGreaterThan(-1);
    expect(fastfile.indexOf('gym(')).toBeLessThan(lastMainCheck);
    expect(lastMainCheck).toBeLessThan(
      fastfile.indexOf('upload_to_testflight(')
    );
  });
});
