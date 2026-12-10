// Shared fixture world for the iOS TestFlight contract suite: the shipped
// workflow parsed once, the real-gh runner, and the fixture GitHub API routes
// every assertion drives. Split out so the suite runs as separate files
// instead of one 47s unit (TIM-234).
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { load as parseYaml } from 'js-yaml';
import { afterEach, expect } from 'vitest';
import * as realGhHarness from '../../../../../../scripts/lib/real-gh-harness.mjs';

// gh-api-hold.sh and the deferred-record step read `date +%s`. Node's
// Date.now() moves under shift-clock.mjs and the shell clock does not, so
// a reset that is "30s ago" in the test becomes a day in the future for bash.
export function shellEpochSeconds(): number {
  const result = spawnSync('date', ['+%s'], { encoding: 'utf8' });
  const epoch = Number(String(result.stdout).trim());
  if (result.status !== 0 || !Number.isSafeInteger(epoch)) {
    throw new Error(
      `date +%s failed: ${result.stderr || result.stdout || result.status}`
    );
  }
  return epoch;
}

export const { resolveRealGh, runWithRealGh, storedZip } =
  realGhHarness as unknown as {
    resolveRealGh: () => string | null;
    runWithRealGh: (options: {
      script: string;
      env?: Record<string, string>;
      route: (path: string) => { status?: number; body: unknown } | null;
    }) => Promise<{
      code: number | null;
      stdout: string;
      stderr: string;
      requests: string[];
    }>;
    storedZip: (files: Record<string, string>) => Buffer;
  };

// JOV-7707: TestFlight release authorization is proven by executing the
// shipped workflow shell with the real gh CLI against fixture GitHub API
// state, not by matching its source text.

export type Step = {
  id?: string;
  if?: string;
  name?: string;
  run?: string;
  uses?: string;
  env?: Record<string, string>;
  with?: Record<string, unknown>;
};
export type Job = {
  outputs?: Record<string, string>;
  needs?: string[];
  if?: string;
  uses?: string;
  with?: Record<string, unknown>;
  env?: Record<string, string>;
  steps?: Step[];
  'timeout-minutes'?: number;
};
export type Workflow = {
  on: Record<string, unknown>;
  concurrency: { group: string; 'cancel-in-progress': boolean };
  jobs: Record<string, Job>;
};

export const repoRoot = resolve(import.meta.dirname, '../../../../../..');
export const workflow = parseYaml(
  readFileSync(
    process.env.TESTFLIGHT_WORKFLOW_PATH ||
      resolve(repoRoot, '.github/workflows/ios-testflight.yml'),
    'utf8'
  )
) as Workflow;
export const authorizeJob = workflow.jobs['authorize-release'];
export const authorizeStep = authorizeJob?.steps?.find(
  step => step.id === 'authorize'
);
export const selectStep = authorizeJob?.steps?.find(
  step => step.id === 'select'
);

export const gh = resolveRealGh();
if (!gh && process.env.CI) {
  throw new Error('JOV-7707: CI must provide the real gh binary.');
}

export const REPO = 'JovieInc/Jovie';
export const RELEASE = 'a'.repeat(40);
export const OLDER = 'b'.repeat(40);
export const NEWER = 'c'.repeat(40);
export const CONTROLLER_WORKFLOW_ID = 101;
export const TESTFLIGHT_WORKFLOW_ID = 202;
export const CONTROLLER_RUN = 5000;
export const roots: string[] = [];
// Fixture git must never inherit a hook's GIT_DIR (it would hit the real repo).
export const fixtureEnv = () =>
  Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_'))
  ) as NodeJS.ProcessEnv;

afterEach(() => {
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true });
});

export function tempRoot(prefix: string) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  roots.push(root);
  return root;
}

export const controllerRun = (overrides: Record<string, unknown> = {}) => ({
  id: CONTROLLER_RUN,
  run_attempt: 1,
  workflow_id: CONTROLLER_WORKFLOW_ID,
  head_sha: RELEASE,
  head_branch: 'main',
  head_repository: { full_name: REPO },
  event: 'workflow_run',
  path: '.github/workflows/production-controller.yml',
  status: 'completed',
  conclusion: 'success',
  display_title: `Production Controller ${RELEASE} from CI 77 attempt 1`,
  ...overrides,
});

export const job = (
  name: string,
  sha: string,
  conclusion = 'success',
  id = 1
) => ({
  id,
  name,
  head_sha: sha,
  status: 'completed',
  conclusion,
  steps: [
    {
      name: 'Upload internal TestFlight build',
      status: 'completed',
      conclusion,
    },
  ],
});

export const testflightRun = (id: number, sha: string, attempt = 1) => ({
  id,
  run_attempt: attempt,
  workflow_id: TESTFLIGHT_WORKFLOW_ID,
  path: '.github/workflows/ios-testflight.yml',
  display_title: `iOS TestFlight ${sha}`,
  event: 'workflow_run',
  head_branch: 'main',
  head_sha: sha,
  head_repository: { full_name: REPO },
  status: 'completed',
  conclusion: 'success',
  created_at: `2026-10-01T00:${String(id % 60).padStart(2, '0')}:00Z`,
});

export type World = {
  controllerWorkflow?: Record<string, unknown>;
  controllerRun?: Record<string, unknown>;
  controllerJobs?: unknown[];
  mainSha?: string;
  productionMarkers?: unknown[];
  testflightMarkers?: {
    id: number;
    runId: number;
    marker: Record<string, unknown> | string;
  }[];
  testflightRuns?: Record<number, Record<string, unknown>>;
  testflightAttempts?: Record<string, Record<string, unknown>>;
  testflightJobs?: Record<string, unknown[]>;
  legacyRuns?: Record<string, unknown>[];
  quota?: {
    path: string;
    message: string;
    resetInSeconds?: number | null;
    failures?: number;
  };
  binaries?: {
    id: number;
    runId: number;
    attempt: number;
    payload: Record<string, unknown>;
  }[];
};

// Fixture GitHub API state. Every route the script may read is explicit;
// anything else is a 404, which the script must treat as missing evidence.
export function routes(world: World) {
  const base = `repos/${REPO}/`;
  const table = new Map<string, unknown>([
    [
      'actions/workflows/production-controller.yml',
      world.controllerWorkflow ?? {
        id: CONTROLLER_WORKFLOW_ID,
        name: 'Production Controller',
        path: '.github/workflows/production-controller.yml',
      },
    ],
    [
      `actions/runs/${CONTROLLER_RUN}/attempts/1`,
      world.controllerRun ?? controllerRun(),
    ],
    [
      `actions/runs/${CONTROLLER_RUN}/attempts/1/jobs?per_page=100`,
      {
        jobs: world.controllerJobs ?? [job('Production Verified', RELEASE)],
      },
    ],
    ['commits/main', { sha: world.mainSha ?? RELEASE }],
    [
      `compare/${OLDER}...${RELEASE}`,
      { status: 'ahead', merge_base_commit: { sha: OLDER } },
    ],
    [
      `compare/${RELEASE}...${OLDER}`,
      { status: 'behind', merge_base_commit: { sha: OLDER } },
    ],
    [
      `compare/${RELEASE}...${NEWER}`,
      { status: 'ahead', merge_base_commit: { sha: RELEASE } },
    ],
    [
      `actions/artifacts?name=production-generation-verified-${RELEASE}&per_page=100`,
      { artifacts: world.productionMarkers ?? [] },
    ],
    [
      'actions/workflows/ios-testflight.yml',
      {
        id: TESTFLIGHT_WORKFLOW_ID,
        name: 'iOS TestFlight',
        path: '.github/workflows/ios-testflight.yml',
      },
    ],
    [
      'actions/artifacts?name=testflight-upload-verified&per_page=100',
      {
        artifacts: (world.testflightMarkers ?? []).map(marker => ({
          id: marker.id,
          name: 'testflight-upload-verified',
          expired: false,
          created_at: `2026-10-01T00:00:0${marker.id % 9}Z`,
          workflow_run: { id: marker.runId },
        })),
      },
    ],
    [
      'actions/workflows/ios-testflight.yml/runs?branch=main&status=completed&per_page=100',
      { workflow_runs: world.legacyRuns ?? [] },
    ],
  ]);
  for (const marker of world.testflightMarkers ?? [])
    table.set(
      `actions/artifacts/${marker.id}/zip`,
      storedZip({
        'testflight-upload-verified.json':
          typeof marker.marker === 'string'
            ? marker.marker
            : JSON.stringify(marker.marker),
      })
    );
  for (const binary of world.binaries ?? []) {
    table.set(`actions/runs/${binary.runId}/artifacts?per_page=100`, {
      artifacts: [
        {
          id: binary.id,
          name: `testflight-binary-${binary.attempt}`,
          expired: false,
          workflow_run: { id: binary.runId },
        },
      ],
    });
    table.set(
      `actions/artifacts/${binary.id}/zip`,
      storedZip({
        'testflight-upload-attestation.json': JSON.stringify(binary.payload),
      })
    );
  }
  for (const [id, run] of Object.entries(world.testflightRuns ?? {})) {
    table.set(`actions/runs/${id}`, run);
    table.set(`actions/runs/${id}/attempts/${run.run_attempt}`, run);
  }
  for (const [key, run] of Object.entries(world.testflightAttempts ?? {}))
    table.set(`actions/runs/${key}`, run);
  for (const [key, jobs] of Object.entries(world.testflightJobs ?? {}))
    table.set(`actions/runs/${key}/jobs?per_page=100`, { jobs });
  let quotaFailures = world.quota?.failures;
  return (path: string) => {
    if (
      world.quota &&
      (path === 'rate_limit' || path.startsWith('rate_limit?'))
    ) {
      return {
        body: {
          resources: {
            core: {
              reset:
                world.quota.resetInSeconds === null
                  ? ''
                  : shellEpochSeconds() +
                    (world.quota.resetInSeconds ?? 10_000),
            },
          },
        },
      };
    }
    if (world.quota && path.includes(world.quota.path)) {
      if (quotaFailures === undefined || quotaFailures > 0) {
        if (quotaFailures !== undefined) quotaFailures -= 1;
        return { status: 403, body: { message: world.quota.message } };
      }
    }
    if (!path.startsWith(base)) return null;
    const rest = path.slice(base.length);
    return table.has(rest) ? { body: table.get(rest) as object } : null;
  };
}

export const workflowRunEnv = (overrides: Record<string, string> = {}) => ({
  EVENT_NAME: 'workflow_run',
  MANUAL_SHA: '',
  REPOSITORY: REPO,
  TRIGGER_RUN_ID: String(CONTROLLER_RUN),
  TRIGGER_RUN_ATTEMPT: '1',
  TRIGGER_RUN_EVENT: 'workflow_run',
  TRIGGER_RUN_PATH: '.github/workflows/production-controller.yml',
  TRIGGER_HEAD_BRANCH: 'main',
  TRIGGER_HEAD_SHA: RELEASE,
  TRIGGER_HEAD_REPOSITORY: REPO,
  TRIGGER_RUN_STATUS: 'completed',
  TRIGGER_RUN_CONCLUSION: 'success',
  ...overrides,
});

export const readOutputs = (path: string) =>
  Object.fromEntries(
    readFileSync(path, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map(line => [
        line.slice(0, line.indexOf('=')),
        line.slice(line.indexOf('=') + 1),
      ])
  ) as Record<string, string>;

export async function authorize(
  world: World,
  env: Record<string, string> = {}
) {
  const root = tempRoot('jovie-testflight-authorize-');
  const output = join(root, 'output');
  writeFileSync(output, '');
  const bootstrap = authorizeJob.steps?.find(
    step => step.name === 'Checkout the rate-limit hold'
  );
  const bootstrapDirectory = join(
    root,
    String(bootstrap?.with?.path || ''),
    '.github/scripts'
  );
  mkdirSync(bootstrapDirectory, { recursive: true });
  writeFileSync(
    join(bootstrapDirectory, 'gh-api-hold.sh'),
    readFileSync(resolve(repoRoot, '.github/scripts/gh-api-hold.sh'))
  );
  const result = await runWithRealGh({
    script: String(authorizeStep?.run),
    env: {
      ...workflowRunEnv(),
      ...env,
      GITHUB_OUTPUT: output,
      GITHUB_WORKSPACE: root,
      GH_API_HOLD_BUDGET_SECONDS: String(
        authorizeStep?.env?.GH_API_HOLD_BUDGET_SECONDS
      ),
      RUNNER_TEMP: root,
    },
    route: routes(world),
  });
  return { ...result, outputs: readOutputs(output) };
}

export const validMarker = (sha: string, runId: number) => ({
  sha,
  workflowRun: String(runId),
  uploadRunAttempt: '1',
  uploadJob: '9',
});

export const binaryAttestation = (
  source: string,
  transport: string,
  run = 80
) => ({
  schema: 'jovie-testflight-binary/v1',
  binarySha256: 'd'.repeat(64),
  buildNumber: '44',
  lease: {
    schema: 'jovie-testflight-release-lease/v1',
    repository: REPO,
    sourceSha: source,
    transportSha: transport,
    workflowRun: String(run),
    workflowAttempt: '1',
  },
});
export const attestedJob = (transport: string) => ({
  ...job('Upload Internal TestFlight', transport, 'success', 9),
  steps: [
    { name: 'Upload internal TestFlight build' },
    { name: 'Preserve exact uploaded binary attestation' },
  ],
});

export function readQuotaReset(stderr: string) {
  expect(stderr).toMatch(/resets at \d+/);
  const epoch = /resets at (\d+)/.exec(stderr)?.[1];
  const iso = new Date(Number(epoch) * 1000)
    .toISOString()
    .replace(/\.\d{3}Z$/, 'Z');
  return { epoch, iso };
}
