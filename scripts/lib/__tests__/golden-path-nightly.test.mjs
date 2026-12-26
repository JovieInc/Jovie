import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { load as yamlLoad } from 'js-yaml';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  goldenPathFingerprint,
  reportGoldenPathResult,
} from '../../golden-path-nightly-intake.mjs';
import { pollingFindings } from '../ci-schedule-inventory.mjs';

const repoRoot = resolve(import.meta.dirname, '../../..');
const workflow = file =>
  /** @type {any} */ (
    yamlLoad(readFileSync(resolve(repoRoot, '.github/workflows', file), 'utf8'))
  );
const nightly = workflow('golden-path-nightly.yml');
const dispatchJob = nightly.jobs['golden-path'];
const stepNamed = (job, name) => job.steps.find(step => step.name === name);
const goldenPathJobs = workflow('golden-path.yml').jobs;
const reportJob = goldenPathJobs['ci-golden-path-report'];

it('keeps scanned Playwright Markdown through Golden Path evidence upload', () => {
  for (const [job, artifact] of [
    [goldenPathJobs['live-artist-probes'], 'canonical-artist-site-navigation-'],
    [goldenPathJobs['ci-golden-path'], 'golden-path-report-'],
  ]) {
    expect(job.env.PLAYWRIGHT_ARTIFACT_REQUIRE_PRODUCER_STAGE).toBe('true');
    expect(job.env.PLAYWRIGHT_ARTIFACT_ALLOW_MARKDOWN).toBe('true');
    const upload = job.steps.find(step =>
      step.with?.name?.startsWith(artifact)
    );
    expect(upload?.uses).toBe(
      './.github/actions/upload-safe-playwright-artifact'
    );
    expect(upload?.with['allow-markdown'], artifact).toBe('true');
  }
});

let scratch = '';
afterEach(() => {
  if (scratch) rmSync(scratch, { recursive: true, force: true });
  scratch = '';
});

/** Runs a workflow step's shell with a recording `gh` stub on PATH. */
function runStep(step, env = {}) {
  scratch = mkdtempSync(join(tmpdir(), 'golden-path-nightly-'));
  const calls = join(scratch, 'gh-calls');
  writeFileSync(join(scratch, 'gh'), `#!/bin/sh\necho "$*" >> "${calls}"\n`);
  chmodSync(join(scratch, 'gh'), 0o755);
  const result = spawnSync('bash', ['-c', step.run], {
    cwd: repoRoot,
    encoding: 'utf8',
    env: {
      PATH: `${scratch}:${process.env.PATH}`,
      HOME: process.env.HOME,
      REPO: 'JovieInc/Jovie',
      ...env,
    },
  });
  let recorded = [];
  try {
    recorded = readFileSync(calls, 'utf8').trim().split('\n');
  } catch {}
  return { result, calls: recorded };
}

const homeFrameManifest = (route, widths = [1440, 390, 615, 768]) =>
  widths
    .map(width =>
      JSON.stringify({
        schema: 'jovie.golden-path-keyframe/v1',
        id: `home-welcome-${width}`,
        url: `http://localhost:3250${route}`,
      })
    )
    .join('\n');

function runHomeRouteProof(manifest) {
  scratch = mkdtempSync(join(tmpdir(), 'golden-path-home-proof-'));
  const path = join(scratch, 'manifest.jsonl');
  const output = join(scratch, 'github-output');
  if (manifest !== undefined) writeFileSync(path, manifest);
  const step = stepNamed(
    goldenPathJobs['ci-golden-path'],
    'Verify canonical Home route evidence'
  );
  const result = spawnSync('bash', ['-c', step.run], {
    cwd: repoRoot,
    encoding: 'utf8',
    env: { PATH: process.env.PATH, HOME_MANIFEST: path, GITHUB_OUTPUT: output },
  });
  expect(result.status, result.stderr).toBe(0);
  return readFileSync(output, 'utf8').trim();
}

describe('Golden Path nightly dispatches and exits (JOV-INV-042)', () => {
  it('dispatches golden-path.yml once and never waits on the run', () => {
    const { result, calls } = runStep(
      stepNamed(dispatchJob, 'Dispatch the Golden Path lane')
    );
    expect(result.status, result.stderr).toBe(0);
    expect(calls).toEqual([
      'workflow run golden-path.yml --repo JovieInc/Jovie --ref main',
    ]);
    expect(dispatchJob['timeout-minutes']).toBeLessThanOrEqual(10);
    for (const step of dispatchJob.steps) {
      expect(pollingFindings(step), step.name ?? step.uses).toEqual([]);
    }
  });

  it('runs the journey on its own, outside main CI', () => {
    const golden = workflow('golden-path.yml').jobs['ci-golden-path'];
    expect(golden.needs).toBeUndefined();
    expect(golden.if).toContain("github.event_name == 'workflow_dispatch'");
    expect(golden.if).toContain("github.ref == 'refs/heads/main'");
    expect(workflow('ci.yml').jobs['ci-golden-path']).toBeUndefined();
    expect(
      golden.steps.some(s => s.name === 'Build real-Clerk golden-path artifact')
    ).toBe(true);
  });

  it('reports from every main run once the Golden Path job ends', () => {
    expect(reportJob.needs).toEqual(['ci-golden-path', 'live-artist-probes']);
    expect(reportJob.if).toContain('always()');
    expect(reportJob.if).not.toContain('github.event_name');
    expect(reportJob.if).toContain("github.ref == 'refs/heads/main'");
    const step = reportJob.steps.at(-1);
    expect(step.env.GOLDEN_PATH_RESULT).toBe(
      '${{ needs.ci-golden-path.result }}'
    );

    // Execute the step with the job result rendered as a red lane.
    const { result } = runStep(step, {
      GOLDEN_PATH_RESULT: 'failure',
      REMEDIATION_TRIGGERS_DISABLED: 'true',
      RUN_URL: 'https://github.com/JovieInc/Jovie/actions/runs/1',
      MAIN_SHA: 'a'.repeat(40),
    });
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain(
      'remediation dry-run upsert key=golden-path-nightly fingerprint=golden-path-nightly:failure'
    );
  });

  it('files a missing-lane issue when the dispatch fails without resolving on a green skip', () => {
    const failed = stepNamed(
      dispatchJob,
      'File Linear issue when the dispatch fails'
    );
    expect(failed.if).toContain('failure()');
    expect(failed.env.GOLDEN_PATH_RESULT).toBe('missing');
    expect(
      dispatchJob.steps.some(step => step.env?.GOLDEN_PATH_RESULT === 'success')
    ).toBe(false);
  });

  it('requires same-run Home route proof from the successful journey producer', () => {
    const producer = goldenPathJobs['ci-golden-path'];
    const journey = producer.steps.find(
      step => step.id === 'canonical_journey'
    );
    const step = stepNamed(producer, 'Verify canonical Home route evidence');
    expect(step.if).toContain("steps.canonical_journey.outcome == 'success'");
    expect(journey.if).toBeUndefined();
    expect(journey.run).toContain('PORT=3250 node');
    expect(journey.run).toContain(
      'BASE_URL=http://localhost:3250 E2E_SKIP_WEB_SERVER=1'
    );
    expect(step.env.HOME_MANIFEST).toBe(
      `${journey.env.GOLDEN_PATH_KEYFRAME_DIR}/manifest.jsonl`
    );
    expect(producer.outputs.home_route_proven).toBe(
      '${{ steps.home_route_proof.outputs.proven }}'
    );
    expect(reportJob.steps.at(-1).env.GOLDEN_PATH_HOME_ROUTE_PROVEN).toBe(
      '${{ needs.ci-golden-path.outputs.home_route_proven }}'
    );
  });

  it('uses the producer proof gate when the workflow invokes intake', () => {
    const step = reportJob.steps.at(-1);
    const { result } = runStep(step, {
      GOLDEN_PATH_RESULT: 'success',
      GOLDEN_PATH_HOME_ROUTE_PROVEN: 'false',
      REMEDIATION_TRIGGERS_DISABLED: 'true',
    });
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      held: true,
      reason: 'home_route_unverified',
    });
  });
});

describe('canonical Home route evidence', () => {
  it.each([
    ['four canonical frames', homeFrameManifest('/app/chat'), 'true'],
    ['four dashboard frames', homeFrameManifest('/app'), 'false'],
    [
      'missing viewport',
      homeFrameManifest('/app/chat', [1440, 390, 768]),
      'false',
    ],
    [
      'mixed routes',
      `${homeFrameManifest('/app/chat')}\n${homeFrameManifest('/app', [390])}`,
      'false',
    ],
    ['chat threads', homeFrameManifest('/app/chat/thread'), 'false'],
    [
      'wrong producer origin',
      homeFrameManifest('/app/chat').replaceAll(
        'localhost:3250',
        'localhost:3000'
      ),
      'false',
    ],
    ['absent manifest', undefined, 'false'],
    ['malformed manifest', '{invalid', 'false'],
  ])('classifies %s', (_, manifest, expected) => {
    expect(runHomeRouteProof(manifest)).toBe(`proven=${expected}`);
  });
});

describe('reportGoldenPathResult', () => {
  const env = { LINEAR_API_KEY: 'key' };

  it('resolves the fingerprinted issue on green', async () => {
    const close = vi.fn(async () => ({ ok: true }));
    const upsert = vi.fn();
    await reportGoldenPathResult(
      { result: 'success', homeRouteProven: true, runId: '7' },
      { env, close, upsert }
    );
    expect(upsert).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledWith(
      expect.objectContaining({
        fingerprint: 'golden-path-nightly',
        labelKey: 'golden-path-nightly',
        runId: '7',
      })
    );
  });

  it('never closes on a generic green outcome without canonical Home proof', async () => {
    const close = vi.fn();
    const upsert = vi.fn();
    const outcome = await reportGoldenPathResult(
      { result: 'success', runId: '47278489145' },
      { env, close, upsert }
    );
    expect(outcome).toMatchObject({
      ok: true,
      held: true,
      reason: 'home_route_unverified',
    });
    expect(close).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
  });

  it('upserts a P0 Todo issue keyed by the job result on red', async () => {
    const upsert = vi.fn(async () => ({ ok: true }));
    const close = vi.fn();
    await reportGoldenPathResult(
      {
        result: 'skipped',
        homeRouteProven: true,
        runUrl: 'https://run',
        mainSha: 'abc',
      },
      { env, close, upsert }
    );
    expect(close).not.toHaveBeenCalled();
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        fingerprint: 'golden-path-nightly:skipped',
        title: 'P0: Golden Path nightly is red (golden-path-nightly:skipped)',
        description: expect.stringContaining('signed-in Home on /app/chat'),
        priority: 1,
        createStateName: 'Todo',
        reopenTerminal: true,
      })
    );
    expect(goldenPathFingerprint('')).toBe('golden-path-nightly:missing');
  });

  it('only logs when remediation triggers are disabled', async () => {
    const upsert = vi.fn();
    const close = vi.fn();
    const outcome = await reportGoldenPathResult(
      { result: 'failure' },
      { env: { REMEDIATION_TRIGGERS_DISABLED: 'true' }, close, upsert }
    );
    expect(outcome).toMatchObject({
      ok: true,
      fingerprint: 'golden-path-nightly:failure',
    });
    expect(upsert).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
  });

  it('does not close verified Home when remediation triggers are disabled', async () => {
    const upsert = vi.fn();
    const close = vi.fn();
    const outcome = await reportGoldenPathResult(
      { result: 'success', homeRouteProven: true },
      { env: { REMEDIATION_TRIGGERS_DISABLED: 'true' }, close, upsert }
    );
    expect(outcome).toMatchObject({
      ok: true,
      action: 'resolve',
      fingerprint: 'golden-path-nightly',
    });
    expect(close).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
  });
});

it('refreshes the deployed job when main differs, never treats dispatch as proof', () => {
  const step = stepNamed(dispatchJob, 'Renew the live Golden Path attempt');
  const sha = 'a'.repeat(40);
  const result = spawnSync(
    'bash',
    [
      '-c',
      `
  curl() { echo '{"commitSha":"${sha}"}'; }
  gh() {
    case "$*" in
      *"head_sha=${sha}"*) echo '{"workflow_runs":[{"event":"push","id":41,"status":"completed","head_sha":"${sha}"}]}' ;;
      *"runs/41/jobs"*) echo '{"jobs":[{"name":"Golden Path (manual)","id":72,"completed_at":"2025-01-01T00:00:00Z","conclusion":"success"}]}' ;;
      *"jobs/72/rerun"*) echo restarted ;;
      *) return 1 ;;
    esac
  }
  export -f gh
  export GITHUB_WORKSPACE="$PWD"
  ${step.run}
  `,
    ],
    {
      cwd: repoRoot,
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH,
        REPO: 'JovieInc/Jovie',
        MAIN_SHA: 'b'.repeat(40),
      },
    }
  );
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain('restarted');
});
