import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import { load } from 'js-yaml';
import { afterEach, describe, expect, it } from 'vitest';
import { CI_RESERVED_MS } from '../../../apps/web/scripts/vitest-duration-sequencer.mjs';
import {
  ensureBaseHistory,
  runMergeGroupStorybookCertification,
  SHALLOW_DEEPEN_DEPTHS,
} from '../../component-merge-group-storybook-cert.mjs';
import { workflowDeclaresReadyForReviewType } from '../../invariants/pr-lifecycle-contract.mjs';
import { WORKFLOW_FILE_BYTE_LIMIT } from '../../workflow-expression-budget.mjs';
import {
  EXACT_HEAD_COVERAGE_JOB_TIMEOUT_MINUTES,
  EXACT_HEAD_COVERAGE_STEP_TIMEOUT,
} from '../changed-test-coverage.mjs';
import { spawnSync } from '../child-process.mjs';
import { MERGE_GROUP_ADMISSION_WAIT_MS } from '../merge-group-admission.mjs';
import {
  MERGE_GROUP_JOB_BUDGET_MS,
  MERGE_GROUP_POLICY_DEADLINE_MS,
} from '../merge-group-member-policy.mjs';
import { NATIVE_QUEUE_POLICY } from '../merge-queue-guard.mjs';
import { resolveRealGh, runWithRealGh } from '../real-gh-harness.mjs';
import {
  createGitRunner,
  formatMetaEnv,
  LIVE_MAIN_FETCH_REF,
  resolveMergeGroupPathDiff,
} from '../resolve-merge-group-path-diff.mjs';

import {
  CI_SHELL_STEP,
  readCiWorkflowShellSource,
} from './ci-workflow-shell-source.mjs';
import {
  assertNoopFinalReceipt,
  assertNoopPathOutputs,
} from './fixtures/merge-group-noop-paths.mjs';

import { storybookShallowHistoryInput } from './fixtures/storybook-shallow-history.mjs';
import { registerForkPrGateSecurityTests } from './fork-pr-gate-contract.mjs';

const REPO_ROOT = resolve(import.meta.dirname, '..', '..', '..');
const CI_WORKFLOW_PATH = resolve(REPO_ROOT, '.github/workflows/ci.yml');
const RAW_CI_WORKFLOW = readFileSync(CI_WORKFLOW_PATH, 'utf8');
const CI_WORKFLOW = readCiWorkflowShellSource(CI_WORKFLOW_PATH);
const PATH_CHANGES_SCRIPT = readFileSync(
  resolve(REPO_ROOT, '.github/scripts/detect-ci-path-changes.sh'),
  'utf8'
);
const SETUP_NODE_PNPM_ACTION = readFileSync(
  resolve(REPO_ROOT, '.github/actions/setup-node-pnpm/action.yml'),
  'utf8'
);
const IOS_CI_WORKFLOW = readFileSync(
  resolve(REPO_ROOT, '.github/workflows/ios-ci.yml'),
  'utf8'
);
const MACOS_CI_WORKFLOW = readFileSync(
  resolve(REPO_ROOT, '.github/workflows/macos-ci.yml'),
  'utf8'
);
const IOS_TESTFLIGHT_WORKFLOW = readFileSync(
  resolve(REPO_ROOT, '.github/workflows/ios-testflight.yml'),
  'utf8'
);
const IOS_UNIT_TEST_RUNNER = readFileSync(
  resolve(REPO_ROOT, 'apps/ios/scripts/run-unit-tests.sh'),
  'utf8'
);
const IOS_UNIT_TEST_SCHEME = readFileSync(
  resolve(
    REPO_ROOT,
    'apps/ios/Jovie.xcodeproj/xcshareddata/xcschemes/JovieUnitTests.xcscheme'
  ),
  'utf8'
);
const PRODUCTION_RELEASE_WORKFLOW = readFileSync(
  resolve(REPO_ROOT, '.github/workflows/production-release.yml'),
  'utf8'
);
const PRODUCTION_CONTROLLER_WORKFLOW = readFileSync(
  resolve(REPO_ROOT, '.github/workflows/production-controller.yml'),
  'utf8'
);
const POSTDEPLOY_PROBES_WORKFLOW = readFileSync(
  resolve(REPO_ROOT, '.github/workflows/postdeploy-probes.yml'),
  'utf8'
);
const CANARY_HEALTH_GATE_WORKFLOW = readFileSync(
  resolve(REPO_ROOT, '.github/workflows/canary-health-gate.yml'),
  'utf8'
);
const FORK_GATE_WORKFLOW = readFileSync(
  resolve(REPO_ROOT, '.github/workflows/fork-pr-gate.yml'),
  'utf8'
);
const GREEN_ENROLL_WORKFLOW = readFileSync(
  resolve(REPO_ROOT, '.github/workflows/merge-queue-green-enroll.yml'),
  'utf8'
);
const SIZE_GUARD_WORKFLOW = readFileSync(
  resolve(REPO_ROOT, '.github/workflows/pr-size-guard.yml'),
  'utf8'
);
const SECURITY_WORKFLOW = readFileSync(
  resolve(REPO_ROOT, '.github/workflows/security.yml'),
  'utf8'
);
const MEMBER_POLICY = readFileSync(
  resolve(REPO_ROOT, 'scripts/lib/merge-group-member-policy.mjs'),
  'utf8'
);
const PATH_DIFF_HELPER = readFileSync(
  resolve(REPO_ROOT, 'scripts/lib/resolve-merge-group-path-diff.mjs'),
  'utf8'
);
const BRANCH_RULESET = readFileSync(
  resolve(REPO_ROOT, '.github/rulesets/branch-protection.yml'),
  'utf8'
);
const EVENT = JSON.parse(
  readFileSync(
    resolve(import.meta.dirname, 'fixtures/merge-group-checks-requested.json'),
    'utf8'
  )
);

function getJobBlock(workflow, jobKey) {
  const lines = workflow.split('\n');
  const start = lines.findIndex(line => line === `  ${jobKey}:`);
  expect(start, `Missing workflow job: ${jobKey}`).toBeGreaterThanOrEqual(0);

  const block = [];
  for (let index = start; index < lines.length; index += 1) {
    const line = lines[index];
    if (index > start && /^  [a-zA-Z0-9_-]+:/.test(line)) break;
    block.push(line);
  }
  return block.join('\n');
}

function getStepBlock(jobBlock, stepName) {
  const lines = jobBlock.split('\n');
  const stepStart = lines.findIndex(
    line => line === `      - name: ${stepName}`
  );
  expect(
    stepStart,
    `Missing workflow step: ${stepName}`
  ).toBeGreaterThanOrEqual(0);
  const stepEnd = lines.findIndex(
    (line, index) => index > stepStart && /^      - /.test(line)
  );
  return lines
    .slice(stepStart, stepEnd === -1 ? lines.length : stepEnd)
    .join('\n');
}

function getStepRunScript(jobBlock, stepName) {
  const stepLines = getStepBlock(jobBlock, stepName).split('\n');
  // `run: &anchor |` shares the script with ci-fast (structural python).
  const runStart = stepLines.findIndex(line =>
    /^ {8}run: (?:&[\w-]+ )?\|$/.test(line)
  );
  expect(runStart, `Missing run block: ${stepName}`).toBeGreaterThanOrEqual(0);
  return stepLines
    .slice(runStart + 1)
    .map(line => line.replace(/^ {10}/, ''))
    .join('\n');
}

describe('staging canary stabilization', () => {
  const workflow = CANARY_HEALTH_GATE_WORKFLOW;
  const start = 'Start deployment stabilization before setup';
  const check = getStepRunScript(workflow, 'Canary health check');

  it('starts before checkout and waits before resolving the deployment', () => {
    expect(workflow.indexOf(start)).toBeLessThan(
      workflow.indexOf('actions/checkout')
    );
    expect(workflow).toContain(
      'STABILIZATION_START: ${{ steps.stabilization.outputs.start }}'
    );
    expect(check.indexOf('sleep "$remaining"')).toBeLessThan(
      check.indexOf('resolve-deployment')
    );
  });

  it.each([
    ['101.00', 30, 30],
    ['120.00', 30, 11],
    ['131.00', 30, 0],
    ['155.00', 30, 0],
    ['155.00', 300, 246],
    ['155.00', 0, 0],
    ['90.00', 30, 30],
  ])(
    'credits only complete setup seconds from 100.99 to %s for a %is wait',
    (end, wait, expected) => {
      const begin = getStepRunScript(workflow, start)
        .replace('< /proc/uptime', '<<< "100.99"')
        .replace('>> "$GITHUB_OUTPUT"', '');
      const beforeLookup = check
        .split('if ! resolved_deployment=')[0]
        .replace('< /proc/uptime', '<<< "$1"');
      const script = `
      set -eu
      output=$(${begin})
      STABILIZATION_START=\${output#start=}
      sleep() { echo "wait=$1"; }
      ${beforeLookup}
    `;
      const result = spawnSync('bash', ['-c', script, '_', String(end)], {
        encoding: 'utf8',
        env: {
          WAIT_SECONDS: String(wait),
          DEPLOYMENT_URL: 'https://example.invalid',
        },
      });
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout.trim().split('\n').at(-1)).toBe(`wait=${expected}`);
    }
  );
});

function _materializeWorkflowDispatchScript(script) {
  return script
    .replaceAll('${{ github.event_name }}', 'workflow_dispatch')
    .replace(/\$\{\{[^}]+\}\}/g, '');
}

function getMergeGroupReachableJobText(jobBlock) {
  const lines = jobBlock.split('\n');
  const stepsIndex = lines.findIndex(line => line === '    steps:');
  if (stepsIndex < 0) return jobBlock;

  const reachable = lines.slice(0, stepsIndex + 1);
  const stepStarts = [];
  for (let index = stepsIndex + 1; index < lines.length; index += 1) {
    if (/^      - /.test(lines[index])) stepStarts.push(index);
  }
  for (let index = 0; index < stepStarts.length; index += 1) {
    const block = lines.slice(
      stepStarts[index],
      stepStarts[index + 1] ?? lines.length
    );
    const condition = block.find(line => /^        if:/.test(line)) ?? '';
    if (!condition.includes("github.event_name != 'merge_group'")) {
      reachable.push(...block);
    }
  }
  return reachable.join('\n');
}

function parseExactCiFastFailureOperands(script) {
  const condition = [...script.matchAll(/if\s+\[\[\s*(.+?)\s*\]\];\s*then/g)]
    .map(match => match[1])
    .find(candidate => candidate.includes('$TYPECHECK_RESULT'));
  const operands = (condition ?? '')
    .split(/\s+\|\|\s+/)
    .map(
      clause =>
        clause.match(
          /^"\$(TYPECHECK_RESULT|REMAINING_RESULT|PROFILE_BROWSER_RESULT|PROFILE_VIEWPORT_SWEEP_RESULT|STRUCTURAL_PYTHON_RESULT|STRUCTURAL_WEB_RESULT|STRUCTURAL_LANES_RESULT)"\s+!=\s+"success"$/
        )?.[1]
    );
  if (
    operands.sort().join() !==
    'PROFILE_BROWSER_RESULT,PROFILE_VIEWPORT_SWEEP_RESULT,REMAINING_RESULT,STRUCTURAL_LANES_RESULT,STRUCTURAL_PYTHON_RESULT,STRUCTURAL_WEB_RESULT,TYPECHECK_RESULT'
  )
    throw new Error('Invalid ci-fast fail-closed result set');
  return operands;
}

const BLOBLESS_BASE_FETCH_JOBS = new Set([
  'ci-exact-head-coverage-shard',
  'ci-exact-head-coverage',
  'ci-profile-admission-browser',
  'ci-profile-viewport-sweep',
  'ci-fast-remaining-shards',
]);

const BACKGROUND_BASE_FETCH_JOBS = new Set(['ci-fast-remaining-shards']);

describe('merge_group workflow contract', () => {
  it.each(['quota', 'malformed', 'future'])(
    'shares one pinned Node admission clock across both tokens (%s)',
    mode => {
      const { jobs } = /** @type {{ jobs: Record<string, { steps: Array<{
       * id?: string, uses?: string, run?: string, with?: {
       * ref?: string, 'sparse-checkout'?: string, 'node-version-file'?: string,
       * 'package-manager-cache'?: boolean
       * }
       * }> }> }} */ (load(RAW_CI_WORKFLOW));
      const { steps } = jobs['ci-merge-group-admission'];
      const runIndex = steps.findIndex(step => step.id === 'admission');
      const setupIndex = steps.findIndex(step =>
        /^actions\/setup-node@[a-f0-9]{40}$/.test(step.uses ?? '')
      );
      const checkout = steps[0].with;
      const scratch = mkdtempSync(join(tmpdir(), 'admission-clock-'));
      const event = join(scratch, 'event.json');
      const output = join(scratch, 'output');
      const trace = join(scratch, 'trace');
      const preload = join(scratch, 'preload.mjs');
      const startMs = 1_800_000_000_000;
      const currentMs = startMs + 2_000;
      const reset = (startMs + MERGE_GROUP_ADMISSION_WAIT_MS - 10_000) / 1000;
      const sourceTime =
        mode === 'malformed'
          ? 'invalid'
          : mode === 'future'
            ? currentMs + 1
            : startMs;
      const head = '2'.repeat(40);
      try {
        writeFileSync(
          event,
          JSON.stringify({
            action: 'checks_requested',
            repository: { full_name: 'JovieInc/Jovie' },
            merge_group: {
              base_ref: 'refs/heads/main',
              base_sha: '1'.repeat(40),
              head_commit: { id: head },
              head_ref: 'refs/heads/gh-readonly-queue/main/pr-123-deadbeef',
              head_sha: head,
            },
          })
        );
        writeFileSync(output, '');
        writeFileSync(trace, '');
        writeFileSync(
          preload,
          `
          import { appendFileSync } from 'node:fs';
          const { ADMISSION_STARTED_MS, GH_TOKEN, ADMISSION_TEST_TRACE } = process.env;
          const record = entry => appendFileSync(ADMISSION_TEST_TRACE, JSON.stringify(entry) + '\\n');
          Date.now = () => ADMISSION_STARTED_MS === undefined ? ${JSON.stringify(sourceTime)} : ${currentMs};
          if (ADMISSION_STARTED_MS !== undefined) record(['attempt', GH_TOKEN, ADMISSION_STARTED_MS]);
          globalThis.fetch = async url => {
            const { pathname } = new URL(url);
            record(['fetch', GH_TOKEN, pathname]);
            if (pathname !== '/rate_limit') throw new Error('unexpected admission request');
            const resource = { remaining: 0, reset: ${reset} };
            return Response.json({ resources: { core: resource, graphql: resource } });
          };
        `
        );
        const result = spawnSync(
          'bash',
          [
            '-c',
            `date() { printf '%s\\n' '${startMs / 1000}%3N'; }\n${steps[runIndex].run}`,
          ],
          {
            cwd: REPO_ROOT,
            encoding: 'utf8',
            timeout: 10_000,
            env: {
              PATH: `${dirname(process.execPath)}${delimiter}${process.env.PATH}`,
              HOME: scratch,
              RUNNER_TEMP: scratch,
              GH_TOKEN: 'repo',
              ADMISSION_APP_TOKEN: 'app',
              ADMISSION_TEST_TRACE: trace,
              GITHUB_API_URL: 'https://api.github.test',
              GITHUB_EVENT_PATH: event,
              GITHUB_OUTPUT: output,
              GITHUB_REPOSITORY: 'JovieInc/Jovie',
              GITHUB_SHA: head,
              NODE_OPTIONS: `--import=${pathToFileURL(preload).href}`,
            },
          }
        );
        expect(result.error).toBeUndefined();
        expect(result.status, result.stderr).toBe(1);
        const attempts = ['app', 'repo'].flatMap(token => [
          ['attempt', token, String(sourceTime)],
          ...(mode === 'quota' ? [['fetch', token, '/rate_limit']] : []),
        ]);
        expect(
          readFileSync(trace, 'utf8')
            .trim()
            .split('\n')
            .map(line => JSON.parse(line))
        ).toEqual(attempts);
        const diagnostic =
          mode === 'quota'
            ? 'GitHub rate-limit recovery does not fit within the admission budget'
            : `${mode} admission start`;
        expect(result.stderr.match(new RegExp(diagnostic, 'g'))).toHaveLength(
          mode === 'quota' ? 1 : 2
        );
        expect(readFileSync(output, 'utf8')).toBe('');
        expect(checkout?.ref).toBe('main');
        expect(checkout?.['sparse-checkout']?.split(/\s+/)).toContain('.nvmrc');
        expect(setupIndex).toBeGreaterThan(0);
        expect(setupIndex).toBeLessThan(runIndex);
        expect(steps[setupIndex].with?.['node-version-file']).toBe('.nvmrc');
        expect(steps[setupIndex].with?.['package-manager-cache']).toBe(false);
      } finally {
        rmSync(scratch, { recursive: true, force: true });
      }
    }
  );

  it('keeps ci.yml under the size GitHub will start', () => {
    // A 515,363-byte ci.yml produced startup_failure runs with zero jobs
    // (runs 45001660220 and 45001666190); 507,101 bytes started normally.
    // Move long scripts or path lists into files instead of growing ci.yml.
    expect(Buffer.byteLength(RAW_CI_WORKFLOW, 'utf8')).toBeLessThanOrEqual(
      WORKFLOW_FILE_BYTE_LIMIT
    );
  });

  it('executes only checked-in and expression-free CI shell programs', () => {
    const referenced = [...RAW_CI_WORKFLOW.matchAll(CI_SHELL_STEP)].map(
      match => match.groups.script
    );
    const programs = readdirSync(resolve(REPO_ROOT, '.github/scripts/ci'))
      .filter(file => file.endsWith('.sh'))
      .map(file => `.github/scripts/ci/${file}`);
    expect([...new Set(referenced)].sort()).toEqual(programs.sort());
    expect(programs.length).toBeGreaterThan(0);
    for (const program of programs) {
      const path = resolve(REPO_ROOT, program);
      expect(readFileSync(path, 'utf8')).not.toContain('${{');
      const check = spawnSync('bash', ['-n', path], { encoding: 'utf8' });
      expect(check.status, `${program}: ${check.stderr}`).toBe(0);
    }
  });

  it('keeps workflow-specific lanes selected when an extracted shell program changes', () => {
    const root = mkdtempSync(join(tmpdir(), 'ci-program-routing-'));
    const receipt = join(root, 'product-lane-classification');
    mkdirSync(receipt);
    const output = join(root, 'output');
    const pathRules = PATH_CHANGES_SCRIPT.slice(
      PATH_CHANGES_SCRIPT.indexOf('TEST_PERFORMANCE_PATTERN=')
    );
    const scripts = [
      ['-c', `set -euo pipefail\nemit_ci_lanes() { :; }\n${pathRules}`],
      [
        resolve(
          REPO_ROOT,
          '.github/scripts/ci/select-marketing-visual-gates.sh'
        ),
      ],
    ];
    const classify = file => {
      writeFileSync(join(receipt, 'changed-paths.txt'), `${file}\n`);
      writeFileSync(output, '');
      for (const args of scripts) {
        const result = spawnSync('bash', args, {
          cwd: REPO_ROOT,
          env: {
            ...process.env,
            CHANGED_FILES: file,
            EVENT_NAME: 'merge_group',
            GITHUB_OUTPUT: output,
            IS_FORK: 'false',
            RUNNER_TEMP: root,
          },
          encoding: 'utf8',
        });
        expect(result.status, result.stderr).toBe(0);
      }
      return readFileSync(output, 'utf8');
    };
    try {
      const workflow = classify('.github/workflows/ci.yml');
      expect(workflow).toContain('run_dashboard_lighthouse=true');
      expect(workflow).toContain('run_marketing_dom=true');
      for (const program of [
        '.github/scripts/detect-ci-path-changes.sh',
        '.github/scripts/select-ci-structural-lane.sh',
        '.github/scripts/ci/run-onboarding-lighthouse.sh',
      ]) {
        expect(classify(program), program).toBe(workflow);
      }
      expect(classify('.github/scripts/ci/README.md')).toContain(
        'run_dashboard_lighthouse=false'
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('runs the web build for changelog-only releases without turning ordinary docs into builds', () => {
    const script = PATH_CHANGES_SCRIPT.slice(
      PATH_CHANGES_SCRIPT.indexOf(
        '# CHANGELOG.md is customer-facing web content'
      ),
      PATH_CHANGES_SCRIPT.indexOf('# Test paths')
    );
    const directory = mkdtempSync(join(tmpdir(), 'changelog-ci-routing-'));
    try {
      for (const { files, builds, code = builds } of [
        { files: 'CHANGELOG.md', builds: true },
        { files: 'docs/changelog.md', builds: false },
        {
          files: 'docs/playbooks/growth-presence-repair-offer.playbook.md',
          builds: false,
          code: true,
        },
        { files: 'docs/playbooks/TEMPLATE.md', builds: false },
        { files: 'README.md', builds: false },
      ]) {
        const output = join(directory, 'outputs');
        writeFileSync(output, '');
        const result = spawnSync(
          'bash',
          ['-c', 'emit_ci_lanes() { :; };\n' + script],
          {
            env: {
              ...process.env,
              CHANGED_FILES: files,
              GITHUB_OUTPUT: output,
            },
            encoding: 'utf8',
          }
        );
        expect(result.status, result.stderr).toBe(0);
        expect(readFileSync(output, 'utf8')).toContain('run_build=' + builds);
        expect(readFileSync(output, 'utf8')).toContain(
          'has_code_changes=' + code
        );
      }
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
  it('accepts reordered exact ci-fast failure operands', () => {
    expect(
      parseExactCiFastFailureOperands(
        'if [[ "$PROFILE_BROWSER_RESULT" != "success" || "$PROFILE_VIEWPORT_SWEEP_RESULT" != "success" || "$STRUCTURAL_LANES_RESULT" != "success" || "$STRUCTURAL_WEB_RESULT" != "success" || "$STRUCTURAL_PYTHON_RESULT" != "success" || "$TYPECHECK_RESULT" != "success" || "$REMAINING_RESULT" != "success" ]]; then'
      )
    ).toHaveLength(7);
  });

  it('rejects a ci-fast failure condition missing a required operand', () => {
    expect(() =>
      parseExactCiFastFailureOperands(
        'if [[ "$TYPECHECK_RESULT" != "success" || "$REMAINING_RESULT" != "success" ]]; then'
      )
    ).toThrow('Invalid ci-fast fail-closed result set');
  });

  it('models a checks_requested combined-head event', () => {
    expect(EVENT.action).toBe('checks_requested');
    expect(EVENT.merge_group.base_ref).toBe('refs/heads/main');
    expect(EVENT.merge_group.base_sha).toMatch(/^[0-9a-f]{40}$/);
    expect(EVENT.merge_group.head_sha).toMatch(/^[0-9a-f]{40}$/);
    expect(EVENT.merge_group.head_ref).toContain('gh-readonly-queue/main/');
  });

  it('reuses one validated dependency workspace across isolated merge-group jobs', () => {
    const producer = getJobBlock(CI_WORKFLOW, 'ci-merge-group-workspace');
    expect(producer).toContain("github.event_name == 'merge_group'");
    expect(producer).toContain('github.event.merge_group.head_sha');
    expect(producer).toContain('save_merge_group_workspace:');
    expect(producer).toContain(
      'node scripts/lib/ci-dependency-workspace.mjs validate'
    );

    const consumers =
      'ci-fast-typecheck ci-fast-remaining-shards ci-profile-admission-browser ci-profile-viewport-sweep ci-fast-structural-python ci-fast-structural-web ci-fast-structural-lanes-shards ci-promptfoo-evals ci-golden-eval-set ci-build-layout ci-build-ovie ci-typecheck-ovie ci-storybook-surfaces ci-cross-product-integration ci-unit-tests ci-exact-head-coverage-shard ci-golden-path-lock ci-visual-snapshot-compare ci-visual-snapshot-homepage ci-visual-marketing-dom ci-visual-marketing-routes drizzle-migration-guard';
    for (const jobId of consumers.split(' ')) {
      const job = getJobBlock(CI_WORKFLOW, jobId);
      expect(job, jobId).toContain('ci-merge-group-workspace');
      expect(job, jobId).toContain("reuse_merge_group_workspace: 'true'");
    }
    // Regression: light Node (actions/setup-node only, no pnpm workspace) fails
    // UpdateTest mesh proofs that need apps/desktop/node_modules
    // (MG run 46546853291 shards a/d). Keep setup-node-pnpm + workspace reuse.
    const lanes = getJobBlock(CI_WORKFLOW, 'ci-fast-structural-lanes-shards');
    expect(lanes).toMatch(/uses: \.\/\.github\/actions\/setup-node-pnpm/);
    expect(lanes).toContain("reuse_merge_group_workspace: 'true'");
    expect(lanes).not.toMatch(/uses:\s*actions\/setup-node@/);

    for (const fragment of [
      'key: pnpm-node-modules-v5-',
      "github.event_name == 'merge_group' && inputs.reuse_merge_group_workspace == 'true'",
      'Prepared merge-group dependency workspace was not restored.',
      'node scripts/lib/ci-dependency-workspace.mjs prepare',
      'node scripts/lib/ci-dependency-workspace.mjs validate',
    ])
      expect(SETUP_NODE_PNPM_ACTION).toContain(fragment);
  });

  it('runs deterministic CI against the synthetic base-to-head diff', () => {
    expect(CI_WORKFLOW).toMatch(/merge_group:\n\s+types: \[checks_requested\]/);
    expect(PATH_CHANGES_SCRIPT).toContain(
      'MERGE_GROUP_BASE_SHA="${EVENT_MERGE_GROUP_BASE_SHA}"'
    );
    expect(PATH_CHANGES_SCRIPT).toContain(
      'MERGE_GROUP_HEAD_SHA="${EVENT_MERGE_GROUP_HEAD_SHA}"'
    );
    expect(PATH_CHANGES_SCRIPT).toContain(
      'git show "${MERGE_GROUP_BASE_SHA}:scripts/lib/resolve-merge-group-path-diff.mjs"'
    );
    expect(PATH_CHANGES_SCRIPT).toContain('node "$TRUSTED_PATH_DIFF_RESOLVER"');
    expect(PATH_CHANGES_SCRIPT).not.toContain(
      'node scripts/lib/resolve-merge-group-path-diff.mjs \\'
    );
    expect(PATH_CHANGES_SCRIPT).not.toContain(
      'source "$PATH_DIFF_DIR/meta.env"'
    );
    expect(PATH_CHANGES_SCRIPT).toContain(
      'git show "${MERGE_GROUP_BASE_SHA}:scripts/lib/ci-repo-lanes.mjs"'
    );
    expect(PATH_CHANGES_SCRIPT).toContain('node "$TRUSTED_CI_REPO_LANES"');
    expect(PATH_CHANGES_SCRIPT).not.toContain(
      'node scripts/lib/ci-repo-lanes.mjs'
    );
    expect(PATH_CHANGES_SCRIPT).toContain('--base "$MERGE_GROUP_BASE_SHA"');
    expect(PATH_CHANGES_SCRIPT).toContain('--head "$MERGE_GROUP_HEAD_SHA"');
    expect(PATH_DIFF_HELPER).toContain(
      "['diff', '--no-renames', '--name-only', `${baseSha}...${headSha}`]"
    );
    expect(CI_WORKFLOW).not.toContain('withgraphite/graphite-ci-action');
    expect(CI_WORKFLOW).not.toContain('steps.graphite');
  });

  it('revalidates size after contract edits without draft-state or label churn', () => {
    const sourceRevisionTrigger = 'types: [opened, synchronize, reopened]';

    // Draft state does not change the source SHA. The original source checks
    // remain authoritative when the owner pairs ready with native auto-merge.
    expect(SIZE_GUARD_WORKFLOW).toContain(
      'types: [opened, synchronize, reopened, edited]'
    );
    expect(FORK_GATE_WORKFLOW).toContain(
      `pull_request:\n    ${sourceRevisionTrigger}`
    );
    expect(FORK_GATE_WORKFLOW).toContain(
      `pull_request_target:\n    ${sourceRevisionTrigger}`
    );
    expect(CI_WORKFLOW).not.toContain('ready_for_review');
    expect(SIZE_GUARD_WORKFLOW).not.toContain('ready_for_review');
    expect(FORK_GATE_WORKFLOW).not.toContain('ready_for_review');
    expect(SIZE_GUARD_WORKFLOW).toMatch(
      /merge_group:\n\s+types: \[checks_requested\]/
    );
    // The merge-group Fork PR Gate context comes from PR Size Guard's workflow.
    expect(FORK_GATE_WORKFLOW).not.toMatch(/^\s*merge_group:\s*$/m);
  });

  it('reserves ready_for_review for the green-enroll admission wake only', () => {
    const workflowDir = resolve(REPO_ROOT, '.github/workflows');
    const offenders = readdirSync(workflowDir)
      .filter(file => file.endsWith('.yml') || file.endsWith('.yaml'))
      .filter(file => file !== 'merge-queue-green-enroll.yml')
      // Lightweight JOV-INV-020 policy only; must catch ready on draft stack children.
      .filter(file => file !== 'draft-stack-policy.yml')
      .filter(file => {
        const source = readFileSync(resolve(workflowDir, file), 'utf8');
        return workflowDeclaresReadyForReviewType(source);
      });

    // A ready transition must never earn an unchanged head a second CI
    // flight. merge-queue-green-enroll.yml is the sole subscriber: it admits
    // the already-green head and still skips drafts.
    expect(offenders).toEqual([]);
    expect(existsSync(resolve(workflowDir, 'auto-merge-default.yml'))).toBe(
      false
    );
    expect(workflowDeclaresReadyForReviewType(GREEN_ENROLL_WORKFLOW)).toBe(
      true
    );
    expect(GREEN_ENROLL_WORKFLOW).toContain(
      'types: [converted_to_draft, labeled, unlabeled, reopened, ready_for_review]'
    );
    expect(getJobBlock(GREEN_ENROLL_WORKFLOW, 'enroll')).toContain(
      "(github.event_name != 'pull_request_target' || github.event.pull_request.draft == false)"
    );
  });

  it('rejects every valid YAML spelling of a ready_for_review type', () => {
    const unsafeDeclarations = [
      'types: [opened, ready_for_review]',
      'types: ready_for_review',
      'types:\n  - opened\n  - ready_for_review',
      'types: [\n  opened,\n  ready_for_review\n]',
    ];
    for (const declaration of unsafeDeclarations) {
      expect(workflowDeclaresReadyForReviewType(declaration)).toBe(true);
    }
    expect(
      workflowDeclaresReadyForReviewType(
        'types:\n  - opened\n  - synchronize\n  - reopened'
      )
    ).toBe(false);
  });

  it('routes merge-group unit shards through heartbeat and warm-canary gate', () => {
    const route = getJobBlock(CI_WORKFLOW, 'ci-unit-runner-route');
    const units = getJobBlock(CI_WORKFLOW, 'ci-unit-tests');
    expect(route).toContain("github.event_name == 'merge_group'");
    expect(route).toContain('unit-runner-warm-canary-gate.mjs');
    expect(route).toContain('[ "$WARM_GATE" = \'open\' ]');
    expect(units).toContain('ci-unit-runner-route');
    expect(units).toContain("runner_class == 'fixed' && 'jovie-runner'");
    expect(units).toContain('unit_max_parallel');
    expect(units).toContain('unit-runner-route-policy.json');
  });

  it('admits expensive queue lanes only while exact external gates are green', () => {
    const admission = getJobBlock(CI_WORKFLOW, 'ci-merge-group-admission');
    const sizeGuard = getJobBlock(SIZE_GUARD_WORKFLOW, 'merge-group-size');
    expect(admission).toContain('needs: [ci-path-changes]');
    expect(admission).toContain("github.event_name == 'merge_group'");
    expect(admission).toContain(
      'runs-on: ${{ vars.MERGE_GATE_POOL == \'fixed\' && fromJSON(\'["self-hosted","Linux","X64","jovie-fixed"]\') || \'ubuntu-latest\' }}'
    );
    expect(admission).toContain('timeout-minutes: 12');
    expect(admission).not.toContain('sleep "$wait_s"');
    expect(admission).toContain('actions: read');
    expect(admission).toContain(
      "admitted: ${{ steps.admission.outputs.admitted || 'false' }}"
    );
    expect(admission).toContain('checks: read');
    expect(admission).toContain('contents: read');
    expect(admission).toContain(
      "pr_number: ${{ steps.admission.outputs.pr_number || '' }}"
    );
    expect(admission).toContain(
      "source_head_sha: ${{ steps.admission.outputs.source_head_sha || '' }}"
    );
    expect(admission).toContain('pull-requests: read');
    expect(admission).toContain('ref: main');
    expect(admission).toContain('node "$policy" --print-contract-version');
    expect(admission).toContain("admitted_value=\"$(sed -n 's/^admitted=//p'");
    expect(admission).toContain("$admitted_value\" != 'true'");
    expect(admission).toContain("$admitted_value\" != 'false'");
    expect(admission).toContain("echo 'admitted=true'");
    expect(admission).toContain(
      'refs/heads/gh-readonly-queue/main/pr-([1-9][0-9]*)-[0-9a-f]{40}'
    );
    expect(admission).toContain('echo "pr_number=${BASH_REMATCH[1]}"');
    expect(admission).toContain('echo "synthetic_head_sha=$GITHUB_SHA"');
    expect(admission).toContain("echo 'source_head_sha='");
    expect(admission).toContain(
      "echo 'current_queue_state=LEGACY_EXACT_REF_BOOTSTRAP'"
    );
    expect(admission).not.toContain(
      'ref: ${{ github.event.merge_group.base_sha }}'
    );
    expect(admission).toContain('persist-credentials: false');
    expect(admission).toContain('id: admission');
    expect(admission).toContain('GH_TOKEN: ${{ github.token }}');
    expect(admission).toContain(
      "policy='scripts/lib/merge-group-admission.mjs'"
    );
    expect(admission).toContain('node "$policy"');
    // JOV-8754: the only secret admission may touch is the Jovie Bot key for a
    // read-only installation token (the ci-merge-group-supersede pattern),
    // with GITHUB_TOKEN as the fail-closed fallback.
    expect(admission.match(/secrets\.[A-Z_]+/g)).toEqual([
      'secrets.JOVIE_BOT_PRIVATE_KEY',
    ]);
    expect(admission).toContain('continue-on-error: true');
    for (const scope of [
      'permission-actions: read',
      'permission-checks: read',
      'permission-contents: read',
      'permission-pull-requests: read',
    ])
      expect(admission).toContain(scope);
    expect(admission).not.toMatch(/permission-[a-z-]+: write/);
    expect(admission).toContain(
      'ADMISSION_APP_TOKEN: ${{ steps.admission-token.outputs.token }}'
    );
    expect(admission).toContain(
      'GH_TOKEN="$ADMISSION_APP_TOKEN" GITHUB_OUTPUT="$attempt_output" node "$policy"'
    );
    expect(admission).toContain(
      'GITHUB_OUTPUT="$attempt_output" node "$policy"\n'
    );
    expect(admission).toContain('cat "$attempt_output" >> "$GITHUB_OUTPUT"');
    expect(MEMBER_POLICY).not.toContain("from 'node:child_process'");
    expect(MEMBER_POLICY).not.toContain("runGit(['fetch'");
    expect(MEMBER_POLICY).toContain('/git/trees/${treeSha}?recursive=1');
    // External admission producers: the job clock includes runner
    // provisioning (observed 69s), so a sub-3-minute budget can cancel a
    // passing run and fail admission closed on a CANCELLED required check.
    // Each producer must still conclude before admission stops polling.
    for (const [producerName, producer] of [
      ['PR Size Guard', sizeGuard],
      ['Fork PR Gate', getJobBlock(SIZE_GUARD_WORKFLOW, 'merge-group-fork')],
    ]) {
      const producerTimeoutMinutes = Number(
        producer.match(/timeout-minutes:\s*(\d+)/)?.[1]
      );
      expect(producerTimeoutMinutes, producerName).toBeGreaterThanOrEqual(3);
      expect(producerTimeoutMinutes * 60_000, producerName).toBeLessThanOrEqual(
        MERGE_GROUP_ADMISSION_WAIT_MS / 2
      );
    }
    // Fork PR Gate starts after Size Guard; both full job budgets must fit
    // within the admission polling window even if each consumes its limit.
    const sizeMinutes = Number(
      sizeGuard.match(/timeout-minutes:\s*(\d+)/)?.[1]
    );
    const forkMinutes = Number(
      getJobBlock(SIZE_GUARD_WORKFLOW, 'merge-group-fork').match(
        /timeout-minutes:\s*(\d+)/
      )?.[1]
    );
    expect((sizeMinutes + forkMinutes) * 60_000).toBeLessThan(
      MERGE_GROUP_ADMISSION_WAIT_MS
    );
    expect(sizeGuard).toContain('GH_TOKEN: ${{ github.token }}');
    expect(sizeGuard).toContain('--policy=size');
    expect(sizeGuard).toContain('--policy=size --also=fork');
    expect(MERGE_GROUP_POLICY_DEADLINE_MS).toBeLessThan(60_000);
    // Holds share the Size Guard job clock, which already includes provisioning.
    expect(MERGE_GROUP_JOB_BUDGET_MS).toBeGreaterThan(
      MERGE_GROUP_POLICY_DEADLINE_MS
    );
    expect(MERGE_GROUP_JOB_BUDGET_MS).toBeLessThanOrEqual(100_000);
    // A still-running required check must be able to finish: the helper
    // polls for minutes, and the job timeout leaves >=90s for setup so the
    // helper's pending diagnostic (not a hard cancel) is the failure mode.
    expect(MERGE_GROUP_ADMISSION_WAIT_MS).toBeGreaterThanOrEqual(300_000);
    const admissionTimeoutMinutes = Number(
      admission.match(/timeout-minutes:\s*(\d+)/)?.[1]
    );
    expect(
      admissionTimeoutMinutes * 60_000 - MERGE_GROUP_ADMISSION_WAIT_MS
    ).toBeGreaterThanOrEqual(90_000);
    expect(admissionTimeoutMinutes).toBeLessThan(15);
    expect(admission).toContain('scripts/lib/merge-group-budget.mjs');
    for (const jobId of ['ci-fast-typecheck', 'ci-fast-remaining-shards']) {
      const job = getJobBlock(CI_WORKFLOW, jobId);
      expect(job, jobId).toContain('ci-merge-group-admission');
      expect(job, jobId).toMatch(/if: (&[\w-]+ )?>-\s+!cancelled\(\) &&/);
      expect(job, jobId).not.toContain('always()');
      expect(job, jobId).toContain("github.event_name != 'merge_group'");
      expect(job, jobId).toContain(
        "needs.ci-merge-group-admission.result == 'success'"
      );
      expect(job, jobId).toContain(
        "needs.ci-merge-group-admission.outputs.admitted == 'true'"
      );
      // JOV-12618 remainder: same-tree typecheck/lint reuse (JOV-13081).
      expect(job, jobId).toContain('Decide typecheck/lint reuse');
      expect(job, jobId).toContain(
        'node scripts/lib/merge-group-typecheck-lint-reuse.mjs'
      );
      expect(job, jobId).toContain(
        'needs.ci-merge-group-admission.outputs.source_head_sha'
      );
    }

    const typecheck = getJobBlock(CI_WORKFLOW, 'ci-fast-typecheck');
    expect(typecheck).toContain("steps.reuse.outputs.reuse != 'true'");
    expect(typecheck).toContain(
      'Validate CI/release incident prevention contract'
    );

    const remaining = getJobBlock(CI_WORKFLOW, 'ci-fast-remaining-shards');
    expect(remaining).toContain("CI_FAST_SKIP_STRUCTURAL: 'true'");
    expect(remaining).toContain('CI_FAST_SKIP_LANE_IDS:');
    expect(remaining).toContain("CI_FAST_ONLY_STRUCTURAL: 'true'");
    // JOV-12618: PRs path-gate; docs-only merge groups may skip; else skip=false.
    const structural = readFileSync(
      resolve(REPO_ROOT, '.github/scripts/select-ci-structural-lane.sh'),
      'utf8'
    );
    expect(structural).toContain('"${GITHUB_EVENT_NAME}" == "pull_request"');
    expect(structural).toContain(
      '"${GITHUB_EVENT_NAME}" == "merge_group" && "${STRUCTURAL_DOCS_ONLY:-}" == "true"'
    );
    for (const input of [
      'echo "skip=false"',
      'apps/web/\\.storybook/',
      'apps/web/package\\.json$',
      'apps/web/scripts/',
      'package\\.json$',
      'shared-ui-visual-arbitrary',
      'apps/web/tests/',
    ])
      expect(structural).toContain(input);
    expect(structural).not.toContain('chromatic\\.config\\.json$');
    // Control-lane paths moved to data (JOV-6837).
    expect(
      readFileSync(
        resolve(REPO_ROOT, '.github/ci-harness/structural-control-paths.ere'),
        'utf8'
      )
    ).toContain('scripts/doc-freshness-lint');

    for (const jobId of [
      'ci-unit-tests',
      'ci-build-layout',
      'ci-build-ovie',
      'ci-typecheck-ovie',
      'ci-storybook-surfaces',
      'ci-ios',
      'ci-macos',
      'ci-cross-product-integration',
      'ci-product-lane-receipt',
      'ci-promptfoo-evals',
      'ci-golden-eval-set',
    ]) {
      const job = getJobBlock(CI_WORKFLOW, jobId);
      expect(job, jobId).toContain('ci-merge-group-admission');
      expect(job, jobId).toContain('always()');
      expect(job, jobId).toContain("github.event_name != 'merge_group'");
      expect(job, jobId).toContain(
        "needs.ci-merge-group-admission.result == 'success'"
      );
      expect(job, jobId).toContain(
        "needs.ci-merge-group-admission.outputs.admitted == 'true'"
      );
    }

    const ciFast = getJobBlock(CI_WORKFLOW, 'ci-fast');
    expect(ciFast).toContain('ci-fast-typecheck');
    expect(ciFast).toContain('ci-fast-remaining');
    expect(ciFast).toContain('always()');
    expect(ciFast).toContain("needs.ci-path-changes.result == 'success'");
    expect(ciFast).toContain("github.event_name != 'merge_group'");
    expect(ciFast).toContain(
      "needs.ci-merge-group-admission.result == 'success'"
    );
    expect(ciFast).toContain(
      "needs.ci-merge-group-admission.outputs.admitted == 'true'"
    );
    expect(ciFast).toContain('TYPECHECK_RESULT');
    expect(ciFast).toContain('REMAINING_RESULT');
    expect(ciFast).toContain('PROFILE_BROWSER_RESULT');
    expect(parseExactCiFastFailureOperands(ciFast)).toHaveLength(7);
    expect(ciFast).toContain('exit 1');
    const units = getJobBlock(CI_WORKFLOW, 'ci-unit-tests');
    expect(units).toContain('ci-unit-runner-route');
    expect(units).toMatch(
      /github\.event_name == 'push' &&\s+github\.ref == 'refs\/heads\/main'/
    );
    for (const jobId of [
      'ci-build-layout',
      'ci-build-ovie',
      'ci-typecheck-ovie',
      'ci-storybook-surfaces',
    ]) {
      expect(getJobBlock(CI_WORKFLOW, jobId), jobId).toMatch(
        /github\.event_name == 'push' &&\s+github\.ref == 'refs\/heads\/main'/
      );
    }

    for (const jobId of [
      'ci-unit-runner-route',
      'ci-risk-classifier',
      'ci-secret-scan',
      'drizzle-migration-guard',
    ]) {
      expect(getJobBlock(CI_WORKFLOW, jobId), jobId).not.toContain(
        'ci-merge-group-admission'
      );
    }
  });

  it('runs unsharded quarantine retries in exactly one unit shard', () => {
    const units = getJobBlock(CI_WORKFLOW, 'ci-unit-tests');
    const step = units.slice(
      units.indexOf('- name: Run quarantined unit tests (retries)'),
      units.indexOf('- name: Run Ovie route')
    );
    expect(step).toMatch(/has_unit == 'true' && matrix\.shard == '7\/14'\n/);
    expect(step).not.toContain('--shard');
  });

  it('reserves sequencer capacity only on the shards that run pinned CI work', () => {
    const units = getJobBlock(CI_WORKFLOW, 'ci-unit-tests');
    const matrix = units.match(/^ {8}shard: \[(.+)\]$/m)?.[1];
    const shards = [...(matrix ?? '').matchAll(/'(\d+\/\d+)'/g)].map(m => m[1]);
    expect(shards.length).toBeGreaterThan(1);
    expect(new Set(shards).size).toBe(shards.length);
    shards.forEach((shard, i) =>
      expect(shard).toBe(`${i + 1}/${shards.length}`)
    );
    const pinned = [
      ...new Set(
        [...units.matchAll(/matrix\.shard == '(\d+\/\d+)'/g)].map(m => m[1])
      ),
    ].sort();
    for (const shard of pinned) expect(shards).toContain(shard);
    expect(Object.keys(CI_RESERVED_MS).sort()).toEqual(pinned);
  });

  it('runs packages/ui in its own unit matrix entry, off the web shards', () => {
    const units = getJobBlock(CI_WORKFLOW, 'ci-unit-tests');
    const matrix = units.match(/^ {8}shard: \[(.+)\]$/m)?.[1] ?? '';
    const entries = [...matrix.matchAll(/'([^']+)'/g)].map(m => m[1]);
    expect(entries.filter(entry => !/^\d+\/\d+$/.test(entry))).toEqual([
      'packages/ui',
    ]);
    const stepIf = name => {
      const start = units.indexOf(`- name: ${name}\n`);
      expect(start, name).toBeGreaterThan(-1);
      return units.slice(start).match(/\n\s+if: (.+)\n/)?.[1];
    };
    // The web Vitest and its web-only setup never run on the ui entry, so
    // `--shard=packages/ui` is never handed to Vitest.
    for (const name of ['Load quarantined unit tests', 'Run unit tests']) {
      expect(stepIf(name), name).toContain("matrix.shard != 'packages/ui'");
    }
    expect(stepIf('Run packages/ui unit tests')).toBe(
      "steps.check_changes.outputs.run_full_ci == 'true' && matrix.shard == 'packages/ui'"
    );
    // Parallel, not pinned: no web shard carries a packages/ui reservation.
    expect(units).not.toMatch(
      /matrix\.shard == '\d+\/\d+'\n\s+run: pnpm turbo test --filter=@jovie\/ui/
    );
    expect(Object.keys(CI_RESERVED_MS)).not.toContain('packages/ui');
  });

  it('keeps Codecov reporting outages advisory without masking test or coverage failures', () => {
    /** @typedef {{ name?: string, 'continue-on-error'?: boolean, if?: string, with?: { fail_ci_if_error?: boolean } }} ReportingStep */
    const jobs =
      /** @type {{ jobs: Record<string, { 'continue-on-error'?: boolean, steps: ReportingStep[] }> }} */ (
        load(CI_WORKFLOW)
      ).jobs;
    const units = jobs['ci-unit-tests'];
    const step = name => {
      const match = units.steps.find(candidate => candidate.name === name);
      expect(match, name).toBeDefined();
      return match;
    };
    // Bootstrap/download failures happen before fail_ci_if_error takes effect.
    const report = step('Upload test results to Codecov');
    expect(report['continue-on-error']).toBe(true);
    expect(report.with?.fail_ci_if_error).toBe(false);
    expect(report.if).toContain("github.event_name != 'merge_group'");
    expect(units['continue-on-error']).toBeUndefined();
    for (const name of [
      'Run unit tests',
      'Run Ovie route and private-boundary coverage',
      'Run packages/ui unit tests',
      'Preserve completed unit-shard diagnosis',
    ]) {
      expect(step(name)['continue-on-error'], name).toBeUndefined();
    }
    for (const job of [
      'ci-exact-head-coverage-shard',
      'ci-exact-head-coverage',
    ]) {
      expect(jobs[job]['continue-on-error'], job).toBeUndefined();
      for (const requiredStep of jobs[job].steps) {
        expect(
          requiredStep['continue-on-error'],
          requiredStep.name
        ).toBeUndefined();
      }
    }
  });

  it('requires Ovie coverage and an independent build in the selected web gate', () => {
    const units = getJobBlock(CI_WORKFLOW, 'ci-unit-tests');
    const build = getJobBlock(CI_WORKFLOW, 'ci-build-ovie');
    const typecheck = getJobBlock(CI_WORKFLOW, 'ci-typecheck-ovie');
    const buildLayout = getJobBlock(CI_WORKFLOW, 'ci-build-layout');
    const ovieTests = units.slice(
      units.indexOf(
        '      - name: Run Ovie route and private-boundary coverage'
      ),
      units.indexOf('      - name: Preserve Ovie coverage evidence')
    );
    expect(ovieTests).toContain("matrix.shard == '1/14'");
    expect(ovieTests).toContain('pnpm --filter @jovie/ovie test');
    expect(ovieTests).not.toContain('continue-on-error');
    const ovieBuild = build.slice(
      build.indexOf('      - name: Build independent Ovie app')
    );
    expect(build).toContain('name: Ovie Build (combined)');
    expect(build).not.toContain('fetch-depth: 0');
    expect(build).not.toContain('setup-playwright');
    // The absent-app guard is preserved on both the setup and build steps.
    expect(
      build.match(/if: hashFiles\('apps\/ovie\/package\.json'\) != ''/g)
    ).toHaveLength(3);
    expect(buildLayout).not.toContain('@jovie/ovie');
    expect(ovieBuild).toContain('pnpm --filter @jovie/ovie build');
    expect(ovieBuild).toContain('set -euo pipefail');
    expect(ovieBuild).toContain(
      '[ "$GITHUB_EVENT_NAME" = push ] || export TURBO_ENGINE_READ_ONLY=1\n'
    );
    expect(ovieBuild).toContain(
      'NEXT_IGNORE_TYPECHECK=1 pnpm --filter @jovie/ovie build'
    );
    expect(ovieBuild.match(/NEXT_IGNORE_TYPECHECK/g)).toHaveLength(1);
    // The build may skip Next's duplicate type pass only because the
    // standalone typecheck runs the full command, fail-closed, in a parallel
    // job with the same trigger and absent-app guards.
    expect(typecheck).toContain('name: Ovie Typecheck (combined)');
    expect(typecheck.slice(0, typecheck.indexOf('    runs-on:'))).toBe(
      build
        .slice(0, build.indexOf('    runs-on:'))
        .replace('ci-build-ovie:', 'ci-typecheck-ovie:')
        .replace('Ovie Build (combined)', 'Ovie Typecheck (combined)')
    );
    expect(
      typecheck.match(/if: hashFiles\('apps\/ovie\/package\.json'\) != ''/g)
    ).toHaveLength(2);
    expect(typecheck).toContain('run: pnpm --filter @jovie/ovie typecheck');
    expect(typecheck).not.toContain('continue-on-error');
    expect(typecheck).not.toContain('NEXT_IGNORE_TYPECHECK');
    expect(typecheck).not.toMatch(/typecheck[^\n]*\|\|/);
    // Every job that consumes the build result must consume the typecheck
    // result too, so skipping Next's type pass never weakens a gate.
    const jobIds = [...CI_WORKFLOW.matchAll(/^  ([a-z0-9-]+):\n/gm)].map(
      match => match[1]
    );
    const consumers = jobIds.filter(jobId => {
      // A lane's fail-fast ejector only posts a failing PR Ready; it gates nothing.
      if (jobId === 'ci-build-ovie' || jobId.endsWith('-fail-fast'))
        return false;
      const job = getJobBlock(CI_WORKFLOW, jobId);
      return job
        .slice(0, job.indexOf('    runs-on:'))
        .includes('ci-build-ovie');
    });
    expect(consumers).toEqual([
      'ci-cross-product-integration',
      'ci-product-lane-receipt',
      'ci-merge-group-ready',
      'main-release-ready',
    ]);
    for (const jobId of consumers) {
      const job = getJobBlock(CI_WORKFLOW, jobId);
      expect(job.slice(0, job.indexOf('    runs-on:')), jobId).toContain(
        'ci-typecheck-ovie'
      );
      expect(job, jobId).toContain('needs.ci-typecheck-ovie.result');
    }
    expect(ovieBuild).toContain('test -f apps/ovie/.next/BUILD_ID');
    expect(ovieBuild).toContain(
      'test -f apps/ovie/.next/standalone/apps/ovie/server.js'
    );
    expect(ovieBuild).not.toContain('continue-on-error');
    expect(ovieBuild).not.toContain('@jovie/web');
    expect(ovieBuild).not.toContain('NEXT_PUBLIC_CLERK_');
    expect(ovieBuild).toContain(
      'test ! -d apps/ovie/.next/standalone/apps/docs/app'
    );
    // Both checks remain inside jobs already required by the merge-group
    // aggregate; neither allocates a heavy source-PR lane.
    for (const job of [units, build, typecheck]) {
      const header = job.slice(0, job.indexOf('    runs-on:'));
      expect(header).toContain(
        "needs.ci-path-changes.outputs.run_web == 'true'"
      );
      expect(header).not.toContain("github.event_name == 'pull_request'");
    }
  });

  it('emits an explicit full_web_units merge suite scope after PR Ready (JOV-10687)', () => {
    const scope = getJobBlock(CI_WORKFLOW, 'ci-merge-suite-scope');
    expect(scope).toContain('name: Merge Suite Scope / full_web_units');
    expect(scope).toContain('ci-merge-group-ready');
    expect(scope).toContain("needs.ci-merge-group-ready.result == 'success'");
    expect(scope).toContain('full_web_units');
    expect(scope).toContain(
      'Cannot claim full_web_units without successful Unit Tests'
    );
    expect(scope).toContain('runs-on: ubuntu-24.04');
    expect(CI_WORKFLOW).toContain('ordinary_admission');
  });

  it('fans real combined-head checks into PR Ready without PR metadata or deploy evidence', () => {
    const aggregate = getJobBlock(CI_WORKFLOW, 'ci-merge-group-ready');
    const sourceAggregate = getJobBlock(CI_WORKFLOW, 'ci-pr-ready');
    const unitTests = getJobBlock(CI_WORKFLOW, 'ci-unit-tests');
    const unitJobHeader = unitTests.slice(0, unitTests.indexOf('    runs-on:'));
    const triggerBlock = CI_WORKFLOW.slice(
      0,
      CI_WORKFLOW.indexOf('\npermissions:')
    );
    expect(aggregate).toContain(
      "github.event_name == 'merge_group' && 'PR Ready'"
    );
    expect(aggregate).toContain(
      "if: ${{ always() && github.event_name == 'merge_group' }}"
    );
    expect(aggregate).not.toContain('!cancelled()');
    expect(aggregate).toContain('ci-fast');
    expect(aggregate).toContain('ci-unit-tests');
    expect(aggregate).toContain('ci-exact-head-coverage');
    expect(aggregate).toContain('ci-build-layout');
    expect(aggregate).toContain('ci-build-ovie');
    expect(aggregate).toContain('ci-typecheck-ovie');
    // Wave 1: Storybook off MG PR Ready fan-in; dashboard Lighthouse is main-only (JOV-17045).
    expect(aggregate).not.toContain('ci-storybook-surfaces');
    expect(aggregate).not.toContain('ci-lighthouse-dashboard-pr');
    expect(aggregate).not.toContain('ci-lighthouse-onboarding-pr');
    expect(aggregate).toContain('ci-ios');
    expect(aggregate).toContain('ci-macos');
    expect(aggregate).toContain('ci-cross-product-integration');
    expect(aggregate).toContain('ci-product-lane-receipt');
    expect(aggregate).toContain('ci-promptfoo-evals');
    expect(aggregate).toContain('ci-golden-eval-set');
    expect(aggregate).toContain('ci-golden-path-lock');
    expect(aggregate).toContain('ci-visual-snapshot-compare');
    expect(aggregate).toContain('drizzle-migration-guard');
    expect(aggregate).toContain('ADMISSION_ADMITTED=');
    expect(aggregate).toContain('ADMISSION_OBSOLETE=');
    expect(aggregate).toContain('ADMISSION_QUEUE_STATE=');
    expect(aggregate).toContain(
      'Obsolete merge-group neutralized before selected product lanes'
    );
    expect(aggregate).toContain(
      '"$ADMISSION_ADMITTED" == "false" && "$ADMISSION_OBSOLETE" == "true"'
    );
    expect(aggregate).toContain(
      'Merge-group admission succeeded without a valid admitted/obsolete disposition'
    );
    expect(aggregate).toContain('BUILD_LAYOUT_RESULT');
    expect(aggregate).toContain(
      'OVIE_BUILD_RESULT="${{ needs.ci-build-ovie.result }}"'
    );
    expect(aggregate).toContain(
      'OVIE_TYPECHECK_RESULT="${{ needs.ci-typecheck-ovie.result }}"'
    );
    expect(aggregate).toContain(
      '"Web Ovie Typecheck:$RUN_WEB:$OVIE_TYPECHECK_RESULT"'
    );
    expect(aggregate).not.toContain(
      'STORYBOOK_SURFACES_RESULT="${{ needs.ci-storybook-surfaces.result }}"'
    );
    expect(aggregate).toContain('RUN_PROMPTFOO');
    expect(aggregate).toContain('RUN_GOLDEN_EVAL');
    expect(aggregate).toContain(
      '$name did not pass for its selected product lane'
    );
    expect(aggregate).not.toContain(
      'RUN_TEST="${{ needs.ci-path-changes.outputs.run_test }}"'
    );
    expect(sourceAggregate).not.toContain(
      'RUN_TEST="${{ needs.ci-path-changes.outputs.run_test }}"'
    );
    expect(sourceAggregate).not.toContain('ci-unit-tests');
    expect(sourceAggregate).toContain(
      'All deterministic source PR checks passed.'
    );
    expect(unitTests).not.toContain(
      "needs.ci-path-changes.outputs.run_test == 'true'"
    );
    expect(unitTests).toContain(
      "needs.ci-path-changes.outputs.run_web == 'true'"
    );
    // JOV-5288 repo lanes skip Jovie app suites in ci-fast; Web unit shards
    // stay on the product-lane `run_web` gate so iOS/Mac-only diffs do not
    // wait on Web units.
    expect(unitTests).not.toContain('run_jovie_product');
    expect(unitTests).toContain('run: echo "run_full_ci=true"');
    expect(unitTests).toContain("github.event_name == 'merge_group'");
    expect(unitTests).toMatch(
      /github\.event_name == 'push' &&\s+github\.ref == 'refs\/heads\/main'/
    );
    expect(unitTests).toContain("github.event_name == 'workflow_dispatch'");
    expect(unitTests).not.toContain("github.event_name == 'pull_request'");
    expect(unitJobHeader).toContain('always() &&\n      !cancelled() &&');
    expect(unitJobHeader).not.toContain('continue-on-error');
    expect(unitTests).toContain(
      "fail-fast: ${{ github.event_name == 'merge_group' }}"
    );
    expect(unitTests).not.toContain('fail-fast: true');
    expect(unitTests).not.toContain('fail-fast: false');
    expect(unitTests).toContain('Preserve completed unit-shard diagnosis');
    expect(unitTests).toContain(
      "if: ${{ always() && !cancelled() && steps.check_changes.outputs.run_full_ci == 'true' && matrix.shard != 'packages/ui' }}"
    );
    expect(unitTests).toContain(
      'VITEST_JUNIT_OUTPUT_FILE: test-report.quarantine.junit.xml'
    );
    expect(unitTests).toContain(
      'unit-test-failure-${{ github.run_id }}-${{ github.run_attempt }}-${{ strategy.job-index }}'
    );
    expect(unitTests).toContain(
      'uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2'
    );
    expect(unitTests).toContain('path: apps/web/test-report.*.junit.xml');
    expect(unitTests).toContain('if-no-files-found: warn');
    expect(unitTests).toContain('retention-days: 14');
    expect(triggerBlock).not.toMatch(
      /^\s+(?:workflow_run|check_run|check_suite):/m
    );
    expect(aggregate).not.toMatch(
      /github\.event\.pull_request|github\.(base_ref|head_ref)/
    );
    expect(aggregate).not.toContain('ci-pr-vercel-preview');
    expect(aggregate).not.toContain('ci-a11y');
    expect(aggregate).toContain('neon-db');
    expect(aggregate).toContain(
      '"$RUN_NEON" == "true" && "$DATABASE_CERTIFICATION_RESULT" != "success"'
    );
    expect(aggregate).not.toContain('deploy-staging');

    const databaseCertification = getJobBlock(CI_WORKFLOW, 'neon-db');
    expect(databaseCertification).toContain(
      "github.event_name == 'workflow_dispatch' || (github.event_name == 'merge_group' && needs.ci-path-changes.outputs.run_neon == 'true')"
    );
    expect(databaseCertification).toMatch(
      /continue-on-error: true[\s\S]*run test:integration[\s\S]*steps\.integration-tests\.outcome[\s\S]*steps\.migration-upgrade\.outcome/
    );
    expect(databaseCertification).toContain("DB_CERTIFICATION: 'true'");
    expect(databaseCertification).toContain(
      'Reject inert database test evidence'
    );

    for (const job of [
      'ci-risk-classifier',
      'drizzle-migration-guard',
      'ci-unit-tests',
      'ci-build-layout',
      'ci-build-ovie',
      'ci-typecheck-ovie',
      'ci-storybook-surfaces',
      'ci-ios',
      'ci-macos',
      'ci-cross-product-integration',
      'ci-promptfoo-evals',
      'ci-golden-eval-set',
    ]) {
      expect(getJobBlock(CI_WORKFLOW, job)).toContain(
        "github.event_name == 'merge_group'"
      );
    }
    const migrationGuard = getJobBlock(CI_WORKFLOW, 'drizzle-migration-guard');
    expect(migrationGuard).toContain('name: Migration Guard');
    expect(migrationGuard).toMatch(
      /- uses: actions\/checkout@[^\n]+\n\s+if: steps\.check_changes\.outputs\.run_full_ci == 'true'\n\s+with:\n\s+ref: [^\n]+\n\s+fetch-depth: 0/
    );
    expect(migrationGuard).toContain('timeout-minutes: 6');
    expect(migrationGuard).toContain(
      "run_full_ci=${{ needs.ci-path-changes.outputs.run_drizzle == 'true' || needs.ci-path-changes.outputs.migration_guard_paths_changed == 'true' }}"
    );
    expect(migrationGuard).toMatch(
      /name: Skip notification\n\s+if: steps\.check_changes\.outputs\.run_full_ci != 'true'/
    );
    expect(migrationGuard).toMatch(
      /name: Run Migration Guard\n\s+if: steps\.check_changes\.outputs\.run_full_ci == 'true'/
    );
    expect(migrationGuard).toContain('./scripts/check-migrations.sh');
    expect(migrationGuard).toContain('./scripts/validate-migrations.sh');
    expect(migrationGuard).toContain(
      'pnpm exec tsx scripts/online-index-migrate.ts --validate-only'
    );
    const buildLayout = getJobBlock(CI_WORKFLOW, 'ci-build-layout');
    expect(buildLayout).toMatch(/runs-on: ubuntu-(?:latest|24\.04)/);
    expect(buildLayout).toContain('Build exact combined head');
    expect(buildLayout).toContain('Run deterministic layout behavior guard');
    expect(buildLayout).not.toContain('actions/upload-artifact');
    expect(buildLayout).not.toContain('actions/download-artifact');
    // Build tail: no discarded turbo cache write; web-free checks run in the
    // parallel Storybook job, which shares this job's gating and aggregates.
    expect(buildLayout).toContain(
      "TURBO_CACHE: ${{ github.event_name == 'merge_group' && 'local:r' || env.TURBO_CACHE }}"
    );
    expect(buildLayout).not.toContain('@jovie/extension');
    const surfaces = getJobBlock(CI_WORKFLOW, 'ci-storybook-surfaces');
    for (const check of [
      '@jovie/extension typecheck',
      '@jovie/extension test',
      '@jovie/extension build',
      '@jovie/observability-ingest typecheck',
      '@jovie/observability-ingest test',
    ]) {
      expect(surfaces).toContain(`pnpm --filter ${check}`);
    }
    expect(unitTests).toContain(
      `shard: [${Array.from({ length: 14 }, (_, i) => `'${i + 1}/14'`).join(', ')}, 'packages/ui']`
    );

    const macosCaller = getJobBlock(CI_WORKFLOW, 'ci-macos');
    const macosRoute = getJobBlock(MACOS_CI_WORKFLOW, 'mac');
    const macos = getJobBlock(MACOS_CI_WORKFLOW, 'build');
    // An idle self-hosted Mac first (mac-lane-route.yml); hosted otherwise.
    expect(macosCaller).toContain('uses: ./.github/workflows/macos-ci.yml');
    expect(macosCaller).toContain('mac-first: true');
    expect(macosRoute).toContain(
      'uses: ./.github/workflows/mac-lane-route.yml'
    );
    expect(macos).toContain(
      `runs-on: \${{ inputs.mac-child && fromJSON('["self-hosted","macOS","ARM64","jovie-mac"]') || (inputs.native && 'macos-15' || 'ubuntu-latest') }}`
    );
    expect(macos).toContain("needs.mac.outputs.run_hosted == 'true'");
    // Node-only web inputs run the Mac lane's node checks on ubuntu; swift
    // and the MenuMonitor artifact stay macOS-only. Queue-proven main recovers
    // native via ci-apple-post-queue when Path Changes was skipped.
    expect(macosCaller).toContain(
      "native: ${{ (needs.ci-apple-post-queue.outputs.run_macos_native || needs.ci-path-changes.outputs.run_macos_native) != 'false' }}"
    );
    expect(CI_WORKFLOW).toContain(
      "run_macos_native: ${{ steps.detect.outputs.run_macos_native || 'true' }}"
    );
    expect(macosRoute).toContain('inputs.native');
    for (const step of [
      'Swift test and build (macOS only)',
      'Verify exact Mac artifact set',
    ]) {
      const at = MACOS_CI_WORKFLOW.indexOf(`name: ${step}`);
      expect(at, step).toBeGreaterThan(-1);
      expect(MACOS_CI_WORKFLOW.slice(at, at + 160), step).toContain(
        'inputs.native'
      );
    }
    expect(macos).toContain('pnpm --filter @jovie/desktop run typecheck');
    expect(macos).toContain('pnpm --filter @jovie/desktop run test');
    expect(macos).not.toContain('runs-on: macos-26');
    expect(CI_WORKFLOW).not.toContain('mac_runner_class');
    expect(CI_WORKFLOW).not.toContain('mac-runner-heartbeat.yml');
    expect(macosCaller).toContain(
      "format('ci-macos-pr-{0}', needs.ci-merge-group-admission.outputs.pr_number)"
    );
    expect(macosCaller).toContain(
      "format('ci-macos-{0}-{1}', github.run_id, github.run_attempt)"
    );
    expect(macosCaller).toContain(
      "cancel-in-progress: ${{ github.event_name == 'merge_group' && needs.ci-merge-group-admission.outputs.pr_number != '' }}"
    );
    expect(PATH_CHANGES_SCRIPT).toContain(
      'node "$TRUSTED_PRODUCT_LANE_CLASSIFIER"'
    );
    expect(macosCaller).toContain("github.event_name == 'merge_group'");
    expect(macosCaller).not.toContain("github.event_name == 'pull_request'");
    expect(macos).toContain(
      'swift test --package-path apps/macos/MenuMonitor --enable-code-coverage'
    );
    expect(macos).toContain(
      'swift build --package-path apps/macos/MenuMonitor -c release'
    );
    expect(macos).toContain(
      'SOURCE_SHA: ${{ inputs.checkout-ref || github.sha }}'
    );
    expect(macos).not.toContain('desktop-staging');
    expect(macos).not.toContain('package:staging');
    expect(macos).not.toContain(
      'echo "DESKTOP_VERSION=$version" >> "$GITHUB_ENV"'
    );
    expect(unitTests).toContain(
      "run_full_ci == 'true' && matrix.shard == 'packages/ui'\n        run: pnpm turbo test --filter=@jovie/ui"
    );
    expect(
      unitTests.match(/pnpm turbo test --filter=@jovie\/ui/g)
    ).toHaveLength(1);
    expect(unitTests).not.toContain("matrix.shard == '1/5'");
    expect(unitTests).toContain(
      'needs.ci-unit-runner-route.outputs.unit_max_parallel'
    );
    expect(getJobBlock(CI_WORKFLOW, 'ci-a11y')).not.toContain(
      "github.event_name == 'merge_group'"
    );
    expect(aggregate).toContain(
      'Only risk-selected database changes provision expiring Neon; preview/A11y evidence remains explicit opt-in or post-merge.'
    );

    for (const jobId of ['ci-promptfoo-evals', 'ci-golden-eval-set']) {
      const job = getJobBlock(CI_WORKFLOW, jobId);
      expect(job).toContain("github.event_name == 'merge_group'");
      expect(job).toContain(
        "github.event_name == 'push' && github.ref == 'refs/heads/main'"
      );
      expect(job).toContain("github.event_name == 'workflow_dispatch'");
      expect(job).not.toContain("github.event_name == 'pull_request'");
      expect(job).toMatch(/runs-on: ubuntu-(?:latest|24\.04)/);
    }
  });

  it('uses the trusted-base blog profile inside stable PR Ready aggregates', () => {
    const paths = getJobBlock(CI_WORKFLOW, 'ci-path-changes');
    const blog = getJobBlock(CI_WORKFLOW, 'ci-blog-content');
    const mergeReady = getJobBlock(CI_WORKFLOW, 'ci-merge-group-ready');
    const sourceReady = getJobBlock(CI_WORKFLOW, 'ci-pr-ready');
    const receipt = getJobBlock(CI_WORKFLOW, 'ci-product-lane-receipt');

    expect(paths).toContain(
      'git show "${BASE_SHA}:scripts/lib/blog-content-ci.mjs"'
    );
    expect(paths).toContain('--policy-ref "$BASE_SHA"');
    expect(paths).toContain('reason:"trusted-classifier-unavailable"');
    expect(paths).toContain('--qualification-profile "$profile"');
    expect(blog).toContain('name: Blog Content Qualification');
    expect(blog).toContain(
      "needs.ci-path-changes.outputs.blog_content_only == 'true'"
    );
    expect(blog).toContain('tests/unit/lib/blog/publication.test.ts');
    expect(blog).toContain('scripts/marketing-factory/blog-adapter.test.ts');
    expect(blog).toContain('pnpm turbo build --filter=@jovie/web');
    expect(blog).toContain('qualificationStartedAt');
    expect(blog).toContain('confirmedLiveAt:null');
    expect(mergeReady).toContain('ci-blog-content');
    expect(sourceReady).toContain('ci-blog-content');
    expect(receipt).toContain('ci-blog-content');
    expect(receipt).toContain('web_results="[\\"$BLOG\\",\\"$FAST\\"]"');

    for (const jobId of [
      'ci-unit-tests',
      'ci-build-layout',
      'ci-build-ovie',
      'ci-typecheck-ovie',
      'ci-storybook-surfaces',
    ]) {
      expect(getJobBlock(CI_WORKFLOW, jobId)).toContain(
        "needs.ci-path-changes.outputs.blog_content_only != 'true'"
      );
    }
  });

  it('finishes exact-head coverage inside the native merge-queue check budget', () => {
    // V8 runs in the ci-exact-head-coverage-shard matrix; the gate job
    // merges the shard reports and runs the changed-line ratchet.
    const shard = getJobBlock(CI_WORKFLOW, 'ci-exact-head-coverage-shard');
    const coverage = getJobBlock(CI_WORKFLOW, 'ci-exact-head-coverage');
    expect(NATIVE_QUEUE_POLICY.check_response_timeout_minutes).toBe(30);
    for (const job of [shard, coverage]) {
      const timeout = Number(job.match(/timeout-minutes:\s*(\d+)/)?.[1]);
      expect(timeout).toBe(EXACT_HEAD_COVERAGE_JOB_TIMEOUT_MINUTES);
      expect(timeout).toBeLessThan(
        NATIVE_QUEUE_POLICY.check_response_timeout_minutes
      );
      expect(job).toContain("github.event_name == 'merge_group'");
      expect(job).toContain('github.event.merge_group.head_sha');
      // The event PR base SHA goes stale on synchronize; the PR diff base is
      // the merge base with the fetched base tip, the queue keeps its base.
      expect(job).not.toContain('github.event.pull_request.base.sha');
      expect(job).toContain(
        'MERGE_GROUP_BASE: ${{ github.event.merge_group.base_sha }}'
      );
      expect(job).toContain(
        'COVERAGE_BASE: ${{ steps.coverage-base.outputs.sha }}'
      );
      expect(job).toContain('.applicable');
      expect(job).not.toContain(
        'pnpm --filter @jovie/web test:coverage -- --changed'
      );
      expect(job).toContain('scripts/check-changed-test-coverage.mjs');
      expect(job).not.toContain('timeout-minutes: 60');
    }
    expect(shard).toContain('pnpm --filter @jovie/web test:coverage --changed');
    expect(shard).toContain(String.raw`--changed \"\$COVERAGE_BASE\"`);
    expect(shard).not.toContain(
      String.raw`test:coverage -- --changed \"\$COVERAGE_BASE\"`
    );
    expect(shard).toContain(
      String.raw`test:coverage --changed \"\$COVERAGE_BASE\" --bail 1 --shard \"\$COVERAGE_SHARD\"`
    );
    expect(shard).toContain('--bail 1');
    expect(EXACT_HEAD_COVERAGE_STEP_TIMEOUT).toBe('17m');
    expect(shard).toContain(
      `timeout --kill-after=20s ${EXACT_HEAD_COVERAGE_STEP_TIMEOUT}`
    );
    expect(coverage).toContain(
      'needs: [ci-path-changes, ci-exact-head-coverage-shard]'
    );
  });

  it('fetches only HEAD ancestry and the base branch for diff-base jobs', () => {
    for (const jobId of [
      'ci-fast-remaining-shards',
      'ci-profile-admission-browser',
      'ci-profile-viewport-sweep',
      'ci-exact-head-coverage-shard',
      'ci-exact-head-coverage',
    ]) {
      const job = getJobBlock(CI_WORKFLOW, jobId);
      // fetch-depth: 0 fetches every branch and tag; diff bases only need
      // HEAD's full ancestry plus origin/<base>.
      expect(job, jobId).not.toContain('fetch-depth: 0');
      expect(job, jobId).toContain('fetch-depth: 1');
      expect(job, jobId).toContain('persist-credentials: false');
      expect(job, jobId).not.toContain('filter: blob:none');
      const fetchScript = getStepRunScript(
        job,
        BACKGROUND_BASE_FETCH_JOBS.has(jobId)
          ? 'Start base-branch history fetch'
          : 'Fetch base-branch history'
      );
      // These jobs read history only through a tree diff (the profile-browser
      // selector's --name-only --no-renames diff, and Exact-head Coverage's
      // ratchet diff), so they skip historical blobs (each pinned separately
      // below). Jobs whose guards read historical blobs keep the full unshallow.
      const expectedFetch = BLOBLESS_BASE_FETCH_JOBS.has(jobId)
        ? 'fetch --no-tags --unshallow --filter=blob:none origin "+refs/heads/${BASE_BRANCH}:refs/remotes/origin/${BASE_BRANCH}"'
        : 'fetch --no-tags --unshallow origin "+refs/heads/${BASE_BRANCH}:refs/remotes/origin/${BASE_BRANCH}"';
      expect(fetchScript, jobId).toContain(expectedFetch);
      expect(job, jobId).toContain(
        "BASE_BRANCH: ${{ github.base_ref || 'main' }}"
      );
      expect(
        job.indexOf('name: Fetch base-branch history'),
        jobId
      ).toBeLessThan(
        job.search(
          /git diff|ci-fast-lanes\.mjs|check-changed-test-coverage|viewport-sweep-admission\.sh/
        )
      );
    }
  });

  it('overlaps the full ci-fast (remaining) base fetch with dependency install and fails closed', () => {
    const job = getJobBlock(CI_WORKFLOW, 'ci-fast-remaining-shards');
    const start = getStepRunScript(job, 'Start base-branch history fetch');
    const wait = getStepRunScript(job, 'Fetch base-branch history');
    const startAt = job.indexOf('- name: Start base-branch history fetch');
    const setupAt = job.indexOf('- uses: ./.github/actions/setup-node-pnpm');
    const waitAt = job.indexOf('- name: Fetch base-branch history');
    const firstConsumer = job.search(
      /pnpm ci:incident-contract:validate|git diff|ci-fast-lanes\.mjs/
    );
    // start -> dependency install -> await -> every history consumer.
    expect(startAt).toBeGreaterThan(-1);
    expect(setupAt).toBeGreaterThan(startAt);
    expect(waitAt).toBeGreaterThan(setupAt);
    expect(firstConsumer).toBeGreaterThan(waitAt);
    // Blobless (186 MB / 11 s versus 2 GB / 259 s full, which stalled past
    // the 540 s await deadline and ejected PRs from the merge queue). Guards
    // that read historical blobs lazily fetch them with the job token
    // exported via GIT_CONFIG_* (not persisted), and a stalled attempt is
    // bounded and retried.
    expect(start).toContain('--unshallow --filter=blob:none');
    expect(start).toContain('timeout 150 git');
    expect(start).toContain('for attempt in 1 2 3; do');
    expect(start).toContain(
      'GIT_CONFIG_KEY_0=http.https://github.com/.extraheader'
    );
    expect(start).toContain('>> "$GITHUB_ENV"');
    expect(start).toContain('set -euo pipefail');
    // The exit status is published atomically only after git fetch returns.
    expect(start).toMatch(
      /echo "\$fetch_rc" > "\$BASE_FETCH_DIR\/status\.tmp"\n\s*mv "\$BASE_FETCH_DIR\/status\.tmp" "\$BASE_FETCH_DIR\/status"/
    );
    expect(start).toContain('< /dev/null > "$BASE_FETCH_DIR/fetch.log" 2>&1 &');
    // The awaiting step holds no token and fails closed on every failure mode.
    const waitStep = job.slice(waitAt, firstConsumer);
    expect(waitStep).not.toContain('GH_TOKEN');
    expect(waitStep).toContain('timeout-minutes: 10');
    expect(wait).toContain('set -euo pipefail');
    expect(wait).toContain('did not finish within 540s');
    expect(wait).toMatch(
      /if \[\[ "\$fetch_status" != '0' \]\]; then[^]*?exit 1/
    );
    expect(wait).toMatch(
      /git rev-parse --is-shallow-repository\)" != 'false' \]\]; then[^]*?exit 1/
    );
    expect(wait).toMatch(
      /git rev-parse --verify --quiet "refs\/remotes\/origin\/\$\{BASE_BRANCH\}\^\{commit\}"[^]*?exit 1/
    );
  });

  it('keeps the blobless profile-browser selector a blob-free tree diff', () => {
    const job = getJobBlock(CI_WORKFLOW, 'ci-profile-admission-browser');
    const selectStep = job.slice(
      job.indexOf('      - name: Select public-profile browser admission'),
      job.indexOf('      - uses: ./.github/actions/setup-node-pnpm')
    );
    expect(selectStep).toContain('id: profile-browser');
    // Lazy promisor fetches are disabled, so a blob read would fail closed
    // instead of silently downloading history.
    expect(selectStep).toContain("GIT_NO_LAZY_FETCH: '1'");
    const diffs = selectStep.match(/git diff [^\n]*/g) ?? [];
    expect(diffs).toHaveLength(1);
    // Rename detection is the only blob reader for --name-only; --no-renames
    // keeps the diff to commits and trees the blobless fetch provides.
    expect(diffs[0]).toContain(
      'git diff --diff-filter=ACDMRT --name-only --no-renames "$BASE" HEAD --'
    );
    expect(selectStep).not.toMatch(/git (?:blame|show|log -p|cat-file -p)/);
    expect(selectStep).not.toMatch(/git diff [^\n]*(?:--stat|-p\b|--patch)/);
    // Credentials stay step-scoped: no checkout-level blob filter or
    // persisted token that later test code could reuse.
    expect(job).not.toContain('filter: blob:none');
    expect(job).toContain('persist-credentials: false');
  });

  it.each(['ci-exact-head-coverage-shard', 'ci-exact-head-coverage'])(
    'prefetches exactly the ratchet diff blobs for blobless %s',
    jobId => {
      const job = getJobBlock(CI_WORKFLOW, jobId);
      const fetchScript = getStepRunScript(job, 'Fetch base-branch history');
      const ratchetSource = readFileSync(
        join(REPO_ROOT, 'scripts/lib/changed-test-coverage.mjs'),
        'utf8'
      );
      // The ratchet's diff arguments; the prefetch must replay the same diff so
      // every blob it reads is local before persist-credentials: false steps.
      for (const arg of [
        "'diff'",
        "'--unified=0'",
        "'--diff-filter=ACMR'",
        "'--no-renames'",
        '`${base}...${head}`',
        "'apps/web'",
      ]) {
        expect(ratchetSource).toContain(arg);
      }
      const ratchetDiff =
        'diff --unified=0 --diff-filter=ACMR --no-renames "${COVERAGE_BASE}...${EXPECTED_HEAD}" -- apps/web > /dev/null';
      const lines = fetchScript.split('\n');
      const fetchLine = lines.findIndex(line =>
        line.includes('fetch --no-tags --unshallow --filter=blob:none')
      );
      const baseLine = lines.findIndex(
        line =>
          line ===
          'GIT_NO_LAZY_FETCH=1 git cat-file -e "${COVERAGE_BASE}^{commit}"'
      );
      const prefetchLine = lines.findIndex(
        line =>
          line.startsWith(
            'git -c "http.https://github.com/.extraheader=$AUTH_HEADER" '
          ) && line.endsWith(ratchetDiff)
      );
      const offlineLine = lines.findIndex(
        line => line === `GIT_NO_LAZY_FETCH=1 git ${ratchetDiff}`
      );
      expect(fetchLine).toBeGreaterThanOrEqual(0);
      expect(baseLine).toBeGreaterThan(fetchLine);
      expect(prefetchLine).toBeGreaterThan(baseLine);
      expect(offlineLine).toBeGreaterThan(prefetchLine);
      expect(fetchScript).toContain('set -euo pipefail');
      const fetchStep = job.slice(
        job.indexOf('      - name: Fetch base-branch history'),
        job.indexOf('      - name: Verify exact coverage head and diff base')
      );
      expect(fetchStep).toContain(
        "EXPECTED_HEAD: ${{ github.event_name == 'pull_request' && github.event.pull_request.head.sha || github.event.merge_group.head_sha }}"
      );
      // The prefetch diffs from the resolved base (PR merge base with the base
      // tip, or the exact merge-group base), which later steps then consume.
      expect(fetchStep).toContain('id: coverage-base');
      expect(fetchStep).toContain(
        'MERGE_GROUP_BASE: ${{ github.event.merge_group.base_sha }}'
      );
      expect(fetchStep).not.toContain('github.event.pull_request.base.sha');
      expect(fetchScript).toContain(
        'echo "sha=$COVERAGE_BASE" >> "$GITHUB_OUTPUT"'
      );
      // The base-commit check must not be satisfiable by a promisor fetch.
      const verifyStart = job.indexOf(
        '      - name: Verify exact coverage head and diff base'
      );
      expect(verifyStart).toBeGreaterThanOrEqual(0);
      const verifyEnd = job.indexOf('\n      - ', verifyStart + 1);
      expect(verifyEnd).toBeGreaterThan(verifyStart);
      const verifyStep = job.slice(verifyStart, verifyEnd);
      expect(verifyStep).toContain("GIT_NO_LAZY_FETCH: '1'");
      expect(verifyStep).toContain(
        'git cat-file -e "${COVERAGE_BASE}^{commit}"'
      );
      // Credentials stay step-scoped: no checkout-level blob filter or persisted
      // token that later test code could reuse.
      expect(job).not.toContain('filter: blob:none');
      expect(job).toContain('persist-credentials: false');
    }
  );

  it('requires one diff-scoped secret scan on source and combined heads', () => {
    const secret = getJobBlock(CI_WORKFLOW, 'ci-secret-scan');
    const mergeReady = getJobBlock(CI_WORKFLOW, 'ci-merge-group-ready');
    const sourceReady = getJobBlock(CI_WORKFLOW, 'ci-pr-ready');
    expect(secret).toContain('needs: [main-queue-provenance]');
    expect(secret).toMatch(
      /github\.event_name == 'pull_request'\s*\|\|\s*github\.event_name == 'merge_group'\s*\|\|\s*\(\s*github\.event_name == 'push'/
    );
    expect(secret).toContain('github.event.merge_group.base_sha');
    expect(secret).toContain('github.event.before');
    for (const aggregate of [mergeReady, sourceReady]) {
      expect(aggregate).toContain('ci-secret-scan');
      expect(aggregate).toContain('Secret Scan');
    }
    expect(sourceReady).toContain(
      "if: ${{ always() && github.event_name == 'pull_request'"
    );
    expect(sourceReady).not.toContain('Graphite');
    expect(SECURITY_WORKFLOW).not.toMatch(/^\s*pull_request:/m);
  });

  // JOV-4446: systemic merge_group failures from push/PR-only event fields.
  it('resolves path changes and risk classification from merge_group SHAs only (JOV-4446)', () => {
    const pathChanges = getJobBlock(CI_WORKFLOW, 'ci-path-changes');
    const risk = getJobBlock(CI_WORKFLOW, 'ci-risk-classifier');

    // Path Changes: explicit merge_group branch with exact base/head SHAs.
    expect(PATH_CHANGES_SCRIPT).toContain(
      'MERGE_GROUP_BASE_SHA="${EVENT_MERGE_GROUP_BASE_SHA}"'
    );
    expect(PATH_CHANGES_SCRIPT).toContain(
      'MERGE_GROUP_HEAD_SHA="${EVENT_MERGE_GROUP_HEAD_SHA}"'
    );
    expect(PATH_CHANGES_SCRIPT).toContain('node "$TRUSTED_PATH_DIFF_RESOLVER"');
    expect(PATH_CHANGES_SCRIPT).toContain('--base "$MERGE_GROUP_BASE_SHA"');
    expect(PATH_CHANGES_SCRIPT).toContain('--head "$MERGE_GROUP_HEAD_SHA"');
    expect(PATH_DIFF_HELPER).toContain(
      "['diff', '--no-renames', '--name-only', `${baseSha}...${headSha}`]"
    );
    expect(PATH_DIFF_HELPER).toContain(LIVE_MAIN_FETCH_REF);
    expect(PATH_DIFF_HELPER).not.toContain('github.event.before');
    expect(PATH_DIFF_HELPER).not.toContain('github.base_ref');
    expect(PATH_CHANGES_SCRIPT).toContain('IS_NOOP');
    expect(pathChanges).toContain(
      "is_noop_merge_group: ${{ steps.detect.outputs.is_noop_merge_group || 'false' }}"
    );
    expect(pathChanges).toContain(
      "run_jovie_product: ${{ steps.detect.outputs.run_jovie_product || 'false' }}"
    );
    expect(pathChanges).toContain(
      "run_jovie_typecheck: ${{ steps.detect.outputs.run_jovie_typecheck || 'true' }}"
    );
    expect(pathChanges).toContain(
      "run_symphony_control: ${{ steps.detect.outputs.run_symphony_control || 'false' }}"
    );
    expect(pathChanges).toContain(
      "run_summer_ops: ${{ steps.detect.outputs.run_summer_ops || 'false' }}"
    );
    expect(PATH_CHANGES_SCRIPT).toContain(
      'node "$TRUSTED_CI_REPO_LANES" --emit-github-output'
    );
    expect(PATH_CHANGES_SCRIPT).toContain(
      'elif [[ "${EVENT_NAME}" == "push" ]]; then'
    );
    expect(PATH_CHANGES_SCRIPT).toContain(
      'Unsupported event for path change detection'
    );
    // Must not treat merge_group as an implicit push (event.before is empty).
    const detectStep = PATH_CHANGES_SCRIPT;
    // The push branch is gated; merge_group never reads event.before.
    expect(detectStep).toMatch(
      /merge_group[\s\S]*?elif \[\[ "\$\{EVENT_NAME\}" == "push" \]\]/
    );

    // Risk classifier: same SHA-only contract.
    expect(risk).toContain('github.event.merge_group.base_sha');
    expect(risk).toContain('github.event.merge_group.head_sha');
    expect(risk).toContain(
      'merge_group base_sha/head_sha are not usable exact SHAs'
    );
    expect(risk).toContain(
      'Unsupported event for CI risk classification: $EVENT_NAME'
    );
    // merge_group branch must appear before the push/before fallback.
    const riskCollect = risk.slice(risk.indexOf('Collect changed files'));
    const mergeIdx = riskCollect.indexOf('EVENT_NAME" == "merge_group"');
    const pushIdx = riskCollect.indexOf('EVENT_NAME" == "push"');
    // Only the push branch may bind github.event.before as DIFF_BASE.
    const beforeAssignIdx = riskCollect.indexOf(
      'DIFF_BASE="${{ github.event.before }}"'
    );
    expect(mergeIdx).toBeGreaterThanOrEqual(0);
    expect(pushIdx).toBeGreaterThan(mergeIdx);
    expect(beforeAssignIdx).toBeGreaterThan(pushIdx);
  });

  it('prepares the bounded queue inputs before running the same checks', () => {
    const cases = [
      ['ci', 'ci-path-changes', '0'],
      ['company-guards', 'company-guards', '64'],
      ['pr-size-guard', 'merge-group-workflow-load', undefined],
      ['check-vercel-function-size', 'merge-group-size', '1'],
    ];
    const pins = new Set();
    for (const [workflow, job, depth] of cases) {
      const config =
        /** @type {{ jobs: Record<string, { steps: Array<{ name?: string, uses?: string, 'continue-on-error'?: boolean, with: Record<string, string> }> }> }} */ (
          load(
            readFileSync(
              resolve(REPO_ROOT, `.github/workflows/${workflow}.yml`),
              'utf8'
            )
          )
        );
      const { steps } = config.jobs[job];
      const checkout = steps[0];
      expect(checkout.uses).toMatch(
        /^JovieInc\/ci\/actions\/merge-group-checkout@[a-f0-9]{40}$/
      );
      pins.add(checkout.uses);
      expect(checkout['continue-on-error']).toBeUndefined();
      expect(checkout.with.depth).toBe(depth);
      expect(checkout.with.hydrate.split('\n')).not.toContain('');
      const head = '${{ github.event.merge_group.head_sha }}';
      if (job === 'merge-group-workflow-load') {
        expect(checkout.with).toMatchObject({
          ref: 'main',
          head,
          location: 'temp',
        });
        expect(checkout.with.hydrate.split('\n')).toContain('.gitattributes');
        const guard = steps.findIndex(
          step => step.name === 'Require combined-head workflows to load'
        );
        const swap = steps.findIndex(step =>
          step.name?.startsWith('Switch to the synthetic')
        );
        expect(guard).toBeGreaterThan(0);
        expect(swap).toBeGreaterThan(guard);
      } else {
        expect(checkout.with.ref).toBe(head);
      }
      if (job !== 'company-guards') {
        expect(checkout.with.base).toBe(
          '${{ github.event.merge_group.base_sha }}'
        );
      }
    }
    expect(pins.size).toBe(1);
  });

  it('keeps the path-detect run script free of expressions (JOV-8706)', () => {
    // An interpolated run script is evaluated as one format() expression with
    // a ~21,000-char cap; crossing it fails ci.yml with zero jobs. Event
    // values must enter through env so the script stays a plain string.
    const workflow =
      /** @type {{ jobs: Record<string, { steps: Array<{ id?: string, run: string, env: Record<string, string> }> }> }} */ (
        load(CI_WORKFLOW)
      );
    const detect = workflow.jobs['ci-path-changes'].steps.find(
      step => step.id === 'detect'
    );
    if (!detect) throw new Error('ci-path-changes is missing the detect step');
    expect(detect.run).toBe('bash .github/scripts/detect-ci-path-changes.sh');
    expect(PATH_CHANGES_SCRIPT).not.toContain('${{');
    expect(detect.env).toEqual({
      EVENT_NAME: '${{ github.event_name }}',
      BASE_REF: '${{ github.base_ref }}',
      IS_FORK_PULL_REQUEST:
        "${{ github.event_name == 'pull_request' && github.event.pull_request.head.repo.fork }}",
      EVENT_MERGE_GROUP_BASE_SHA: '${{ github.event.merge_group.base_sha }}',
      EVENT_MERGE_GROUP_HEAD_SHA: '${{ github.event.merge_group.head_sha }}',
      PREPARED_MERGE_GROUP_HEAD: '${{ steps.queue-checkout.outputs.sha }}',
      GIT_NO_LAZY_FETCH:
        "${{ github.event_name == 'merge_group' && '1' || '0' }}",
      EVENT_PULL_REQUEST_HEAD_SHA: '${{ github.event.pull_request.head.sha }}',
      EVENT_PUSH_BEFORE_SHA: '${{ github.event.before }}',
    });
    // Only the push branch may read the push base.
    const pushStart = PATH_CHANGES_SCRIPT.indexOf(
      'elif [[ "${EVENT_NAME}" == "push" ]]; then'
    );
    expect(pushStart).toBeGreaterThan(0);
    expect(
      PATH_CHANGES_SCRIPT.indexOf('EVENT_PUSH_BEFORE_SHA')
    ).toBeGreaterThan(pushStart);
  });

  it('keeps the pull_request empty-diff docs-only hard-fail (JOV-4905)', () => {
    const detectStep = PATH_CHANGES_SCRIPT;
    const pullRequestStart = detectStep.indexOf(
      'elif [[ "${EVENT_NAME}" == "pull_request" ]]; then'
    );
    const mergeGroupStart = detectStep.indexOf(
      'if [[ "${EVENT_NAME}" == "merge_group" ]]; then'
    );
    expect(pullRequestStart).toBeGreaterThan(mergeGroupStart);
    const pullRequestBranch = detectStep.slice(pullRequestStart);
    expect(pullRequestBranch).toContain(
      'Empty changed-file list vs origin/${BASE_REF}; refusing a false docs-only classification.'
    );
    const mergeGroupBranch = detectStep.slice(
      mergeGroupStart,
      pullRequestStart
    );
    expect(mergeGroupBranch).not.toContain('refusing a false docs-only');
    expect(mergeGroupBranch).not.toMatch(
      /(?:DIFF_BASE|CHANGED_FILES)=.*(?:github\.event\.before|EVENT_PUSH_BEFORE_SHA)/
    );
    expect(mergeGroupBranch).not.toMatch(
      /(?:DIFF_BASE|CHANGED_FILES|git fetch).*(?:\${{ github\.base_ref }}|\$\{?BASE_REF\b)/
    );
  });

  it('keeps the production Cross-prove run script free of expressions (JOV-8706)', () => {
    // 19.8k chars of interpolated script sat just under GitHub's ~21,000-char
    // expression cap; a plain script has no cap. Run identity comes from the
    // runner's own GITHUB_RUN_ID / GITHUB_RUN_ATTEMPT.
    const workflow =
      /** @type {{ jobs: Record<string, { steps?: Array<{ name?: string, run?: string }> }> }} */ (
        load(PRODUCTION_CONTROLLER_WORKFLOW)
      );
    const steps = Object.values(workflow.jobs).flatMap(job => job.steps ?? []);
    const crossProve = steps.find(
      step => step.name === 'Cross-prove exact successful push CI'
    );
    if (!crossProve?.run) throw new Error('Cross-prove step is missing');
    expect(crossProve.run).not.toContain('${{');
    expect(crossProve.run).toContain('--actor-run-id "${GITHUB_RUN_ID}"');
    expect(crossProve.run).toContain('--actor-attempt "${GITHUB_RUN_ATTEMPT}"');
  });

  it('classifies the pull_request head diff when the merge result is tree-identical to base (JOV-6820)', () => {
    const detectStep = PATH_CHANGES_SCRIPT;
    const pullRequestBranch = detectStep.slice(
      detectStep.indexOf('elif [[ "${EVENT_NAME}" == "pull_request" ]]; then')
    );
    const emptyCheckIdx = pullRequestBranch.indexOf(
      'if [[ -z "${CHANGED_FILES//[$\'\\t\\r\\n\' ]/}" ]]; then'
    );
    // The fallback diffs merge-base(origin/<base>, PR head)..PR head.
    const headFallbackIdx = pullRequestBranch.indexOf(
      '"origin/${BASE_REF}" "$PULL_REQUEST_HEAD_SHA")'
    );
    expect(pullRequestBranch).toContain(
      'CLASSIFICATION_HEAD_REF="$PULL_REQUEST_HEAD_SHA"'
    );
    const hardFailIdx = pullRequestBranch.indexOf(
      'refusing a false docs-only classification'
    );
    expect(headFallbackIdx).toBeGreaterThan(emptyCheckIdx);
    expect(hardFailIdx).toBeGreaterThan(headFallbackIdx);
    expect(pullRequestBranch).toContain(
      'git fetch --no-tags origin "$PULL_REQUEST_HEAD_SHA"'
    );
  });

  it('keeps every run block under GitHub max expression length', () => {
    // GitHub refuses to load a workflow when a single run: block exceeds 21000
    // chars ("Exceeded max expression length"), which silently drops every
    // pull_request lane for the branch.
    const lines = CI_WORKFLOW.split('\n');
    for (let i = 0; i < lines.length; i += 1) {
      const start = /^(\s*)run: \|/.exec(lines[i]);
      if (!start) continue;
      const indent = start[1].length;
      const block = [];
      let j = i + 1;
      while (
        j < lines.length &&
        (/^\s*$/.test(lines[j]) || /^(\s*)/.exec(lines[j])[1].length > indent)
      ) {
        block.push(lines[j]);
        j += 1;
      }
      const base = Math.min(
        ...block.filter(l => l.trim()).map(l => /^(\s*)/.exec(l)[1].length)
      );
      const length = block.reduce(
        (n, l) => n + Math.max(l.length - base, 0) + 1,
        0
      );
      expect(
        length,
        `run block starting at ci.yml:${i + 1} exceeds GitHub limit`
      ).toBeLessThanOrEqual(21000);
    }
  });

  it('keeps production-controller expression run blocks under 21000 chars', () => {
    // A run block that contains ${{ }} is one expression. Crossing 21000
    // invalidates the whole workflow file (0 jobs, "Exceeded max expression
    // length"), which is how the authorize step died on 2026-10-15 21:53Z.
    const lines = PRODUCTION_CONTROLLER_WORKFLOW.split('\n');
    for (let i = 0; i < lines.length; i += 1) {
      const start = /^(\s*)run: \|/.exec(lines[i]);
      if (!start) continue;
      const indent = start[1].length;
      const block = [];
      let j = i + 1;
      while (
        j < lines.length &&
        (/^\s*$/.test(lines[j]) || /^(\s*)/.exec(lines[j])[1].length > indent)
      ) {
        block.push(lines[j]);
        j += 1;
      }
      const text = block.join('\n');
      if (!text.includes('${{')) continue;
      const base = Math.min(
        ...block.filter(l => l.trim()).map(l => /^(\s*)/.exec(l)[1].length)
      );
      const length = block.reduce(
        (n, l) => n + Math.max(l.length - base, 0) + 1,
        0
      );
      expect(
        length,
        `run block starting at production-controller.yml:${i + 1} exceeds GitHub limit`
      ).toBeLessThanOrEqual(21000);
    }
    const authorize = getJobBlock(
      PRODUCTION_CONTROLLER_WORKFLOW,
      'authorize-production'
    );
    expect(authorize).toContain('.github/scripts/gh-api-hold.sh');
    expect(authorize).toContain('"$shim" >> "$GITHUB_PATH"');
    // The release checkout is not the hold. The shim loads the default-branch
    // copy, which writes zip bytes to a file and unsets GH_FORCE_TTY.
    expect(authorize).toContain('path: .rate-limit-hold');
    expect(authorize).toContain('ref: ${{ github.sha }}');
    expect(authorize).toContain(
      'hold="$GITHUB_WORKSPACE/.rate-limit-hold/.github/scripts/gh-api-hold.sh"'
    );
    expect(authorize).toContain('GH_API_HOLD_BUDGET_SECONDS:-1500');
    expect(authorize).toContain('exec bash "$GH_API_HOLD_SCRIPT"');
    expect(authorize).not.toContain(
      'node "$GITHUB_WORKSPACE/scripts/lib/github-rate-limit.mjs"'
    );
    const proof = authorize.slice(
      authorize.indexOf('Cross-prove exact successful push CI')
    );
    expect(proof).not.toContain('github-rate-limit.mjs');
    expect(proof).not.toContain('REAL_GH');
  });

  it('materializes an empty path artifact for typed no-op merge groups', () => {
    const pathChanges = getJobBlock(CI_WORKFLOW, 'ci-path-changes');
    const detectStep = PATH_CHANGES_SCRIPT;
    const noopStart = detectStep.indexOf(
      'if [[ "${IS_NOOP:-}" == "true" ]]; then'
    );
    const noopEnd = detectStep.indexOf('exit 0', noopStart);
    const noopBranch = detectStep.slice(noopStart, noopEnd);
    expect(noopStart).toBeGreaterThanOrEqual(0);
    expect(noopEnd).toBeGreaterThan(noopStart);
    expect(noopBranch).toContain(
      'PRODUCT_LANE_DIR="$RUNNER_TEMP/product-lane-classification"'
    );
    expect(noopBranch).toContain('mkdir -p "$PRODUCT_LANE_DIR"');
    expect(noopBranch).toContain(': > "$PRODUCT_LANE_DIR/changed-paths.txt"');
    // The classified branch runs the classifier from a physical path and
    // fails closed when it wrote no receipt.
    expect(detectStep).toContain(
      'PRODUCT_LANE_DIR="$(cd "$RUNNER_TEMP" && pwd -P)/product-lane-classification"'
    );
    expect(detectStep).toMatch(
      /--github-output "\$GITHUB_OUTPUT"\n\s*# [^\n]*\n\s*test -s "\$PRODUCT_LANE_DIR\/receipt\.json"/
    );

    const homepageVisualScript = getStepRunScript(
      pathChanges,
      'Select rendered homepage visual gate'
    );
    const testRoot = mkdtempSync(join(tmpdir(), 'noop-path-artifact-'));
    const productLaneDir = join(testRoot, 'product-lane-classification');
    const visualOutput = join(testRoot, 'visual-output');
    mkdirSync(productLaneDir, { recursive: true });
    writeFileSync(join(productLaneDir, 'changed-paths.txt'), '');
    writeFileSync(visualOutput, '');

    const visual = spawnSync('bash', ['-c', homepageVisualScript], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      env: {
        ...process.env,
        GITHUB_OUTPUT: visualOutput,
        RUNNER_TEMP: testRoot,
      },
    });
    expect(visual.status, visual.stderr || visual.stdout).toBe(0);
    expect(readFileSync(visualOutput, 'utf8')).toContain(
      'run_homepage_visual=false'
    );
  });

  it('seals a final release receipt for equal-tree no-op groups', () => {
    // Node resolves module URLs through macOS's /var symlink. Match that
    // canonical path so the copied classifiers recognize their CLI entrypoint.
    const root = realpathSync(
      mkdtempSync(join(tmpdir(), 'noop-intake-receipt-'))
    );
    const laneDir = join(root, 'product-lane-classification');
    mkdirSync(laneDir);
    writeFileSync(join(laneDir, 'changed-paths.txt'), '');
    const sha = spawnSync('git', ['rev-parse', 'HEAD'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
    }).stdout.trim();
    const script = getStepRunScript(
      getJobBlock(CI_WORKFLOW, 'ci-path-changes'),
      'Classify blog qualification and seal intake receipts'
    );
    try {
      const result = spawnSync('bash', ['-c', script], {
        cwd: REPO_ROOT,
        encoding: 'utf8',
        env: {
          ...process.env,
          RUNNER_TEMP: root,
          BASE_SHA: sha,
          HEAD_SHA: sha,
          GITHUB_SHA: sha,
          GITHUB_RUN_ID: '123',
          GITHUB_RUN_ATTEMPT: '1',
          GITHUB_OUTPUT: join(root, 'github-output'),
          GITHUB_STEP_SUMMARY: join(root, 'summary.md'),
        },
      });
      expect(result.status, result.stderr).toBe(0);
      const receipt = JSON.parse(
        readFileSync(join(laneDir, 'receipt.json'), 'utf8')
      );
      expect(receipt.provenance).toEqual({
        sha,
        runId: '123',
        runAttempt: '1',
      });
      expect(receipt.selectedLanes).toEqual([]);
      const workflow =
        /** @type {{ jobs: Record<string, { steps: { name?: string, if?: string }[] }> }} */ (
          load(CI_WORKFLOW)
        );
      const upload = workflow.jobs['ci-path-changes'].steps.find(
        step => step.name === 'Preserve intake product-lane receipt'
      );
      expect(upload.if).not.toContain('is_noop_merge_group');
      const finalJob = getJobBlock(CI_WORKFLOW, 'ci-product-lane-receipt');
      expect(finalJob).not.toContain('is_noop_merge_group');
      expect(finalJob).toContain(
        'name: product-lane-final-${{ github.sha }}-${{ github.run_attempt }}'
      );
      expect(finalJob).toContain(
        'path: ${{ runner.temp }}/product-lane-receipt/final.*'
      );
      assertNoopFinalReceipt(REPO_ROOT, root, receipt, RAW_CI_WORKFLOW);
      const ready = getJobBlock(CI_WORKFLOW, 'ci-pr-ready');
      expect(ready).not.toContain('No-op receipt must skip');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it.each([
    ['equal trees', 0],
    ['different trees', 1],
    ['unreadable trees', 128],
  ])(
    'allows no-op classification only with exact proof: %s',
    (scenario, status) => {
      assertNoopPathOutputs(REPO_ROOT, PATH_CHANGES_SCRIPT, scenario, status);
    }
  );

  it('materializes the path artifact before a manual dispatch exits', () => {
    const pathChanges = getJobBlock(CI_WORKFLOW, 'ci-path-changes');
    const detectScript = PATH_CHANGES_SCRIPT;
    const homepageVisualScript = getStepRunScript(
      pathChanges,
      'Select rendered homepage visual gate'
    );
    const testRoot = mkdtempSync(join(tmpdir(), 'manual-path-artifact-'));
    const detectOutput = join(testRoot, 'detect-output');
    const visualOutput = join(testRoot, 'visual-output');
    const summary = join(testRoot, 'summary.md');
    writeFileSync(detectOutput, '');
    writeFileSync(visualOutput, '');
    writeFileSync(summary, '');

    const baseEnv = {
      ...process.env,
      GITHUB_RUN_ATTEMPT: '1',
      GITHUB_RUN_ID: '123',
      GITHUB_SHA: 'a'.repeat(40),
      GITHUB_STEP_SUMMARY: summary,
      RUNNER_TEMP: testRoot,
    };
    const detect = spawnSync('bash', ['-c', detectScript], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      env: {
        ...baseEnv,
        GITHUB_OUTPUT: detectOutput,
        // Step env as GitHub renders it for workflow_dispatch.
        EVENT_NAME: 'workflow_dispatch',
        BASE_REF: '',
        IS_FORK_PULL_REQUEST: 'false',
        EVENT_MERGE_GROUP_BASE_SHA: '',
        EVENT_MERGE_GROUP_HEAD_SHA: '',
        EVENT_PULL_REQUEST_HEAD_SHA: '',
        EVENT_PUSH_BEFORE_SHA: '',
      },
    });
    expect(detect.status, detect.stderr || detect.stdout).toBe(0);

    const changedPaths = join(
      testRoot,
      'product-lane-classification',
      'changed-paths.txt'
    );
    expect(existsSync(changedPaths)).toBe(true);
    expect(readFileSync(changedPaths, 'utf8')).toContain(
      '.github/workflows/ci.yml'
    );

    const visual = spawnSync('bash', ['-c', homepageVisualScript], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      env: { ...baseEnv, GITHUB_OUTPUT: visualOutput },
    });
    expect(visual.status, visual.stderr || visual.stdout).toBe(0);
    expect(readFileSync(visualOutput, 'utf8')).toContain(
      'run_homepage_visual=true'
    );
  });

  it('selects product lanes independently and fails closed on selected lane results', () => {
    const pathChanges = getJobBlock(CI_WORKFLOW, 'ci-path-changes');
    const units = getJobBlock(CI_WORKFLOW, 'ci-unit-tests');
    const buildLayout = getJobBlock(CI_WORKFLOW, 'ci-build-layout');
    const ios = getJobBlock(CI_WORKFLOW, 'ci-ios');
    const macos = getJobBlock(CI_WORKFLOW, 'ci-macos');
    const crossProduct = getJobBlock(
      CI_WORKFLOW,
      'ci-cross-product-integration'
    );
    const aggregate = getJobBlock(CI_WORKFLOW, 'ci-merge-group-ready');

    expect(pathChanges).toContain(
      "is_noop_merge_group: ${{ steps.detect.outputs.is_noop_merge_group || 'false' }}"
    );
    expect(PATH_CHANGES_SCRIPT).toContain('product-lane-classifier.mjs');
    expect(pathChanges).toContain('persist-credentials: false');
    expect(pathChanges).toContain(
      'git show "${DIFF_BASE}:scripts/brand-scrub.py"'
    );
    expect(pathChanges).toContain('python3 "$TRUSTED_BRAND_SCRUBBER"');
    expect(pathChanges).not.toContain('python3 scripts/brand-scrub.py');
    expect(PATH_CHANGES_SCRIPT).toContain(
      'git show "${CLASSIFICATION_POLICY_REF}:scripts/lib/product-lane-classifier.mjs"'
    );
    expect(PATH_CHANGES_SCRIPT).toContain(
      'node "$TRUSTED_PRODUCT_LANE_CLASSIFIER"'
    );
    expect(PATH_CHANGES_SCRIPT).not.toContain(
      'node scripts/lib/product-lane-classifier.mjs \\'
    );
    expect(PATH_CHANGES_SCRIPT).toContain(
      '--base-ref "$CLASSIFICATION_BASE_REF"'
    );
    expect(PATH_CHANGES_SCRIPT).toContain(
      '--head-ref "$CLASSIFICATION_HEAD_REF"'
    );
    expect(PATH_CHANGES_SCRIPT).toContain(
      'CLASSIFICATION_BASE_REF="$PATH_DIFF_BASE_SHA"'
    );
    expect(PATH_CHANGES_SCRIPT).toContain(
      'CLASSIFICATION_HEAD_REF="$PATH_DIFF_HEAD_SHA"'
    );
    expect(PATH_CHANGES_SCRIPT).toContain(
      'git merge-base --is-ancestor "$PATH_DIFF_BASE_SHA" "$PATH_DIFF_HEAD_SHA"'
    );
    expect(PATH_CHANGES_SCRIPT).toContain(
      'CLASSIFICATION_BASE_REF="origin/${BASE_REF}"'
    );
    expect(PATH_CHANGES_SCRIPT).toContain(
      'CLASSIFICATION_BASE_REF="$PUSH_BASE_SHA"'
    );
    expect(pathChanges).toContain(
      "run_web: ${{ steps.detect.outputs.run_web || 'false' }}"
    );
    expect(pathChanges).toMatch(
      /run_ios: \$\{\{ github\.event_name == 'merge_group' && 'false' \|\| steps\.detect\.outputs\.run_ios \|\| 'false' \}\}[\s\S]*run_macos: \$\{\{ github\.event_name == 'merge_group' && 'false' \|\| steps\.detect\.outputs\.run_macos \|\| 'false' \}\}[\s\S]*Drop hosted macOS lanes from the merge-queue receipt[\s\S]*del\(\.ios, \.mac\)/
    );
    expect(pathChanges).toContain(
      "run_cross_product: ${{ steps.detect.outputs.run_cross_product || 'false' }}"
    );
    expect(units).toContain("outputs.run_web == 'true'");
    expect(buildLayout).toContain("outputs.run_web == 'true'");
    expect(ios).toContain("outputs.run_ios == 'true'");
    expect(ios).toContain('ci-apple-post-queue');
    expect(ios).toContain(
      "needs.ci-apple-post-queue.outputs.run_ios == 'true'"
    );
    expect(macos).toContain("outputs.run_macos == 'true'");
    expect(macos).toContain('ci-apple-post-queue');
    expect(macos).toContain(
      "needs.ci-apple-post-queue.outputs.run_macos == 'true'"
    );
    expect(crossProduct).toContain("outputs.run_cross_product == 'true'");
    expect(
      getStepRunScript(crossProduct, 'Run model-free shared contracts')
        .trim()
        .split('\n')
    ).toContain('pnpm --filter @jovie/release-channel-contracts test');
    expect(getJobBlock(CI_WORKFLOW, 'ci-fast-remaining-shards')).toContain(
      'CI_PRODUCT_LANES: ${{ needs.ci-path-changes.outputs.selected_lanes }}'
    );
    expect(aggregate).toContain(
      'NOOP_GROUP="${{ needs.ci-path-changes.outputs.is_noop_merge_group }}"'
    );
    expect(aggregate).toContain('SELECTED_LANES=');
    expect(aggregate).toContain('Shared-contract impact');
    expect(aggregate).toContain(
      'Cross-Product Integration:$RUN_CROSS_PRODUCT:$CROSS_PRODUCT_RESULT'
    );

    for (const jobId of [
      'ci-merge-group-admission',
      'ci-risk-classifier',
      'ci-fast',
      'ci-secret-scan',
      'ci-golden-path-lock',
      'ci-visual-snapshot-compare',
      'drizzle-migration-guard',
    ]) {
      expect(getJobBlock(CI_WORKFLOW, jobId), jobId).not.toContain(
        "needs.ci-path-changes.outputs.run_web == 'true'"
      );
    }

    const loopStart = aggregate.indexOf(
      '          for selected_gate in \\\n            "Web Unit Tests:'
    );
    const loopEnd = aggregate.indexOf('          done', loopStart);
    expect(loopStart).toBeGreaterThanOrEqual(0);
    expect(loopEnd).toBeGreaterThan(loopStart);
    const selectedGateScript = aggregate
      .slice(loopStart, loopEnd + '          done'.length)
      .replace(/^ {10}/gm, '');

    // Wave 1: Storybook is off MG PR Ready selected-gate fail-close; keep
    // unused STORYBOOK_SURFACES_RESULT env only so older case rows stay
    // parseable without changing column order.
    const cases = `unselected Web accepts skipped jobs|false|skipped|skipped|false|skipped|0|skipped|skipped|skipped
unselected Web rejects unit execution|false|success|skipped|false|skipped|1|skipped|skipped|skipped
unselected Web rejects build execution|false|skipped|success|false|skipped|1|skipped|skipped|skipped
unselected Web ignores Storybook execution|false|skipped|skipped|false|skipped|0|skipped|success|skipped
healthy Web passes with iOS skipped|true|success|success|false|skipped|0|success|success|success
selected Web rejects skipped jobs|true|skipped|skipped|false|skipped|1|skipped|skipped|skipped
selected Web rejects failed unit shard|true|failure|success|false|skipped|1|success|success|success
selected Web rejects cancelled unit siblings|true|cancelled|success|false|skipped|1|success|success|success
selected Web rejects failed Ovie build|true|success|success|false|skipped|1|failure|success|success
selected Web ignores skipped Storybook matrix|true|success|success|false|skipped|0|success|skipped|success
unselected Web rejects Ovie typecheck execution|false|skipped|skipped|false|skipped|1|skipped|skipped|success
selected Web rejects failed Ovie typecheck|true|success|success|false|skipped|1|success|success|failure
deliberate-red iOS fails with Web skipped|false|skipped|skipped|true|failure|1|skipped|skipped|skipped`;
    for (const testCase of cases.split('\n')) {
      const [
        name,
        web,
        unit,
        build,
        runIos,
        iosResult,
        status,
        ovie,
        story,
        ovieTypecheck,
      ] = testCase.split('|');
      const result = spawnSync(
        'bash',
        [
          '-euo',
          'pipefail',
          '-c',
          `RUN_WEB="$1"
UNIT_RESULT="$2"
BUILD_LAYOUT_RESULT="$3"
RUN_IOS="$4"
IOS_RESULT="$5"
OVIE_BUILD_RESULT="$6"
STORYBOOK_SURFACES_RESULT="$7"
OVIE_TYPECHECK_RESULT="$8"
RUN_MACOS=false
MACOS_RESULT=skipped
RUN_CROSS_PRODUCT=false
CROSS_PRODUCT_RESULT=skipped
${selectedGateScript}`,
          'product-lane-gate',
          web,
          unit,
          build,
          runIos,
          iosResult,
          ovie,
          story,
          ovieTypecheck,
        ],
        { encoding: 'utf8' }
      );
      expect(
        result.status,
        `${name}\nstdout: ${result.stdout}\nstderr: ${result.stderr}`
      ).toBe(Number(status));
    }
  });

  it('skips the product-lane receipt when merge-group admission is not admitted', () => {
    const receipt = getJobBlock(CI_WORKFLOW, 'ci-product-lane-receipt');
    expect(receipt).toContain('ci-merge-group-admission');
    expect(receipt).toContain('always()');
    expect(receipt).toContain(
      "github.event_name != 'merge_group' || needs.ci-merge-group-admission.outputs.admitted == 'true'"
    );
    expect(receipt).toContain(
      "github.event_name == 'merge_group' || (github.event_name == 'push' && github.ref == 'refs/heads/main')"
    );
  });

  it.each([
    [
      'admitted queue',
      'merge_group',
      'refs/heads/main',
      'success',
      'false',
      'success',
      'true',
      true,
    ],
    [
      'denied queue',
      'merge_group',
      'refs/heads/main',
      'success',
      'false',
      'success',
      'false',
      false,
    ],
    [
      'failed admission',
      'merge_group',
      'refs/heads/main',
      'success',
      'false',
      'failure',
      'true',
      false,
    ],
    [
      'skipped admission',
      'merge_group',
      'refs/heads/main',
      'success',
      'false',
      'skipped',
      '',
      false,
    ],
    [
      'main fallback',
      'push',
      'refs/heads/main',
      'success',
      'false',
      'skipped',
      '',
      true,
    ],
    [
      'queue-proven main',
      'push',
      'refs/heads/main',
      'skipped',
      '',
      'skipped',
      '',
      false,
    ],
    [
      'failed path intake',
      'push',
      'refs/heads/main',
      'failure',
      'false',
      'skipped',
      '',
      false,
    ],
    [
      'no-op queue',
      'merge_group',
      'refs/heads/main',
      'success',
      'true',
      'success',
      'true',
      true,
    ],
    [
      'feature push',
      'push',
      'refs/heads/feature',
      'success',
      'false',
      'skipped',
      '',
      false,
    ],
    [
      'manual dispatch',
      'workflow_dispatch',
      'refs/heads/main',
      'success',
      'false',
      'skipped',
      '',
      false,
    ],
    [
      'source PR',
      'pull_request',
      'refs/pull/1/merge',
      'success',
      'false',
      'skipped',
      '',
      false,
    ],
  ])(
    'selects the required product-lane receipt for %s',
    (_name, event, ref, paths, noop, admission, admitted, expected) => {
      const workflow = /** @type {{ jobs: Record<string, { if: string }> }} */ (
        load(CI_WORKFLOW)
      );
      // This predicate uses only boolean operators and string equality, whose
      // semantics match Actions here. Bracket notation preserves hyphenated IDs.
      const predicate = workflow.jobs['ci-product-lane-receipt'].if.replace(
        /needs\.([a-z0-9-]+)/g,
        'needs["$1"]'
      );
      const selected = runInNewContext(
        predicate,
        {
          always: () => true,
          github: { event_name: event, ref },
          needs: {
            'ci-path-changes': {
              result: paths,
              outputs: { is_noop_merge_group: noop },
            },
            'ci-merge-group-admission': {
              result: admission,
              outputs: { admitted },
            },
          },
        },
        { timeout: 1000 }
      );
      expect(selected).toBe(expected);
    }
  );

  it('builds the exact product-lane receipt with a valid immutable run URL', () => {
    const receipt = getJobBlock(CI_WORKFLOW, 'ci-product-lane-receipt');
    expect(receipt).toContain(
      '--arg run "$GITHUB_SERVER_URL/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID"'
    );
    const queryLine = receipt
      .split('\n')
      .find(line => line.includes("'{lanes:"));
    expect(queryLine).toBeDefined();
    const query = queryLine.trim().replace(/^'/, '').replace(/' \\$/, '');
    const runUrl = 'https://github.com/JovieInc/Jovie/actions/runs/33198607319';
    const result = spawnSync(
      'jq',
      [
        '-n',
        '--argjson',
        'ios',
        '["skipped","skipped"]',
        '--argjson',
        'mac',
        '["skipped","skipped"]',
        '--argjson',
        'web',
        '["success","success","success"]',
        '--argjson',
        'operations',
        '["skipped"]',
        '--argjson',
        'cross',
        '["skipped"]',
        '--arg',
        'receipt',
        'product-lane-final-exact-head-1',
        '--arg',
        'run',
        runUrl,
        '--arg',
        'risk_level',
        'medium',
        '--arg',
        'rules',
        'api-write',
        '--argjson',
        'requires_smoke',
        'true',
        '--argjson',
        'requires_preview',
        'false',
        '--argjson',
        'blocks_unattended',
        'false',
        query,
      ],
      {
        encoding: 'utf8',
        env: {
          ...process.env,
          GITHUB_SHA: 'a'.repeat(40),
          GITHUB_RUN_ID: '7',
          GITHUB_RUN_ATTEMPT: '1',
        },
      }
    );
    expect(
      result.status,
      `stdout: ${result.stdout}\nstderr: ${result.stderr}`
    ).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      receiptArtifact: 'product-lane-final-exact-head-1',
      run: runUrl,
      lanes: {
        web: ['success', 'success', 'success'],
      },
      riskReceipt: { risk_level: 'medium', requires_smoke: true },
    });
  });

  it('starts Build+Layout combined-head server with pinned loopback HOSTNAME (JOV-4446)', () => {
    const buildLayout = getJobBlock(CI_WORKFLOW, 'ci-build-layout');
    expect(buildLayout).toContain("github.event_name == 'merge_group'");
    expect(buildLayout).toContain('Build exact combined head');
    expect(buildLayout).toContain('Verify combined build output');
    expect(buildLayout).toContain(
      'apps/web/.next/standalone/apps/web/server.js'
    );
    expect(buildLayout).toContain('export HOSTNAME=localhost');
    expect(buildLayout).toContain(
      'PORT=3230 node .next/standalone/apps/web/server.js'
    );
    expect(buildLayout).toContain('Combined-head standalone server died');
    expect(buildLayout).toContain(
      'Combined-head standalone server failed to start'
    );
    expect(buildLayout).not.toContain('actions/download-artifact');
  });

  it('supersedes stale iOS flights by stable queue PR identity (JOV-5800)', () => {
    const workflowHeader = IOS_CI_WORKFLOW.slice(
      0,
      IOS_CI_WORKFLOW.indexOf('\njobs:')
    );
    const iosCaller = getJobBlock(CI_WORKFLOW, 'ci-ios');

    expect(workflowHeader).toContain('concurrency-key:');
    expect(workflowHeader).toContain('required: false');
    expect(workflowHeader).toContain('type: string');
    expect(workflowHeader).toContain(
      'group: ios-ci-${{ github.workflow }}-${{ inputs.concurrency-key || github.ref }}'
    );
    expect(workflowHeader).toContain(
      "cancel-in-progress: ${{ inputs.concurrency-key != '' || github.ref != 'refs/heads/main' }}"
    );
    expect(iosCaller).toContain(
      "concurrency-key: ${{ github.event_name == 'merge_group' && needs.ci-merge-group-admission.outputs.pr_number != '' && format('pr-{0}', needs.ci-merge-group-admission.outputs.pr_number) || '' }}"
    );
  });

  it('recovers path-selected Apple lanes on queue-proven main (post-queue)', () => {
    const apple = getJobBlock(CI_WORKFLOW, 'ci-apple-post-queue');
    const ios = getJobBlock(CI_WORKFLOW, 'ci-ios');
    const macos = getJobBlock(CI_WORKFLOW, 'ci-macos');
    const release = getJobBlock(CI_WORKFLOW, 'main-release-ready');
    const pathChanges = getJobBlock(CI_WORKFLOW, 'ci-path-changes');

    expect(apple).toContain("queue_proven == 'true'");
    expect(apple).toContain('apple-post-queue-selection.mjs');
    expect(apple).toContain('product-lane-classifier.mjs');
    expect(apple).toContain('actions/setup-node@');
    expect(apple).toContain("node-version-file: '.nvmrc'");
    expect(apple).toContain(
      "run_ios: ${{ steps.classify.outputs.run_ios || 'false' }}"
    );
    expect(ios).toContain('ci-apple-post-queue');
    expect(macos).toContain('ci-apple-post-queue');
    expect(release).toContain('ci-apple-post-queue');
    expect(release).toContain('Queue-proven main deferred');
    expect(release).not.toContain('"iOS Fast Unit + Coverage:$IOS_RESULT"');
    // Queue still drops Apple lanes; only selected ones are recorded as deferred.
    expect(pathChanges).toContain(
      'merge queue does not wait on the hosted macOS pool'
    );
    expect(pathChanges).toContain('($selected | index($lane)) != null');
  });

  it('runs JovieMac Release boundary only on full regression', () => {
    const iosGate = getJobBlock(IOS_CI_WORKFLOW, 'test');
    const macBoundary = getStepBlock(
      iosGate,
      'Test native Mac development boundary'
    );
    expect(macBoundary).toContain('mac_configurations=(Debug)');
    expect(macBoundary).toContain('mac_configurations=(Debug Release)');
    expect(macBoundary).toContain('inputs.full-regression');
  });

  it('avoids redundant SwiftPM uploads on persistent Mac runners (JOV-7346)', () => {
    const iosGate = getJobBlock(IOS_CI_WORKFLOW, 'test');
    const cache = getStepBlock(iosGate, 'Restore Swift package cache');
    const resolvePackages = getStepBlock(
      iosGate,
      'Resolve Swift package dependencies'
    );
    const fastGate = getStepBlock(iosGate, 'Run fast unit and coverage gate');
    const fullGate = getStepBlock(iosGate, 'Run full simulator regression');

    // Restore + explicit save (not actions/cache post) keeps remote I/O off
    // persistent runners while still warming hosted primary keys after a
    // successful resolve even when a later step fails (JOV-14016).
    expect(cache).toContain("if: ${{ runner.environment == 'github-hosted' }}");
    expect(cache).toContain('uses: actions/cache/restore@');
    expect(cache).toContain('.build/ios-ci/SourcePackages');
    expect(cache).toContain('~/Library/Caches/org.swift.swiftpm');
    expect(cache).toContain('steps.xcode-version.outputs.cache_key');
    expect(cache).toContain('Package.resolved');
    expect(cache).toContain('restore-keys:');

    // Remote cache restore stays github-hosted only. Resolve skips only on a
    // full primary-key hit (cache-hit=true). Partial restore-keys hits and
    // self-hosted runners (cache step skipped → empty output) still resolve.
    expect(cache).toContain('id: swiftpm-cache');
    expect(resolvePackages).toContain(
      "if: ${{ steps.swiftpm-cache.outputs.cache-hit != 'true' }}"
    );
    expect(resolvePackages).toContain('id: swiftpm-resolve');
    const savePackages = getStepBlock(iosGate, 'Save Swift package cache');
    expect(savePackages).toContain('uses: actions/cache/save@');
    expect(savePackages).toContain(
      "steps.swiftpm-resolve.outcome == 'success'"
    );
    const receipt = getStepBlock(iosGate, 'Record SwiftPM cache receipt');
    expect(receipt).toContain('ios-ci-swiftpm-cache-receipt.mjs');
    expect(receipt).toContain('SWIFTPM_CACHE_HIT');
    expect(fastGate).toContain('if: ${{ !inputs.full-regression }}');
    expect(fastGate).toContain('bash apps/ios/scripts/run-unit-tests.sh');
    expect(fastGate).toContain('bash apps/ios/scripts/check_coverage.sh');
    expect(fullGate).toContain('if: ${{ inputs.full-regression }}');
    expect(iosGate).toContain(
      'timeout-minutes: ${{ inputs.full-regression && 55 || 18 }}'
    );
  });

  it('keeps merge-group iOS fast while TestFlight requires the full regression', () => {
    const iosHeader = IOS_CI_WORKFLOW.slice(
      0,
      IOS_CI_WORKFLOW.indexOf('\njobs:')
    );
    const iosGate = getJobBlock(IOS_CI_WORKFLOW, 'test');
    const releaseRegression = getJobBlock(
      IOS_TESTFLIGHT_WORKFLOW,
      'full-regression'
    );
    const beta = getJobBlock(IOS_TESTFLIGHT_WORKFLOW, 'beta');

    expect(iosHeader).toContain('full-regression:');
    expect(iosHeader).toContain('default: false');
    expect(iosGate).toContain('Run fast unit and coverage gate');
    expect(iosGate).toContain('bash apps/ios/scripts/run-unit-tests.sh');
    expect(iosGate).toContain('bash apps/ios/scripts/check_coverage.sh');
    expect(iosGate).toContain('JOVIE_IOS_RESET_SIMULATOR: "0"');
    expect(iosGate).toContain('if: ${{ !inputs.full-regression }}');
    expect(iosGate).toContain('Run full simulator regression');
    expect(iosGate).toContain('if: ${{ inputs.full-regression }}');
    expect(iosGate).toContain('Capture simulator screenshots');
    expect(IOS_UNIT_TEST_RUNNER).toContain(
      'JOVIE_IOS_RESULT_BUNDLE_PATH="$RESULT_BUNDLE"'
    );
    expect(IOS_UNIT_TEST_RUNNER).toContain('JOVIE_IOS_SCHEME="JovieUnitTests"');
    expect(IOS_UNIT_TEST_RUNNER).not.toContain(
      '-resultBundlePath "$RESULT_BUNDLE"'
    );
    expect(IOS_UNIT_TEST_SCHEME).toMatch(/BlueprintName\s*=\s*"JovieTests"/);
    expect(IOS_UNIT_TEST_SCHEME).not.toContain('JovieUITests');

    expect(releaseRegression).toContain('uses: ./.github/workflows/ios-ci.yml');
    expect(releaseRegression).toContain('full-regression: true');
    expect(releaseRegression).toContain(
      'checkout-ref: ${{ needs.authorize-release.outputs.release_sha }}'
    );
    expect(beta).toContain('needs: [authorize-release, full-regression]');
    expect(beta).toContain("needs.full-regression.result == 'success'");
  });

  it('fails closed unless every changed component renders in live Storybook on the exact merge-group diff', () => {
    const buildLayout = getJobBlock(CI_WORKFLOW, 'ci-storybook-surfaces');
    const certification = buildLayout.indexOf(
      'node "$GITHUB_WORKSPACE/scripts/component-merge-group-storybook-cert.mjs"'
    );
    const geometry = buildLayout.indexOf(
      'pnpm exec playwright test',
      certification
    );

    expect(buildLayout).toContain(
      'MERGE_GROUP_DIFF_BASE_SHA: ${{ needs.ci-path-changes.outputs.path_diff_base_sha }}'
    );
    // Exact-head checkout only: the certification helper deepens HEAD's own
    // ancestry to the diff base instead of fetching every branch.
    expect(buildLayout).toContain('fetch-depth: 1');
    expect(buildLayout).not.toContain('fetch-depth: 0');
    expect(buildLayout).not.toContain('fetch-depth: 2');
    const pathChanges = getJobBlock(CI_WORKFLOW, 'ci-path-changes');
    expect(pathChanges).toContain(
      'path_diff_base_sha: ${{ steps.detect.outputs.path_diff_base_sha'
    );
    expect(PATH_CHANGES_SCRIPT).toContain(
      'echo "path_diff_base_sha=$PATH_DIFF_BASE_SHA" >> "$GITHUB_OUTPUT"'
    );
    expect(buildLayout).not.toContain(
      'component-merge-group-storybook-cert.mjs" || true'
    );
    expect(certification).toBeGreaterThanOrEqual(0);
    expect(certification).toBeLessThan(geometry);
  });

  it('executes only the exact changed-component rendered phase for merge groups', () => {
    const calls = [];
    const spawn = (command, args) => {
      calls.push({ command, args });
      return { status: 0 };
    };
    const result = runMergeGroupStorybookCertification({
      eventName: 'merge_group',
      baseSha: 'a'.repeat(40),
      repoRoot: REPO_ROOT,
      storybookUrl: 'http://localhost:6006',
      spawn,
    });

    expect(result.skipped).toBe(false);
    expect(calls).toEqual([
      {
        command: 'git',
        args: ['rev-parse', '--is-shallow-repository'],
      },
      {
        command: 'git',
        args: ['cat-file', '-e', `${'a'.repeat(40)}^{commit}`],
      },
      {
        command: 'git',
        args: ['merge-base', '--is-ancestor', 'a'.repeat(40), 'HEAD'],
      },
      {
        command: 'pnpm',
        args: [
          'component-ship-gate',
          `--diff-base=${'a'.repeat(40)}`,
          '--skip-quality',
          '--skip-ratchet',
          '--skip-rendered-cert',
          '--skip-live-storybook',
          '--storybook-url=http://localhost:6006',
        ],
      },
    ]);
  });

  it('skips non-merge events and fails closed on malformed, missing, or red merge-group evidence', () => {
    const nonMergeCalls = [];
    expect(
      runMergeGroupStorybookCertification({
        eventName: 'push',
        spawn: (...args) => {
          nonMergeCalls.push(args);
          return { status: 0 };
        },
      })
    ).toMatchObject({ skipped: true });
    expect(nonMergeCalls).toEqual([]);
    expect(() =>
      runMergeGroupStorybookCertification({
        eventName: 'merge_group',
        baseSha: 'missing',
      })
    ).toThrow(/exact base SHA/);
    expect(() =>
      runMergeGroupStorybookCertification({
        eventName: 'merge_group',
        baseSha: 'b'.repeat(40),
        spawn: () => ({ status: 1 }),
      })
    ).toThrow(/base is unavailable/);

    let call = 0;
    expect(() =>
      runMergeGroupStorybookCertification({
        eventName: 'merge_group',
        baseSha: 'c'.repeat(40),
        spawn: () => ({ status: call++ < 3 ? 0 : 1 }),
      })
    ).toThrow(/certification failed/);
  });

  it('propagates CLI failures and skips pnpm outside merge groups', () => {
    const root = mkdtempSync(join(tmpdir(), 'jovie-storybook-cli-'));
    const bin = join(root, 'bin');
    const marker = join(root, 'pnpm-called');
    mkdirSync(bin);
    const gitStub = join(bin, 'git');
    const pnpmStub = join(bin, 'pnpm');
    writeFileSync(gitStub, '#!/bin/sh\nexit 0\n');
    writeFileSync(pnpmStub, `#!/bin/sh\ntouch "${marker}"\nexit 23\n`);
    chmodSync(gitStub, 0o755);
    chmodSync(pnpmStub, 0o755);
    const env = {
      ...process.env,
      PATH: `${bin}${delimiter}${process.env.PATH || ''}`,
      GITHUB_WORKSPACE: REPO_ROOT,
      MERGE_GROUP_DIFF_BASE_SHA: 'd'.repeat(40),
    };

    try {
      const malformed = spawnSync(
        process.execPath,
        [
          resolve(
            REPO_ROOT,
            'scripts/component-merge-group-storybook-cert.mjs'
          ),
        ],
        {
          encoding: 'utf8',
          env: {
            ...env,
            GITHUB_EVENT_NAME: 'merge_group',
            MERGE_GROUP_DIFF_BASE_SHA: 'malformed',
          },
        }
      );
      expect(malformed.status).not.toBe(0);

      const redGate = spawnSync(
        process.execPath,
        [
          resolve(
            REPO_ROOT,
            'scripts/component-merge-group-storybook-cert.mjs'
          ),
        ],
        {
          encoding: 'utf8',
          env: { ...env, GITHUB_EVENT_NAME: 'merge_group' },
        }
      );
      expect(redGate.status).not.toBe(0);
      expect(readFileSync(marker, 'utf8')).toBe('');

      rmSync(marker, { force: true });
      const nonMerge = spawnSync(
        process.execPath,
        [
          resolve(
            REPO_ROOT,
            'scripts/component-merge-group-storybook-cert.mjs'
          ),
        ],
        {
          encoding: 'utf8',
          env: { ...env, GITHUB_EVENT_NAME: 'push' },
        }
      );
      expect(nonMerge.status).toBe(0);
      expect(nonMerge.stdout).toContain('skipped outside merge_group');
      expect(() => readFileSync(marker)).toThrow();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('applies event-driven supersession instead of a fixed release-wave sleep', () => {
    const coalesce = getJobBlock(
      PRODUCTION_CONTROLLER_WORKFLOW,
      'coalesce-production'
    );
    const authorize = getJobBlock(
      PRODUCTION_CONTROLLER_WORKFLOW,
      'authorize-production'
    );

    expect(coalesce).toContain('timeout-minutes: 5');
    expect(coalesce).toContain(
      "needs.release-source.outputs.eligible == 'true'"
    );
    // No wait of any kind: a current SHA proceeds at once, and a newer
    // generation supersedes this one through the FIFO and lineage gate.
    expect(coalesce).not.toContain('COALESCE_');
    expect(coalesce).not.toContain('sleep "$wait_seconds"');
    expect(coalesce).not.toContain('sleep 60');
    // Event source: exact main only; the merge queue is not read.
    expect(coalesce).toContain('resolve-main-sha.sh');
    expect(coalesce).not.toContain('commits/main');
    expect(coalesce).not.toContain('mergeQueue(branch: "main")');
    expect(coalesce).toContain(
      'record_receipt "proceed" "exact SHA is current"'
    );
    // Every decision emits a lineage receipt with reason, replacement SHA,
    // time saved, and next state; any wait names benefit and deadline.
    expect(coalesce).toContain('record_receipt');
    expect(coalesce).toContain('time_saved_seconds');
    expect(coalesce).toContain('expected_benefit');
    expect(coalesce).toContain('deadline');
    expect(coalesce).toContain('next_state');
    expect(coalesce).toContain('$GITHUB_STEP_SUMMARY');
    expect(coalesce).toContain('echo "is_current=false"');
    expect(coalesce).toContain('echo "is_current=true" >> "$GITHUB_OUTPUT"');
    expect(authorize).toContain(
      'needs: [release-source, coalesce-production, fleet-promotion]'
    );
    expect(authorize).toContain(
      "needs.coalesce-production.outputs.is_current == 'true'"
    );
    expect(authorize).toContain(
      "needs.fleet-promotion.outputs.deployment_allowed == 'true'"
    );
    expect(PRODUCTION_CONTROLLER_WORKFLOW).toContain(
      'group: production-mutation'
    );
    expect(PRODUCTION_CONTROLLER_WORKFLOW).toContain(
      'cancel-in-progress: false'
    );
    expect(coalesce).not.toContain('vercel ');
    expect(coalesce).not.toContain('secrets: inherit');
  });

  it('keeps merge groups out of non-database manual evidence and deployment jobs', () => {
    expect(getJobBlock(CI_WORKFLOW, 'neon-db')).not.toContain(
      "github.event_name == 'push'"
    );
    expect(getJobBlock(CI_WORKFLOW, 'ci-pr-vercel-preview')).toContain(
      "github.event_name == 'workflow_dispatch'"
    );
    expect(getJobBlock(CI_WORKFLOW, 'ci-summary')).toContain(
      "github.event_name == 'workflow_dispatch'"
    );

    const caller = getJobBlock(
      PRODUCTION_CONTROLLER_WORKFLOW,
      'production-release'
    );
    const verified = getJobBlock(
      PRODUCTION_CONTROLLER_WORKFLOW,
      'production-verified'
    );
    const workflowHeader = PRODUCTION_CONTROLLER_WORKFLOW.slice(
      0,
      PRODUCTION_CONTROLLER_WORKFLOW.indexOf('\njobs:')
    );
    expect(caller).toContain(
      'uses: ./.github/workflows/production-release.yml'
    );
    expect(workflowHeader).toContain('group: production-mutation');
    expect(workflowHeader).toContain('queue: max');
    expect(workflowHeader).toContain('cancel-in-progress: false');
    expect(caller).not.toContain('concurrency:');
    expect(CI_WORKFLOW).not.toMatch(/^  (deploy-staging|promote-production):/m);
    expect(PRODUCTION_RELEASE_WORKFLOW).toContain('  deploy-staging:');
    expect(PRODUCTION_RELEASE_WORKFLOW).toContain('  promote-production:');
    expect(PRODUCTION_RELEASE_WORKFLOW).not.toContain('concurrency:');

    expect(verified).toContain("needs.release-source.result == 'success'");
    expect(verified).toContain(
      "fromJSON(needs.release-source.outputs.ci || '{}').event == 'push'"
    );
    expect(verified).toContain(
      "needs.authorize-production.result == 'success'"
    );
    expect(verified).toContain(
      "needs.authorize-production.outputs.already_verified != 'true'"
    );
    expect(verified).not.toContain(
      "needs.authorize-production.outputs.authorized == 'true' &&"
    );
    expect(verified).toContain(
      '[ "${{ needs.authorize-production.outputs.authorized }}" != "true" ]'
    );
    expect(verified).not.toContain('concurrency:');
    expect(CI_WORKFLOW).not.toContain('  deploy-notify:');
    expect(CI_WORKFLOW).not.toContain('  production-release:');
    expect(CI_WORKFLOW).not.toContain('  production-verified:');
  });

  it('keeps the supersession probe gap additive with gates untouched', () => {
    // Fences: the deploy-gate exactness contract, the released gating, the
    // canary-health-gate probe semantics, and the required-check set all stay
    // exactly as they were; the follow-up path lives outside them.
    const authorize = getJobBlock(
      PRODUCTION_CONTROLLER_WORKFLOW,
      'authorize-production'
    );
    expect(authorize).toContain('.name == "Main Release Ready"');
    expect(authorize).toContain('if [ "$evidence_count" != "1" ]; then');

    for (const jobId of [
      'ci-public-profile-smoke',
      'ci-post-deploy-auth-smoke',
      'lighthouse-ci',
    ]) {
      const job = getJobBlock(PRODUCTION_CONTROLLER_WORKFLOW, jobId);
      expect(job, jobId).toContain(
        "needs.production-release.result == 'success' && needs.production-release.outputs.released == 'true'"
      );
    }
    expect(PRODUCTION_CONTROLLER_WORKFLOW).not.toContain(
      'postdeploy-probes.yml'
    );
    expect(PRODUCTION_RELEASE_WORKFLOW).not.toContain('postdeploy-probes.yml');

    const releaseResult = getJobBlock(
      PRODUCTION_RELEASE_WORKFLOW,
      'release-result'
    );
    expect(releaseResult).toContain('echo "released=false"');
    expect(releaseResult).toContain('echo "released=true" >> "$GITHUB_OUTPUT"');
    expect(releaseResult.indexOf('echo "released=false"')).toBeLessThan(
      releaseResult.indexOf('echo "released=true" >> "$GITHUB_OUTPUT"')
    );
    expect(releaseResult).toContain('boundary_sha=');

    // The canary gate stays a preview/staging gate; production probes never
    // reuse it (its robots and build-info semantics are preview-specific).
    expect(CANARY_HEALTH_GATE_WORKFLOW).toContain(
      'EXPECTED_VERCEL_ENVIRONMENT=preview'
    );
    expect(CANARY_HEALTH_GATE_WORKFLOW).toContain(
      'preview robots.txt must globally block crawlers'
    );
    expect(CANARY_HEALTH_GATE_WORKFLOW).not.toContain(
      'EXPECTED_VERCEL_ENVIRONMENT=production'
    );
  });

  it('re-probes landed production only when in-lease probes went dark', () => {
    const header = POSTDEPLOY_PROBES_WORKFLOW.slice(
      0,
      POSTDEPLOY_PROBES_WORKFLOW.indexOf('\njobs:')
    );
    const workflow = /** @type {{ on: { workflow_run: unknown } }} */ (
      load(POSTDEPLOY_PROBES_WORKFLOW)
    );
    expect(workflow.on.workflow_run).toEqual({
      workflows: ['Production Controller'],
      types: ['completed'],
      branches: ['main'],
    });
    expect(header).toMatch(/^  workflow_dispatch:\s*$/m);
    expect(header).not.toMatch(/^  (pull_request|push|merge_group|schedule):/m);

    // Read-only evidence never holds the deploy lease. Active probes finish
    // during drains while pending completions coalesce to the latest target.
    expect(header).toContain('group: postdeploy-probes');
    expect(header).toContain('cancel-in-progress: false');
    expect(header).toContain('contents: read');
    expect(header).toContain('actions: read');
    expect(POSTDEPLOY_PROBES_WORKFLOW).not.toContain(
      'group: production-mutation'
    );
    expect(POSTDEPLOY_PROBES_WORKFLOW).not.toContain('secrets: inherit');
    // JOV-9826: auth-smoke alone binds Preview – jovie so Stripe TEST keys
    // resolve (repo-level secrets are empty). Every other probe job stays
    // environment-free so read-only evidence never waits on env protection.
    const authSmoke = getJobBlock(POSTDEPLOY_PROBES_WORKFLOW, 'auth-smoke');
    expect(authSmoke).toMatch(/^\s+environment:\s+Preview – jovie\s*$/m);
    for (const jobId of [
      'resolve-target',
      'smoke',
      'lighthouse',
      'golden-path-cert',
      'product-crawl',
      'product-crawl-merge',
      'remediation',
      'notify-failure',
    ]) {
      const job = getJobBlock(POSTDEPLOY_PROBES_WORKFLOW, jobId);
      if (!job) continue;
      expect(job, jobId).not.toMatch(/^\s+environment:/m);
    }

    const resolve = getJobBlock(POSTDEPLOY_PROBES_WORKFLOW, 'resolve-target');
    expect(resolve).toMatch(/runs-on: ubuntu-(?:latest|24\.04)/);
    expect(resolve).toContain('timeout-minutes:');
    expect(resolve).toContain('persist-credentials: false');
    // Exact trigger cross-proof, same observer shape as the release observers.
    expect(resolve).toContain(
      '[ "$TRIGGER_RUN_PATH" = ".github/workflows/production-controller.yml" ]'
    );
    expect(resolve).toContain('[ "$TRIGGER_HEAD_BRANCH" = "main" ]');
    expect(resolve).toContain(
      'actions/runs/$TRIGGER_RUN_ID/attempts/$TRIGGER_RUN_ATTEMPT'
    );
    expect(resolve).toContain('.conclusion == $conclusion');
    // Skips only on one exact successful in-lease Lighthouse probe.
    expect(resolve).toContain('.name == "Lighthouse CI (Production)"');
    expect(resolve).toContain('probe_evidence_count');
    expect(resolve).toContain('.conclusion == "success"');
    // Resolves the landed canonical deployment, never a release candidate.
    expect(resolve).toContain('vercel inspect jov.ie');
    expect(resolve).toContain('[ "$deployment_state" != "READY" ]');
    expect(resolve).toContain('[ "$deployment_target" != "production" ]');
    expect(resolve).toContain(
      '^https://jovie-[a-z0-9-]+-jovie\\.vercel\\.app$'
    );
    expect(resolve).toContain('VERCEL_ALLOW_MISSING_COMMIT_SHA=true');
    expect(resolve).toContain('resolve-deployment');
    expect(resolve).toContain('discover-build-identity');
    expect(resolve).toContain(
      'EXPECTED_VERCEL_DEPLOYMENT_ORIGIN="$deployment_url"'
    );
    expect(resolve).toContain('EXPECTED_VERCEL_ENVIRONMENT=production');
    // Trigger evidence stays on GitHub REST and defers when that quota is exhausted.
    expect(resolve).toContain('source scripts/ci/gh-api-or-defer.sh');
    expect(resolve).toContain("steps.trigger.outputs.quota_deferred != 'true'");
    // Commit identity and main ancestry must survive shared REST quota exhaustion.
    expect(resolve).toContain('commit_history="$(mktemp -d)"');
    expect(resolve).toContain('git init -q "$commit_history"');
    expect(resolve).toContain('fetch --quiet --no-tags --filter=blob:none');
    expect(resolve).toContain('"https://github.com/$REPOSITORY.git"');
    expect(resolve).toContain('refs/heads/main:refs/remotes/origin/main');
    expect(resolve).toContain('::add-mask::$git_basic_auth');
    expect(resolve).toContain('-c http.extraheader=');
    expect(resolve).toContain(
      '--config-env="http.https://github.com/$REPOSITORY.git.extraheader=JOVIE_GIT_AUTH_HEADER"'
    );
    expect(resolve).toContain('GIT_TERMINAL_PROMPT=0');
    expect(resolve).toContain('unset git_basic_auth');
    expect(resolve).not.toContain('http.extraheader=AUTHORIZATION: bearer');
    expect(resolve).toContain('rev-parse --verify "$deployed_sha^{commit}"');
    expect(resolve).toContain(
      'merge-base --is-ancestor "$commit_sha" refs/remotes/origin/main'
    );
    expect(resolve).not.toContain('gh api "repos/$REPOSITORY/commits/');
    expect(resolve).not.toContain('gh api "repos/$REPOSITORY/compare/');
    expect(resolve).not.toContain(
      'read_github_json "repos/$REPOSITORY/commits/'
    );
    expect(resolve).not.toContain(
      'read_github_json "repos/$REPOSITORY/compare/'
    );
    expect(resolve).toContain(
      'Canonical production commit is not an ancestor of main.'
    );
    expect(resolve).toContain(
      'Vercel list metadata disagrees with the exact origin build identity.'
    );
    expect(resolve).not.toContain(
      'commit_sha="$(jq -r \'.meta.githubCommitSha // .gitSource.sha'
    );
    expect(resolve).toContain('should_probe');

    // JOV-9822: auth smoke feeds the golden-path certification, which also
    // runs after every Production Verified and on the lanes clock.
    expect(resolve).toContain('should_certify');
    expect(resolve).toContain('.name == "Production Verified"');
    for (const jobId of ['smoke', 'auth-smoke', 'lighthouse']) {
      const job = getJobBlock(POSTDEPLOY_PROBES_WORKFLOW, jobId);
      expect(job, jobId).toContain('needs: [resolve-target]');
      expect(job, jobId).toContain(
        jobId === 'auth-smoke'
          ? "needs.resolve-target.outputs.should_certify == 'true'"
          : "needs.resolve-target.outputs.should_probe == 'true'"
      );
      expect(job, jobId).toContain(
        'ref: ${{ needs.resolve-target.outputs.commit_sha }}'
      );
      expect(job, jobId).toContain(
        'EXPECTED_COMMIT_SHA: ${{ needs.resolve-target.outputs.commit_sha }}'
      );
      expect(job, jobId).toContain(
        'PRODUCTION_BASE_URL_B64: ${{ needs.resolve-target.outputs.deployment_url_b64 }}'
      );
      expect(job, jobId).toMatch(/runs-on: ubuntu-(?:latest|24\.04)/);
      expect(job, jobId).toContain('timeout-minutes:');
      expect(job, jobId).not.toContain('needs.production-release');
      expect(job, jobId).not.toContain('needs.authorize-production');
      expect(job, jobId).not.toContain('concurrency:');
    }

    const controllerLighthouse = getJobBlock(
      PRODUCTION_CONTROLLER_WORKFLOW,
      'lighthouse-ci'
    );
    // The skip signal keys on this exact job name; drift must fail here.
    expect(controllerLighthouse).toContain('name: Lighthouse CI (Production)');
    expect(POSTDEPLOY_PROBES_WORKFLOW).toContain('notify-failure:');
    expect(POSTDEPLOY_PROBES_WORKFLOW).toContain('#alerts-production');
  });

  registerForkPrGateSecurityTests();

  it('revalidates submitted and dismissed reviews for main-bound forks', () => {
    const controller = getJobBlock(FORK_GATE_WORKFLOW, 'fork-gate');
    const jobCondition = controller.match(
      /^    if: >-\n([\s\S]*?)^    runs-on:/m
    )?.[1];
    expect(jobCondition).toBeTruthy();
    for (const requirement of [
      "github.event_name == 'pull_request_target'",
      "github.event_name == 'pull_request_review'",
      "github.event.pull_request.base.ref == 'main'",
      'github.event.pull_request.head.repo.fork == true',
    ]) {
      expect(jobCondition).toContain(requirement);
    }
    expect(jobCondition).toContain("github.actor != 'dependabot[bot]'");
    expect(jobCondition).toContain(
      "github.event_name == 'pull_request' && github.actor != 'dependabot[bot]'"
    );
    expect(jobCondition).not.toContain('copilot-swe-agent');
    expect(FORK_GATE_WORKFLOW).toContain('types: [submitted, dismissed]');
    expect(controller).toContain('gh api --paginate --slurp');
    expect(controller).toContain('.state == "DISMISSED"');
    expect(controller).toContain('.commit_id == $head_sha');
    expect(controller).toContain('.author_association == "COLLABORATOR"');
  });

  it('routes dependabot PRs only through the pull_request_target lane (JOV-4782)', () => {
    // Dependabot-triggered pull_request runs only see the Dependabot secret
    // store, so the fork-gate controller's create-github-app-token step fails
    // hard there. The controller must skip dependabot on both PR-flavored
    // events; dependabot-gate owns the required Fork PR Gate status for
    // dependabot via pull_request_target, where the App secrets exist.
    const controller = getJobBlock(FORK_GATE_WORKFLOW, 'fork-gate');
    const jobCondition = controller.match(
      /^    if: >-\n([\s\S]*?)^    runs-on:/m
    )?.[1];
    expect(jobCondition).toBeTruthy();
    expect(
      jobCondition.match(/github\.actor != 'dependabot\[bot\]'/g)
    ).toHaveLength(2);
    expect(controller).toContain('actions/create-github-app-token');

    const dependabotGate = getJobBlock(FORK_GATE_WORKFLOW, 'dependabot-gate');
    expect(dependabotGate).toContain(
      "github.event_name == 'pull_request_target' && github.actor == 'dependabot[bot]'"
    );
    expect(dependabotGate).toContain('actions/create-github-app-token');
    expect(dependabotGate).toContain('-f context="Fork PR Gate"');
  });

  it.each([
    // The fork verdict is read by the size job's policy run (--also=fork).
    ['size', SIZE_GUARD_WORKFLOW, 'merge-group-size'],
  ])(
    'loads the complete %s policy import closure from its sparse checkout',
    (_policy, workflow, job) => {
      const block = getJobBlock(workflow, job);
      const sparse = block.match(/sparse-checkout: \|\n((?: {12}.+\n)+)/);
      expect(sparse, 'trusted policy sparse checkout').not.toBeNull();
      const paths = sparse[1]
        .trim()
        .split('\n')
        .map(line => line.trim());
      const root = mkdtempSync(join(tmpdir(), 'jovie-policy-checkout-'));
      const load = () =>
        spawnSync(
          process.execPath,
          [
            '--input-type=module',
            '-e',
            "await import('./scripts/lib/merge-group-member-policy.mjs')",
          ],
          { cwd: root, encoding: 'utf8' }
        );
      try {
        for (const path of paths) {
          const target = resolve(root, path);
          mkdirSync(dirname(target), { recursive: true });
          writeFileSync(target, readFileSync(resolve(REPO_ROOT, path)));
        }
        // Node discovers all transitive static imports in the actual policy.
        const complete = load();
        expect(complete.status, complete.stderr).toBe(0);
        rmSync(resolve(root, 'scripts/lib/repo-hygiene-limits.mjs'));
        const incomplete = load();
        expect(incomplete.status).not.toBe(0);
        expect(incomplete.stderr).toContain('ERR_MODULE_NOT_FOUND');
        expect(incomplete.stderr).toContain('repo-hygiene-limits.mjs');
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    }
  );

  it('revalidates mutable member policy on the exact combined head', () => {
    // One producer reads every member once and decides both contexts
    // (2026-10-13 GITHUB_TOKEN storms): Fork PR Gate spends no API call.
    expect(FORK_GATE_WORKFLOW).not.toMatch(/^\s*merge_group:\s*$/m);
    const forkGate = getJobBlock(SIZE_GUARD_WORKFLOW, 'merge-group-fork');
    expect(forkGate).toContain(
      "github.event_name == 'merge_group' && 'Fork PR Gate'"
    );
    expect(forkGate).toContain('needs: merge-group-size');
    expect(forkGate).toContain(
      "always() && github.event_name == 'merge_group'"
    );
    expect(forkGate).toContain(
      'FORK_VERDICT: ${{ needs.merge-group-size.outputs.fork_verdict }}'
    );
    expect(forkGate).toContain('if [ "$FORK_VERDICT" != pass ]; then');
    expect(forkGate).toContain('permissions: {}');
    expect(forkGate).not.toContain('GH_TOKEN');
    expect(forkGate).not.toContain('actions/checkout');
    expect(forkGate).not.toContain('actions/create-github-app-token');
    expect(forkGate).not.toContain('secrets.');
    expect(getJobBlock(SIZE_GUARD_WORKFLOW, 'merge-group-size')).toContain(
      'fork_verdict: ${{ steps.member-policy.outputs.fork_verdict }}'
    );

    expect(SIZE_GUARD_WORKFLOW).toMatch(
      /merge_group:\n\s+types: \[checks_requested\]/
    );
    const sizeGuard = getJobBlock(SIZE_GUARD_WORKFLOW, 'merge-group-size');
    const timeoutMinutes = Number(
      sizeGuard.match(/timeout-minutes: (\d+)/)?.[1]
    );
    const fetchSeconds = Number(
      sizeGuard.match(
        /timeout --kill-after=5s (\d+)s\s+\\\s*git fetch --refetch/
      )?.[1]
    );
    // Run 41705044176 spent 43s in checkout; allow another minute for setup
    // and cleanup beyond the independently bounded fetch and policy budgets.
    expect(fetchSeconds).toBe(70);
    expect(timeoutMinutes * 60).toBeGreaterThanOrEqual(
      fetchSeconds + MERGE_GROUP_JOB_BUDGET_MS / 1000 + 43 + 60
    );
    expect(sizeGuard).toContain(
      "github.event_name == 'merge_group' && 'PR Size Guard'"
    );
    expect(sizeGuard).toContain("github.event_name == 'merge_group'");
    expect(sizeGuard).toContain(
      "ref: ${{ github.event.merge_group.base_sha == '7641ffa76d03326542541c62080735c28190a1f0' && '7641ffa76d03326542541c62080735c28190a1f0' || 'main' }}"
    );
    expect(sizeGuard).toContain('persist-credentials: false');
    expect(sizeGuard).toContain(
      "if: github.event.merge_group.base_sha == '7641ffa76d03326542541c62080735c28190a1f0'"
    );
    expect(sizeGuard).toContain(
      "timeout --kill-after=5s 40s bash --noprofile --norc <<'BOOTSTRAP_POLICY'"
    );
    expect(sizeGuard).toContain('GIT_CONFIG_COUNT=2');
    expect(sizeGuard).toContain(
      'GIT_CONFIG_KEY_0=http.https://github.com/.extraheader'
    );
    expect(sizeGuard).toContain('GIT_CONFIG_VALUE_0="$AUTH_HEADER"');
    expect(sizeGuard).toContain('GIT_CONFIG_KEY_1=core.hooksPath');
    expect(sizeGuard).toContain('GIT_CONFIG_VALUE_1=/dev/null');
    expect(sizeGuard).not.toContain('git config ');
    expect(sizeGuard).toContain(
      'BOOTSTRAP_HEAD: ${{ github.event.merge_group.head_sha }}'
    );
    expect(sizeGuard).not.toContain(
      'ref: ${{ github.event.merge_group.head_sha }}'
    );
    expect(sizeGuard).toContain('scripts/lib/repo-hygiene-limits.mjs');
    expect(SIZE_GUARD_WORKFLOW).toContain('contents: read');
    expect(SIZE_GUARD_WORKFLOW).toContain('pull-requests: read');
    expect(sizeGuard).toContain('GH_TOKEN: ${{ github.token }}');
    expect(sizeGuard).not.toContain('actions/create-github-app-token');
    expect(sizeGuard).not.toContain('secrets.');
    expect(sizeGuard).not.toContain('private-key:');
    expect(sizeGuard).toContain(
      'node scripts/lib/merge-group-member-policy.mjs --policy=size'
    );
    expect(sizeGuard).toContain('--filter=blob:limit=1g');
    expect(sizeGuard).toContain(
      'git fetch --refetch --filter=blob:none --no-tags --depth=2 origin "$GROUP_HEAD"'
    );
    expect(sizeGuard).not.toContain(
      'git fetch --refetch --filter=blob:limit=1g --no-tags --depth=2'
    );
    expect(sizeGuard).toContain(
      'node scripts/lib/merge-group-local-evidence.mjs || true'
    );
    expect(MEMBER_POLICY).toContain('await enforceCombinedTreePayload({');
    expect(MEMBER_POLICY).toContain('/git/trees/${treeSha}?recursive=1');
    expect(MEMBER_POLICY).not.toContain("from 'node:child_process'");
    expect(MEMBER_POLICY).not.toContain("runGit(['fetch'");
    expect(sizeGuard).toContain("MAX_LINES: ${{ vars.PR_MAX_LINES || '800' }}");
    expect(sizeGuard).not.toContain('members were size-checked as source PRs');
    const sourceSizeGuard = getJobBlock(SIZE_GUARD_WORKFLOW, 'size');
    expect(sourceSizeGuard).toContain('name: skill-pack-review-gate');
    expect(sourceSizeGuard).toContain('name: Check out exact PR head');
    expect(sourceSizeGuard).toContain(
      'ref: ${{ github.event.pull_request.head.sha }}'
    );
    expect(sourceSizeGuard).toContain('persist-credentials: false');
    // Depth-one checkout is followed by one targeted unshallow fetch: a
    // merely available shallow merge base is not proof of complete ancestry.
    expect(sourceSizeGuard).toContain('fetch-depth: 1');
    expect(sourceSizeGuard).toContain(
      'name: Fetch exact PR and current base ancestry'
    );
    expect(sourceSizeGuard).toContain(
      'git fetch --filter=blob:none --no-tags --unshallow origin "$PR_HEAD_SHA"'
    );
    expect(sourceSizeGuard).toContain(
      '+refs/heads/$PR_BASE_REF:refs/remotes/origin/$PR_BASE_REF'
    );
    expect(sourceSizeGuard).toContain(
      '[[ "$(git rev-parse HEAD)" == "$PR_HEAD_SHA" ]]'
    );
    expect(sourceSizeGuard).toContain(
      '[[ "$(git rev-parse --is-shallow-repository)" == false ]]'
    );
    expect(sourceSizeGuard).toContain('git archive "$PR_BASE_SHA" scripts/lib');
    expect(sourceSizeGuard).toContain('id: pr-merge-base');
    // The event base SHA goes stale on long-lived PRs; judge the PR against
    // the fetched base branch tip instead (#18131 failed on a 3-day-old base).
    expect(sourceSizeGuard).not.toContain('github.event.pull_request.base.sha');
    expect(sourceSizeGuard).toContain(
      'PR_BASE_REF: ${{ github.event.pull_request.base.ref }}'
    );
    expect(sourceSizeGuard).toContain(
      'PR_BASE_SHA: ${{ steps.pr-merge-base.outputs.base_tip }}'
    );
    expect(sourceSizeGuard).toContain(
      'PR_HEAD_SHA: ${{ github.event.pull_request.head.sha }}'
    );
    expect(sourceSizeGuard).toContain('git merge-base --all');
    expect(sourceSizeGuard).toContain(
      'PR_DIFF_BASE: ${{ steps.pr-merge-base.outputs.sha }}'
    );
    expect(sourceSizeGuard).toContain(
      'repo-hygiene-guard.mjs --diff-base "$PR_DIFF_BASE"'
    );
    expect(MEMBER_POLICY).toContain('fetchComparison');
    expect(MEMBER_POLICY).toContain('fetchPullRequest');
    expect(MEMBER_POLICY).not.toContain("githubRequest('/graphql'");
    expect(MEMBER_POLICY).not.toContain('mergeQueue(');
    const maxMembers = BRANCH_RULESET.match(
      /^\s*max_entries_to_merge:\s*(\d+)$/m
    )?.[1];
    expect(maxMembers).toBeTruthy();
    // ALLGREEN and HEADGREEN both layer each entry's synthetic head on the entry ahead, so one
    // group carries exactly one member even when up to max_entries_to_merge
    // entries land in one push. The member bound stays at one (fail closed)
    // and never exceeds the checked-in merge batch.
    expect(MEMBER_POLICY).toContain('const MAX_GROUP_MEMBERS = 1;');
    expect(Number(maxMembers)).toBeGreaterThanOrEqual(1);
  });

  it('keeps source and combined-head lanes deterministic and free of privileged secrets', () => {
    const workflowHeader = CI_WORKFLOW.slice(0, CI_WORKFLOW.indexOf('\njobs:'));
    expect(workflowHeader).toContain(
      "TURBO_TOKEN: ${{ (github.event_name == 'push' || github.event_name == 'workflow_dispatch') && secrets.TURBO_TOKEN || '' }}"
    );
    expect(workflowHeader).toContain(
      "TURBO_TEAM: ${{ (github.event_name == 'push' || github.event_name == 'workflow_dispatch') && secrets.TURBO_TEAM || '' }}"
    );
    expect(workflowHeader).toContain(
      "TURBO_CACHE: ${{ (github.event_name == 'push' || github.event_name == 'workflow_dispatch') && 'local:rw,remote:rw' || 'local:rw' }}"
    );
    expect(workflowHeader).not.toContain("github.event_name != 'merge_group'");

    const sourceJobs = [
      'ci-path-changes',
      'ci-risk-classifier',
      'ci-fast',
      'ci-secret-scan',
      'ci-golden-path-lock',
      'drizzle-migration-guard',
      'ci-integration-ready',
      'ci-pr-ready',
    ];
    for (const job of sourceJobs) {
      expect(getJobBlock(CI_WORKFLOW, job), job).not.toMatch(
        /secrets\.[A-Z0-9_]+|secrets:\s*inherit/
      );
    }

    const activeJobs = [
      'ci-path-changes',
      'ci-merge-group-admission',
      'ci-risk-classifier',
      'ci-fast',
      'ci-build-layout',
      'ci-build-ovie',
      'ci-typecheck-ovie',
      'ci-storybook-surfaces',
      'ci-ios',
      'ci-macos',
      'ci-promptfoo-evals',
      'ci-golden-eval-set',
      'ci-secret-scan',
      'ci-golden-path-lock',
      'ci-visual-snapshot-compare',
      'ci-visual-snapshot-homepage',
      'ci-visual-marketing-dom',
      'ci-visual-marketing-routes',
      'drizzle-migration-guard',
      'ci-unit-tests',
      'ci-merge-group-ready',
    ];
    for (const job of activeJobs) {
      const block = getMergeGroupReachableJobText(
        getJobBlock(CI_WORKFLOW, job)
      );
      if (job === 'ci-merge-group-admission') {
        // Tim-approved exception (2026-10-21, JOV-8754): admission alone may
        // mint a READ-ONLY Jovie Bot token, because the repo GITHUB_TOKEN
        // bucket runs dry hourly and stalls every merge group. It checks out
        // only main's admission policy (no PR code). Exactly one secret, in
        // exactly one step, with exactly these read scopes. Do not widen.
        expect(block.match(/secrets\.[A-Z0-9_]+/g), job).toEqual([
          'secrets.JOVIE_BOT_PRIVATE_KEY',
        ]);
        expect(block, job).not.toMatch(/secrets:\s*inherit/);
        const mint = block.slice(
          block.indexOf('- name: Generate Jovie Bot admission read token'),
          block.indexOf(
            '- name: Require live queue membership and external admission checks'
          )
        );
        expect(mint, job).toContain('secrets.JOVIE_BOT_PRIVATE_KEY');
        expect(mint, job).toContain('continue-on-error: true');
        expect(mint.match(/permission-[a-z-]+: [a-z]+/g), job).toEqual([
          'permission-actions: read',
          'permission-checks: read',
          'permission-contents: read',
          'permission-pull-requests: read',
        ]);
        expect(
          block
            .match(
              /sparse-checkout: \|\n([\s\S]*?)\n\s+sparse-checkout-cone-mode/
            )?.[1]
            .trim()
            .split(/\s+/),
          job
        ).toEqual([
          '.nvmrc',
          'package.json',
          '.github/actions/prime-node-toolcache/action.yml',
          '.github/actions/prime-node-toolcache/prime.sh',
          'scripts/lib/merge-group-admission.mjs',
          'scripts/lib/merge-group-budget.mjs',
          'scripts/lib/github-rate-limit.mjs',
        ]);
        expect(block, job).toContain('ref: main');
        continue;
      }
      expect(block, job).not.toMatch(/secrets\.[A-Z0-9_]+/);

      const reusable = block.match(
        /^    uses:\s+(\.\/\.github\/workflows\/[^\s]+)$/m
      )?.[1];
      if (reusable) {
        const calledWorkflow = readFileSync(
          resolve(REPO_ROOT, reusable.slice(2)),
          'utf8'
        );
        expect(calledWorkflow, reusable).toContain('workflow_call:');
        expect(calledWorkflow, reusable).not.toMatch(
          /secrets\.[A-Z0-9_]+|secrets:\s*inherit/
        );
      }
    }

    const unitTests = getJobBlock(CI_WORKFLOW, 'ci-unit-tests');
    expect(unitTests).toContain("github.event_name != 'merge_group'");
    expect(getMergeGroupReachableJobText(unitTests)).not.toMatch(
      /secrets\.[A-Z0-9_]+/
    );

    const buildLayout = getJobBlock(CI_WORKFLOW, 'ci-build-layout');
    expect(buildLayout).not.toContain('secrets.');

    const mergeGroupWorkflows = readdirSync(
      resolve(REPO_ROOT, '.github/workflows')
    )
      .filter(file => file.endsWith('.yml'))
      .filter(file =>
        /^\s*merge_group:\s*$/m.test(
          readFileSync(resolve(REPO_ROOT, '.github/workflows', file), 'utf8')
        )
      )
      .sort();
    expect(mergeGroupWorkflows).toEqual([
      'check-vercel-function-size.yml',
      'ci.yml',
      'company-guards.yml',
      'merge-group-proof-shadow.yml',
      'pr-size-guard.yml',
      'pr-targets-main.yml',
      'private-data-guard.yml',
    ]);
    const shadowSource = readFileSync(
      resolve(REPO_ROOT, '.github/workflows/merge-group-proof-shadow.yml'),
      'utf8'
    );
    const shadow =
      /** @type {{permissions: Record<string, string>, jobs: Record<string, {permissions: Record<string, string>}>}} */ (
        load(shadowSource)
      );
    expect(shadow.permissions).toEqual({ actions: 'read', contents: 'read' });
    expect(Object.keys(shadow.jobs)).toEqual(['merge-group-proof-shadow']);
    expect(shadow.jobs['merge-group-proof-shadow'].permissions).toEqual(
      shadow.permissions
    );
    expect(shadowSource).toContain(
      'ref: ${{ github.event.merge_group.base_sha }}'
    );
    expect(shadowSource).toContain('persist-credentials: false');
    expect(shadowSource).not.toMatch(/secrets\.[A-Z0-9_]+|secrets:\s*inherit/);
    const privateGuardSource = readFileSync(
      resolve(REPO_ROOT, '.github/workflows/private-data-guard.yml'),
      'utf8'
    );
    const privateGuard =
      /** @type {{ permissions: Record<string, string>, jobs: Record<string, { permissions: Record<string, string>, uses: string, secrets?: unknown }> }} */ (
        load(privateGuardSource)
      );
    expect(privateGuard.permissions).toEqual({});
    expect(Object.keys(privateGuard.jobs)).toEqual(['guard']);
    expect(privateGuard.jobs.guard.permissions).toEqual({ contents: 'read' });
    expect(privateGuard.jobs.guard.uses).toBe(
      'JovieInc/ci/.github/workflows/private-data-guard.yml@ca42e4bb091856eaa9076d66308a9e26e08cdccd'
    );
    expect(privateGuardSource).not.toMatch(
      /secrets\.[A-Z0-9_]+|secrets:\s*inherit/
    );
    expect(privateGuard.jobs.guard.secrets).toBeUndefined();
    const fleet = readFileSync(
      resolve(REPO_ROOT, '.github/workflows/pr-fleet-rules.yml'),
      'utf8'
    );
    expect(fleet).not.toContain('secrets.');
    expect(fleet).not.toMatch(/: write/);
    expect(getJobBlock(SIZE_GUARD_WORKFLOW, 'merge-group-fork')).not.toContain(
      'secrets.'
    );
    expect(getJobBlock(SIZE_GUARD_WORKFLOW, 'merge-group-size')).not.toContain(
      'secrets.'
    );
    expect(FORK_GATE_WORKFLOW).toContain(
      'The merge-group "Fork PR Gate" context is produced by PR Size Guard'
    );
    expect(SIZE_GUARD_WORKFLOW).toContain(
      'Active native-queue required-context producer'
    );
  });

  it('keeps workflow execution posture reporting post-merge and advisory', () => {
    const workflowHeader = SECURITY_WORKFLOW.slice(
      0,
      SECURITY_WORKFLOW.indexOf('\njobs:')
    );
    const posture = getJobBlock(
      SECURITY_WORKFLOW,
      'workflow-execution-posture'
    );

    expect(workflowHeader).not.toMatch(/^  pull_request:\s*$/m);
    expect(workflowHeader).not.toMatch(/^  merge_group:\s*$/m);
    expect(posture).toContain('continue-on-error: true');
    expect(posture).toContain('contents: read');
    expect(posture).toContain('persist-credentials: false');
    expect(posture).toContain(
      'node scripts/security/audit-workflow-execution.mjs'
    );
    expect(posture).not.toContain('secrets.');
  });

  it('reserves each exact required context for its active event producer', () => {
    const mergeReady = getJobBlock(CI_WORKFLOW, 'ci-merge-group-ready');
    const sourceReady = getJobBlock(CI_WORKFLOW, 'ci-pr-ready');
    expect(mergeReady).toContain(
      "name: ${{ github.event_name == 'merge_group' && 'PR Ready' || 'PR Ready (merge-group inactive)' }}"
    );
    expect(sourceReady).toContain(
      "name: ${{ github.event_name == 'pull_request' && 'PR Ready' || 'PR Ready (source inactive)' }}"
    );
    expect(CI_WORKFLOW).not.toMatch(/^ {4}name: PR Ready\s*$/m);

    const mergeSize = getJobBlock(SIZE_GUARD_WORKFLOW, 'merge-group-size');
    const sourceSize = getJobBlock(SIZE_GUARD_WORKFLOW, 'size');
    expect(mergeSize).toContain("'PR Size Guard (merge-group inactive)'");
    expect(sourceSize).toContain("'PR Size Guard (source inactive)'");
    expect(SIZE_GUARD_WORKFLOW).not.toMatch(/^ {4}name: PR Size Guard\s*$/m);

    const mergeFork = getJobBlock(SIZE_GUARD_WORKFLOW, 'merge-group-fork');
    expect(mergeFork).toContain("'Fork PR Gate (merge-group inactive)'");
    expect(getJobBlock(FORK_GATE_WORKFLOW, 'dependabot-gate')).toContain(
      'name: Fork PR Gate Dependabot Controller'
    );
    expect(getJobBlock(FORK_GATE_WORKFLOW, 'fork-gate')).toContain(
      'name: Fork PR Gate Controller'
    );
    expect(FORK_GATE_WORKFLOW).not.toMatch(/^ {4}name: Fork PR Gate\s*$/m);
    expect(FORK_GATE_WORKFLOW.match(/-f context="Fork PR Gate"/g)).toHaveLength(
      3
    );
  });
});

describe('merge-group supersede one-shot', () => {
  const PR = '20546';
  const sha = digit => digit.repeat(40);
  const branch = (pr, digit) => `gh-readonly-queue/main/pr-${pr}-${sha(digit)}`;
  const OWN_ID = 900;
  const OWN = branch(PR, '9');
  const realGh = resolveRealGh();
  const job =
    /** @type {{ jobs: Record<string, { if: string, 'timeout-minutes': number, permissions: Record<string, string>, steps: { id?: string, uses?: string, 'continue-on-error'?: boolean, run?: string, with?: Record<string, string> }[] }> }} */ (
      load(CI_WORKFLOW)
    ).jobs['ci-merge-group-supersede'];
  const run = (id, headBranch, status = 'in_progress') => ({
    id,
    status,
    head_branch: headBranch,
    head_sha: headBranch.slice(-40),
  });
  const RUNS = [
    run(OWN_ID, OWN),
    run(950, branch(PR, '8')), // newer than this run: never ours to cancel
    run(800, branch(PR, '1')), // superseded, ref gone: cancel
    run(801, branch(PR, '2'), 'queued'), // superseded, ref gone: cancel
    run(802, branch(PR, '3')), // older but its ref is still live: keep
    run(803, branch(PR, '4'), 'completed'), // already finished: keep
    run(804, OWN), // same queue SHA as this run: keep
    run(805, branch('20547', '5')), // a different PR: keep
    run(806, branch(`${PR}1`, '6')), // PR number prefix collision: keep
  ];

  /**
   * @param {{ queueRef?: string, readToken?: string, list?: { status?: number, body: unknown }, liveRefs?: string[] | null }} [opts]
   */
  async function runSupersede({
    queueRef = `refs/heads/${OWN}`,
    readToken = 'app-read-token',
    list = { body: { workflow_runs: RUNS } },
    liveRefs = [OWN, branch(PR, '3')],
  } = {}) {
    const root = mkdtempSync(join(tmpdir(), 'mg-supersede-'));
    try {
      const bin = join(root, 'bin');
      mkdirSync(bin);
      // The read token must reach git only as config env, never in argv.
      writeFileSync(
        join(bin, 'git'),
        `#!/bin/bash
printf '%s\\n' "$*" >> "${root}/git.log"
[[ "$GIT_CONFIG_VALUE_0" == "AUTHORIZATION: basic "* ]] || exit 9
${
  liveRefs === null
    ? 'exit 128'
    : `printf '%s' '${liveRefs.map(ref => `${sha('f')}\trefs/heads/${ref}\n`).join('')}'`
}
`,
        { mode: 0o755 }
      );
      const proof = await runWithRealGh({
        script: /** @type {string} */ (job.steps[1].run),
        env: {
          PATH: `${bin}${delimiter}${process.env.PATH}`,
          READ_TOKEN: readToken,
          CANCEL_TOKEN: 'github-token',
          QUEUE_REF: queueRef,
          HEAD_SHA: OWN.slice(-40),
          REPOSITORY: 'JovieInc/Jovie',
          RUN_ID: String(OWN_ID),
          WORKFLOW_REF: `JovieInc/Jovie/.github/workflows/ci.yml@${queueRef}`,
          GIT_SERVER: 'https://github.com',
        },
        route: path => {
          if (path.startsWith('repos/JovieInc/Jovie/actions/workflows/')) {
            return list;
          }
          if (
            /^repos\/JovieInc\/Jovie\/actions\/runs\/\d+\/cancel$/.test(path)
          ) {
            return { status: 202, body: {} };
          }
          return null;
        },
      });
      let git = '';
      try {
        git = readFileSync(join(root, 'git.log'), 'utf8');
      } catch {}
      return { ...proof, git };
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }

  const LIST =
    'GET repos/JovieInc/Jovie/actions/workflows/ci.yml/runs?event=merge_group&per_page=100';

  it('is a seconds-long one-shot that gates nothing and never polls', () => {
    expect(job.if).toContain("github.event_name == 'merge_group'");
    expect(job['timeout-minutes']).toBeLessThanOrEqual(3);
    expect(job.permissions).toEqual({ actions: 'write' });
    const [mint, cancel] = job.steps;
    expect(mint.uses).toMatch(
      /^actions\/create-github-app-token@[0-9a-f]{40}$/
    );
    expect(mint['continue-on-error']).toBe(true);
    expect(mint.with?.['permission-actions']).toBe('read');
    expect(cancel.run).not.toMatch(/\bsleep\b|\bwhile\s+(true|\(\()|\buntil\b/);
    const { jobs } =
      /** @type {{ jobs: Record<string, { needs?: string | string[] }> }} */ (
        load(CI_WORKFLOW)
      );
    expect(jobs['ci-merge-group-watchdog']).toBeUndefined();
    for (const [id, other] of Object.entries(jobs)) {
      const needs = [other.needs ?? []].flat();
      expect(needs, id).not.toContain('ci-merge-group-supersede');
    }
  });

  it.skipIf(!realGh)(
    'cancels only older unfinished runs of the same PR whose queue ref is gone',
    async () => {
      const r = await runSupersede();
      expect(r.code, r.stderr).toBe(0);
      expect(r.requests).toEqual([
        LIST,
        'POST repos/JovieInc/Jovie/actions/runs/800/cancel',
        'POST repos/JovieInc/Jovie/actions/runs/801/cancel',
      ]);
      expect(r.stdout).toContain('Run 802 keeps running');
      expect(r.git).toBe(
        `ls-remote https://github.com/JovieInc/Jovie refs/heads/gh-readonly-queue/main/pr-${PR}-*\n`
      );
      expect(r.git).not.toContain('app-read-token');
    },
    30_000
  );

  it.skipIf(!realGh)(
    'never cancels and exits 0 when a read fails or no read token exists',
    async () => {
      const listFails = await runSupersede({
        list: { status: 500, body: { message: 'boom' } },
      });
      expect(listFails.code).toBe(0);
      expect(listFails.requests).toEqual([LIST]);
      expect(listFails.stdout).toContain('Could not list merge_group runs');
      expect(listFails.git).toBe('');

      const refsFail = await runSupersede({ liveRefs: null });
      expect(refsFail.code).toBe(0);
      expect(refsFail.requests).toEqual([LIST]);
      expect(refsFail.stdout).toContain('Could not list queue refs');

      const noToken = await runSupersede({ readToken: '' });
      expect(noToken.code).toBe(0);
      expect(noToken.requests).toEqual([]);

      const notQueue = await runSupersede({ queueRef: 'refs/heads/main' });
      expect(notQueue.code).toBe(0);
      expect(notQueue.requests).toEqual([]);
      expect(notQueue.git).toBe('');
    },
    60_000
  );
});

describe('PR Size Guard merge-base comparison', () => {
  const tempRoots = [];

  afterEach(() => {
    for (const root of tempRoots.splice(0)) {
      rmSync(root, { recursive: true, force: true });
    }
  });

  function git(cwd, args) {
    const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
    expect(result.status, result.stderr || result.stdout).toBe(0);
    return result.stdout.trim();
  }

  function commitFile(cwd, path, contents, message) {
    const absolutePath = join(cwd, path);
    mkdirSync(dirname(absolutePath), { recursive: true });
    writeFileSync(absolutePath, contents);
    git(cwd, ['add', path]);
    git(cwd, ['commit', '-q', '-m', message]);
    return git(cwd, ['rev-parse', 'HEAD']);
  }

  it('compares the exact PR head with its ancestor, excluding main-only controller and screenshot changes', () => {
    const root = mkdtempSync(join(tmpdir(), 'jovie-size-merge-base-'));
    tempRoots.push(root);
    const origin = join(root, 'origin.git');
    const seed = join(root, 'seed');
    const work = join(root, 'work');
    git(root, ['init', '--bare', '-q', origin]);
    git(root, ['init', '-q', '-b', 'main', seed]);
    git(seed, ['config', 'user.name', 'Size Guard Test']);
    git(seed, ['config', 'user.email', 'size-guard@example.invalid']);
    git(seed, ['config', 'commit.gpgsign', 'false']);
    git(seed, ['remote', 'add', 'origin', origin]);
    const ancestor = commitFile(seed, 'README.md', 'root\n', 'root');
    git(seed, ['switch', '-q', '-c', 'pr']);
    const head = commitFile(
      seed,
      'apps/web/certification.test.ts',
      'export const certified = true;\n',
      'PR certification change'
    );
    git(seed, ['push', '-q', 'origin', 'pr']);
    git(seed, ['switch', '-q', 'main']);
    commitFile(
      seed,
      '.github/workflows/agent-pipeline.yml',
      'name: Main-only controller\n',
      'main-only controller'
    );
    const eventBase = commitFile(
      seed,
      'apps/web/lib/screenshots/main-only.ts',
      'export const screenshot = true;\n',
      'main-only screenshot change'
    );
    git(seed, ['push', '-q', 'origin', 'main']);
    git(root, ['clone', '-q', '--branch', 'pr', `file://${origin}`, work]);
    expect(git(work, ['rev-parse', '--is-shallow-repository'])).toBe('false');

    const sourceSizeGuard = getJobBlock(SIZE_GUARD_WORKFLOW, 'size');
    const mergeBaseScript = getStepRunScript(
      sourceSizeGuard,
      'Resolve exact PR merge base'
    );
    const mergeBaseOutput = join(root, 'merge-base-output');
    const env = {
      ...process.env,
      PR_BASE_REF: 'main',
      PR_HEAD_SHA: head,
      GITHUB_OUTPUT: mergeBaseOutput,
    };
    const resolved = spawnSync(
      'bash',
      ['-e', '-o', 'pipefail', '-c', mergeBaseScript],
      {
        cwd: work,
        encoding: 'utf8',
        env,
      }
    );
    expect(resolved.status, resolved.stderr || resolved.stdout).toBe(0);
    expect(readFileSync(mergeBaseOutput, 'utf8')).toBe(
      `base_tip=${eventBase}\nsha=${ancestor}\n`
    );

    const shallowWork = join(root, 'shallow-work');
    git(root, [
      'clone',
      '-q',
      '--depth=1',
      '--branch',
      'pr',
      `file://${origin}`,
      shallowWork,
    ]);
    expect(git(shallowWork, ['rev-parse', '--is-shallow-repository'])).toBe(
      'true'
    );
    const shallow = spawnSync(
      'bash',
      ['-e', '-o', 'pipefail', '-c', mergeBaseScript],
      {
        cwd: shallowWork,
        encoding: 'utf8',
        env: { ...env, GITHUB_OUTPUT: join(root, 'shallow-output') },
      }
    );
    expect(shallow.status).not.toBe(0);
    expect(existsSync(join(root, 'shallow-output'))).toBe(false);
    expect(
      git(work, ['diff', '--name-only', ancestor, 'HEAD']).split('\n')
    ).toEqual(['apps/web/certification.test.ts']);
    expect(git(work, ['diff', '--name-only', eventBase, 'HEAD'])).toContain(
      '.github/workflows/agent-pipeline.yml'
    );

    const screenshotOutput = join(root, 'screenshot-output');
    const screenshotScript = getStepRunScript(
      sourceSizeGuard,
      'Detect screenshot integrity changes'
    );
    const screenshot = spawnSync(
      'bash',
      ['-e', '-o', 'pipefail', '-c', screenshotScript],
      {
        cwd: work,
        encoding: 'utf8',
        env: {
          ...env,
          PR_DIFF_BASE: ancestor,
          GITHUB_OUTPUT: screenshotOutput,
        },
      }
    );
    expect(screenshot.status, screenshot.stderr || screenshot.stdout).toBe(0);
    expect(readFileSync(screenshotOutput, 'utf8')).toBe('required=false\n');

    writeFileSync(screenshotOutput, '');
    const invalidScreenshotBase = spawnSync(
      'bash',
      ['-e', '-o', 'pipefail', '-c', screenshotScript],
      {
        cwd: work,
        encoding: 'utf8',
        env: {
          ...env,
          PR_DIFF_BASE: 'f'.repeat(40),
          GITHUB_OUTPUT: screenshotOutput,
        },
      }
    );
    expect(invalidScreenshotBase.status).not.toBe(0);
    expect(readFileSync(screenshotOutput, 'utf8')).toBe('');

    for (const badEnv of [
      { PR_BASE_REF: 'main;true' },
      { PR_BASE_REF: 'no-such-base' },
      { PR_HEAD_SHA: ancestor },
    ]) {
      writeFileSync(mergeBaseOutput, '');
      const rejected = spawnSync(
        'bash',
        ['-e', '-o', 'pipefail', '-c', mergeBaseScript],
        {
          cwd: work,
          encoding: 'utf8',
          env: { ...env, ...badEnv },
        }
      );
      expect(rejected.status).not.toBe(0);
      expect(readFileSync(mergeBaseOutput, 'utf8')).toBe('');
    }
  });
});

describe('resolveMergeGroupPathDiff coalesced heads (JOV-4905)', () => {
  const tempRoots = [];

  afterEach(() => {
    for (const root of tempRoots.splice(0)) {
      rmSync(root, { recursive: true, force: true });
    }
  });

  function git(cwd, args) {
    const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
    if (result.status !== 0) {
      throw new Error(
        `git ${args.join(' ')} failed: ${result.stderr || result.stdout}`
      );
    }
    return result.stdout.trim();
  }

  function writeAndCommit(cwd, relativePath, contents, message) {
    const absolutePath = join(cwd, relativePath);
    mkdirSync(join(absolutePath, '..'), { recursive: true });
    writeFileSync(absolutePath, contents);
    git(cwd, ['add', relativePath]);
    git(cwd, ['commit', '-q', '-m', message]);
    return git(cwd, ['rev-parse', 'HEAD']);
  }

  function createFixture() {
    const root = mkdtempSync(join(tmpdir(), 'jovie-path-diff-'));
    tempRoots.push(root);
    const origin = join(root, 'origin.git');
    const seed = join(root, 'seed');
    git(root, ['init', '--bare', '-q', origin]);
    git(root, ['init', '-q', '-b', 'main', seed]);
    git(seed, ['config', 'user.name', 'Path Diff Test']);
    git(seed, ['config', 'user.email', 'path-diff@example.invalid']);
    git(seed, ['config', 'commit.gpgsign', 'false']);
    git(seed, ['remote', 'add', 'origin', origin]);
    const rootSha = writeAndCommit(seed, 'README.md', 'root\n', 'root');
    return { root, origin, seed, rootSha };
  }

  it('uses the event-base three-dot range when it has files', () => {
    const { seed, rootSha } = createFixture();
    git(seed, ['switch', '-q', '-c', 'feature']);
    const headSha = writeAndCommit(
      seed,
      'apps/web/product.ts',
      'export const ready = true;\n',
      'add product'
    );

    const result = resolveMergeGroupPathDiff({
      git: createGitRunner(seed),
      eventBaseSha: rootSha,
      eventHeadSha: headSha,
      fetchLiveMain: false,
    });

    expect(result).toMatchObject({
      source: 'event_base',
      isNoop: false,
      files: ['apps/web/product.ts'],
      baseSha: rootSha,
      headSha,
    });
  });

  it('widens a stacked head to the entries ahead of it (HEADGREEN, #23600)', () => {
    const { seed, rootSha } = createFixture();
    git(seed, ['update-ref', 'refs/remotes/origin/main', rootSha]);
    git(seed, ['switch', '-q', '-c', 'queue']);
    const entryAhead = writeAndCommit(
      seed,
      'apps/web/components/site/MarketingFooter.tsx',
      'export const footer = 1;\n',
      'entry ahead'
    );
    const headSha = writeAndCommit(
      seed,
      'docs/ci/memo.md',
      'docs only\n',
      'docs-only head'
    );

    const result = resolveMergeGroupPathDiff({
      git: createGitRunner(seed),
      eventBaseSha: entryAhead,
      eventHeadSha: headSha,
      fetchLiveMain: false,
    });

    expect(result).toMatchObject({
      source: 'live_main_merge_base',
      isNoop: false,
      baseSha: rootSha,
      files: [
        'apps/web/components/site/MarketingFooter.tsx',
        'docs/ci/memo.md',
      ],
    });
  });

  it('recomputes against live main when the event-base range is empty', () => {
    const { origin, seed, rootSha } = createFixture();
    git(seed, ['switch', '-q', '-c', 'feature']);
    writeAndCommit(
      seed,
      'apps/web/product.ts',
      'export const ready = true;\n',
      'add product'
    );
    writeAndCommit(
      seed,
      'apps/web/product.ts',
      'export const ready = "still";\n',
      'coalesce product once'
    );
    const headSha = writeAndCommit(
      seed,
      'apps/web/product.ts',
      'export const ready = "exact";\n',
      'coalesce product twice'
    );
    expect(
      Number(git(seed, ['rev-list', '--count', `${rootSha}..${headSha}`]))
    ).toBeGreaterThan(2);
    git(seed, ['push', '-q', 'origin', `${rootSha}:refs/heads/main`]);
    git(seed, ['push', '-q', 'origin', `${headSha}:refs/heads/feature`]);

    const work = join(seed, '..', 'work');
    git(seed, [
      'clone',
      '-q',
      '--branch',
      'feature',
      '--single-branch',
      origin,
      work,
    ]);
    git(work, ['config', 'user.name', 'Path Diff Test']);
    git(work, ['config', 'user.email', 'path-diff@example.invalid']);
    git(work, ['config', 'commit.gpgsign', 'false']);

    const result = resolveMergeGroupPathDiff({
      git: createGitRunner(work),
      eventBaseSha: headSha,
      eventHeadSha: headSha,
      fetchLiveMain: true,
    });

    expect(result).toMatchObject({
      source: 'live_main_merge_base',
      isNoop: false,
      files: ['apps/web/product.ts'],
      baseSha: rootSha,
      headSha,
    });
    expect(formatMetaEnv(result)).toContain(`PATH_DIFF_BASE_SHA=${rootSha}`);
    expect(formatMetaEnv(result)).toContain(`PATH_DIFF_HEAD_SHA=${headSha}`);

    const calls = [];
    runMergeGroupStorybookCertification({
      eventName: 'merge_group',
      baseSha: result.baseSha,
      repoRoot: work,
      spawn: (command, args, options) => {
        calls.push({ command, args });
        return command === 'pnpm'
          ? { status: 0 }
          : spawnSync(command, args, options);
      },
    });
    const gateCall = calls.find(call => call.command === 'pnpm');
    expect(gateCall?.args).toContain(`--diff-base=${rootSha}`);
    expect(gateCall?.args).not.toContain(`--diff-base=${headSha}`);
  });

  it('treats a valid empty live-main range as a typed no-op', () => {
    const { seed, rootSha } = createFixture();
    git(seed, ['push', '-q', 'origin', 'HEAD:refs/heads/main']);

    const result = resolveMergeGroupPathDiff({
      git: createGitRunner(seed),
      eventBaseSha: rootSha,
      eventHeadSha: rootSha,
      fetchLiveMain: true,
    });

    expect(result.isNoop).toBe(true);
    expect(result.source).toBe('noop');
    expect(result.files).toEqual([]);
    expect(result.headSha).toBe(rootSha);
  });

  it('falls back to live main when the event base is missing from the local graph', () => {
    const { seed, rootSha } = createFixture();
    git(seed, ['switch', '-q', '-c', 'feature']);
    const headSha = writeAndCommit(
      seed,
      'apps/web/product.ts',
      'export const ready = true;\n',
      'add product'
    );
    git(seed, ['push', '-q', 'origin', `${rootSha}:refs/heads/main`]);
    git(seed, ['push', '-q', 'origin', `${headSha}:refs/heads/feature`]);
    const missingBase = 'cd'.repeat(20);

    const result = resolveMergeGroupPathDiff({
      git: createGitRunner(seed),
      eventBaseSha: missingBase,
      eventHeadSha: headSha,
      fetchLiveMain: true,
    });

    expect(result).toMatchObject({
      source: 'live_main_merge_base',
      isNoop: false,
      files: ['apps/web/product.ts'],
      headSha,
    });
  });

  it('does not hard-fail when live main cannot be fetched after an empty event diff', () => {
    const { seed, rootSha } = createFixture();
    git(seed, ['remote', 'remove', 'origin']);

    const result = resolveMergeGroupPathDiff({
      git: createGitRunner(seed),
      eventBaseSha: rootSha,
      eventHeadSha: rootSha,
      fetchLiveMain: true,
    });

    expect(result.isNoop).toBe(true);
    expect(result.source).toBe('noop');
    expect(result.files).toEqual([]);
    expect(result.notice).toMatch(/Live refs\/heads\/main was unavailable/);
  });

  it('fails closed when the merge_group head is not a valid tree', () => {
    const { seed, rootSha } = createFixture();
    const missingHead = 'ab'.repeat(20);

    expect(() =>
      resolveMergeGroupPathDiff({
        git: createGitRunner(seed),
        eventBaseSha: rootSha,
        eventHeadSha: missingHead,
        fetchLiveMain: false,
      })
    ).toThrow(/is not a valid tree/);
  });
});

// Real 40+ commit fixtures need more than 5s under load.
describe('Storybook Surface Matrix shallow diff-base history', {
  timeout: 30_000,
}, () => {
  const tempRoots = [];

  afterEach(() => {
    for (const root of tempRoots.splice(0)) {
      rmSync(root, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 100,
      });
    }
  });

  function git(cwd, args, options = {}) {
    const result = spawnSync('git', args, {
      cwd,
      encoding: 'utf8',
      ...options,
    });
    expect(result.status, result.stderr || result.stdout).toBe(0);
    return result.stdout.trim();
  }

  /**
   * Origin main: root, 40 queue-sized commits, then a head that changes a
   * component. A sibling branch carries commits that must never be fetched.
   */
  function createFixture() {
    const root = mkdtempSync(join(tmpdir(), 'jovie-storybook-shallow-base-'));
    tempRoots.push(root);
    const origin = join(root, 'origin.git');
    const seed = join(root, 'seed');
    const work = join(root, 'work');
    git(root, ['init', '--bare', '-q', origin]);
    // GitHub serves any reachable SHA; mirror that for the file:// remote.
    git(origin, ['config', 'uploadpack.allowReachableSHA1InWant', 'true']);
    git(root, ['init', '-q', '-b', 'main', seed]);
    git(seed, ['config', 'user.name', 'Storybook Shallow Test']);
    git(seed, ['config', 'user.email', 'storybook-shallow@example.invalid']);
    git(seed, ['config', 'commit.gpgsign', 'false']);
    git(seed, ['remote', 'add', 'origin', origin]);

    const commits = git(seed, ['fast-import', '--quiet', '--done'], {
      input: storybookShallowHistoryInput(),
    }).split('\n');
    expect(commits).toHaveLength(43);
    expect(new Set(commits).size).toBe(43);
    expect(commits.every(sha => /^[0-9a-f]{40}$/u.test(sha))).toBe(true);
    const shas = commits.slice(0, 41);
    const [sibling, head] = commits.slice(41);
    // fast-import updates objects and refs; retain the original clean seed tree.
    git(seed, ['reset', '--hard', '-q', 'main']);
    git(seed, ['push', '-q', 'origin', 'sibling']);
    git(seed, ['push', '-q', 'origin', 'main']);
    git(root, [
      'clone',
      '-q',
      '--depth=1',
      '--no-tags',
      '--branch',
      'main',
      `file://${origin}`,
      work,
    ]);
    // Each `git fetch` otherwise spawns a detached `git maintenance run
    // --auto` that can still be writing .git/objects when afterEach removes
    // the fixture (ENOTEMPTY in merge-group Structural Contract).
    git(work, ['config', 'maintenance.auto', 'false']);
    git(work, ['config', 'gc.auto', '0']);
    expect(git(work, ['rev-parse', '--is-shallow-repository'])).toBe('true');
    expect(git(work, ['rev-parse', 'HEAD'])).toBe(head);
    return { work, shas, sibling, head };
  }

  function realGit(fetches) {
    return (command, args, options = {}) => {
      if (command !== 'git') return { status: 0 };
      if (args[0] === 'fetch') fetches.push(args);
      // Keep fixture fetch progress out of the test reporter.
      return spawnSync(command, args, {
        ...options,
        encoding: 'utf8',
        stdio: 'pipe',
      });
    };
  }

  function changedSince(work, base) {
    // Exact command component-ship-gate uses for its diff.
    return git(work, [
      'diff',
      '--diff-filter=ACMR',
      '--name-only',
      `${base}...HEAD`,
    ])
      .split('\n')
      .filter(Boolean)
      .sort();
  }

  it('deepens only HEAD ancestry until a near queue base is reachable', () => {
    const { work, shas, sibling, head } = createFixture();
    const base = shas[38];
    const fetches = [];

    const result = ensureBaseHistory({
      baseSha: base,
      repoRoot: work,
      spawn: realGit(fetches),
    });

    expect(result).toEqual({
      deepened: true,
      fetches: [
        [
          'fetch',
          '--no-tags',
          '--no-recurse-submodules',
          `--depth=${SHALLOW_DEEPEN_DEPTHS[0]}`,
          'origin',
          head,
        ],
      ],
    });
    expect(fetches).toHaveLength(1);
    git(work, ['merge-base', '--is-ancestor', base, 'HEAD']);
    expect(git(work, ['merge-base', base, 'HEAD'])).toBe(base);
    expect(changedSince(work, base)).toEqual([
      'apps/web/components/Button.tsx',
      'queue/entry-39.txt',
      'queue/entry-40.txt',
    ]);
    // Other branches are never fetched.
    expect(
      spawnSync('git', ['cat-file', '-e', `${sibling}^{commit}`], {
        cwd: work,
      }).status
    ).not.toBe(0);
    expect(git(work, ['rev-parse', '--is-shallow-repository'])).toBe('true');
  });

  it('keeps deepening for an older coalesced-head base and diffs exactly', () => {
    const { work, shas, head } = createFixture();
    const base = shas[5];
    const fetches = [];

    const result = ensureBaseHistory({
      baseSha: base,
      repoRoot: work,
      spawn: realGit(fetches),
    });

    expect(result.deepened).toBe(true);
    expect(fetches.map(args => args[3])).toEqual(
      SHALLOW_DEEPEN_DEPTHS.map(depth => `--depth=${depth}`)
    );
    expect(fetches.every(args => args.at(-1) === head)).toBe(true);
    expect(git(work, ['merge-base', base, 'HEAD'])).toBe(base);
    expect(changedSince(work, base)).toEqual(
      [
        'apps/web/components/Button.tsx',
        ...Array.from(
          { length: 35 },
          (_, index) => `queue/entry-${index + 6}.txt`
        ),
      ].sort()
    );
  });

  it('runs the merge-group certification against the exact base from a depth-1 checkout', () => {
    const { work, shas } = createFixture();
    const base = shas[40];
    const fetches = [];
    const gateCalls = [];
    const spawn = (command, args, options) => {
      if (command === 'pnpm') {
        gateCalls.push(args);
        return { status: 0 };
      }
      return realGit(fetches)(command, args, options);
    };

    const result = runMergeGroupStorybookCertification({
      eventName: 'merge_group',
      baseSha: base,
      repoRoot: work,
      storybookUrl: 'http://localhost:6006',
      spawn,
    });

    expect(result.skipped).toBe(false);
    expect(fetches).toHaveLength(1);
    expect(gateCalls).toEqual([
      [
        'component-ship-gate',
        `--diff-base=${base}`,
        '--skip-quality',
        '--skip-ratchet',
        '--skip-rendered-cert',
        '--skip-live-storybook',
        '--storybook-url=http://localhost:6006',
      ],
    ]);
    expect(changedSince(work, base)).toEqual([
      'apps/web/components/Button.tsx',
    ]);
  });

  it('fails closed after a full unshallow when the base is not an ancestor of HEAD', () => {
    const { work, sibling } = createFixture();
    const fetches = [];
    const gateCalls = [];
    const spawn = (command, args, options) => {
      if (command === 'pnpm') {
        gateCalls.push(args);
        return { status: 0 };
      }
      return realGit(fetches)(command, args, options);
    };

    expect(() =>
      runMergeGroupStorybookCertification({
        eventName: 'merge_group',
        baseSha: sibling,
        repoRoot: work,
        spawn,
      })
    ).toThrow(/base is unavailable/);
    // The 42-commit fixture is complete after the bounded 256 fetch, so no
    // redundant --unshallow is attempted.
    expect(fetches.map(args => args[3])).toEqual(
      SHALLOW_DEEPEN_DEPTHS.map(depth => `--depth=${depth}`)
    );
    expect(git(work, ['rev-parse', '--is-shallow-repository'])).toBe('false');
    expect(gateCalls).toEqual([]);
  });

  it('falls back to a full unshallow of HEAD when bounded depths miss the base', () => {
    const { work, shas } = createFixture();
    const fetches = [];

    expect(
      ensureBaseHistory({
        baseSha: shas[1],
        repoRoot: work,
        spawn: realGit(fetches),
        depths: [2, 4],
      })
    ).toMatchObject({ deepened: true });
    expect(fetches.map(args => args[3])).toEqual([
      '--depth=2',
      '--depth=4',
      '--unshallow',
    ]);
    expect(git(work, ['rev-parse', '--is-shallow-repository'])).toBe('false');
    git(work, ['merge-base', '--is-ancestor', shas[1], 'HEAD']);

    // A non-ancestor stays unreachable even after the full unshallow.
    const other = createFixture();
    const otherFetches = [];
    ensureBaseHistory({
      baseSha: other.sibling,
      repoRoot: other.work,
      spawn: realGit(otherFetches),
      depths: [2],
    });
    expect(otherFetches.map(args => args[3])).toEqual([
      '--depth=2',
      '--unshallow',
    ]);
    expect(
      spawnSync('git', ['merge-base', '--is-ancestor', other.sibling, 'HEAD'], {
        cwd: other.work,
      }).status
    ).not.toBe(0);
  });

  it('never fetches for a full-history checkout and fails closed on a failed fetch', () => {
    const { work, shas } = createFixture();
    git(work, ['fetch', '-q', '--unshallow', 'origin', 'main']);
    const fetches = [];
    expect(
      ensureBaseHistory({
        baseSha: shas[1],
        repoRoot: work,
        spawn: realGit(fetches),
      })
    ).toEqual({ deepened: false, fetches: [] });
    expect(fetches).toEqual([]);

    const shallow = createFixture();
    expect(() =>
      ensureBaseHistory({
        baseSha: shallow.shas[1],
        repoRoot: shallow.work,
        remote: 'missing-remote',
        spawn: realGit([]),
      })
    ).toThrow(/could not fetch history \(--depth=16\)/);
  });
});

describe('merge-group Playwright artifact guard', () => {
  it('lets every guarded layout and Storybook Playwright step keep error-context.md', () => {
    // A test that fails once and passes on retry leaves error-context.md; the
    // guard must scan it (redacted) instead of failing the passed step.
    const guardedSteps = CI_WORKFLOW.split(/\n {6}- name: /u).filter(step =>
      /^(Run deterministic layout behavior guard|Run surface elevation matrix \(Storybook\))/u.test(
        step
      )
    );
    // Combined-head layout + Storybook, and the manual layout guard job.
    expect(guardedSteps).toHaveLength(3);
    for (const step of guardedSteps) {
      expect(step).toContain('guard-playwright-artifacts.mjs" --run --');
      expect(step).toMatch(/PLAYWRIGHT_ARTIFACT_ALLOW_MARKDOWN: 'true'/u);
    }
  });
});

describe('merge-queue green enroll scan window and failure hold', () => {
  const ENROLL = readFileSync(
    resolve(REPO_ROOT, '.github/workflows/merge-queue-green-enroll.yml'),
    'utf8'
  );

  it('pages through every open PR instead of one oldest-first window', () => {
    expect(ENROLL).toContain('github.paginate(github.rest.pulls.list');
    expect(ENROLL).toContain(
      'github.paginate(github.rest.repos.listPullRequestsAssociatedWithCommit'
    );
    expect(ENROLL).not.toContain(
      'github.rest.commits.listPullRequestsAssociatedWithCommit'
    );
    expect(ENROLL).toContain("state: 'open', base: 'main', per_page: 100");
    expect(ENROLL).toContain('pullRequest(number: $number)');
    expect(ENROLL).not.toContain('pullRequests(');
    expect(ENROLL).not.toMatch(/direction:\s*ASC/);
  });

  it('persists the exact-head failure before any bounded re-enrollment', () => {
    expect(ENROLL).toContain('workflow_run:');
    expect(ENROLL).toContain(
      'github.event.workflow_run.workflow_id == 178737329'
    );
    expect(ENROLL).toContain(
      "github.event.workflow_run.event == 'merge_group'"
    );
    expect(ENROLL).toContain(
      'node scripts/merge-group-failure-hold.mjs --event-path "$GITHUB_EVENT_PATH"'
    );
    expect(ENROLL).toContain('failurePolicy.revisionFailureDisposition({');
    expect(ENROLL).toContain("failure.action === 'block'");
    expect(ENROLL).toContain("failure.action === 'retry-once'");
    expect(ENROLL).toContain(
      "(removedUnchangedHead && failure.action !== 'retry-once'"
    );
    expect(ENROLL).toContain(
      "failure.reason !== 'owner-hold-release' && !releasedAfterManualRemoval"
    );
    // Only a manual removal with a later blocking-label release, and no
    // revision failure hold, may re-enroll an unchanged removed head.
    expect(ENROLL).toContain("removalReason === 'manual'");
    expect(ENROLL).toContain("failure.action === 'allow' &&");
    // 2026-10-29 ejection re-enroll: a non-human removal with no revision
    // failure hold is re-admitted (bounded); a failure hold still blocks first
    // and admission never runs from a cron (JOV-INV-042).
    expect(ENROLL).toContain("failureBeforeReenroll === 'allow'");
    expect(ENROLL).toContain("reason: 'ejection-reenroll'");
    expect(ENROLL).toContain('automaticRemovalsOnHead < REENROLL_MAX_REMOVALS');
    expect(ENROLL).toContain('actor { __typename login }');
    expect(ENROLL).toContain('failurePolicy.countAutomaticQueueRemovals(');
    expect(ENROLL).toContain('failurePolicy.isAutomaticQueueRemoval(');
    expect(ENROLL).toContain('failurePolicy.automaticEjectionReenrollment(');
    expect(ENROLL).toContain('!humanDequeued');
    expect(ENROLL).not.toMatch(/^\s{2}schedule:/m);
    for (const runtimePath of [
      'scripts/merge-group-failure-hold.mjs',
      'scripts/lib/merge-queue-ejection-reenrollment.mjs',
      'scripts/lib/merge-queue-guard.mjs',
      'scripts/lib/pre-land-changelog.mjs',
      'scripts/version-fanout-guard.mjs',
    ]) {
      expect(ENROLL).toContain(runtimePath);
    }
    expect(ENROLL).toContain('FAILURE_RETRY_CONTEXT');
    expect(ENROLL.indexOf('FAILURE_RETRY_CONTEXT')).toBeLessThan(
      ENROLL.indexOf('enqueuePullRequest(input:')
    );
  });

  it('keeps a denied dequeue from failing the exact-head hold', () => {
    const hold = ENROLL.slice(
      ENROLL.indexOf('  hold-failed-revision:'),
      ENROLL.indexOf('\n  enroll:')
    );
    expect(hold).toContain('GH_TOKEN: ${{ steps.app-token.outputs.token }}');
    expect(hold).toContain('permission-pull-requests: write');
    expect(hold).toContain('permission-statuses: write');
    expect(hold).not.toContain('permission-merge-queues:');
    expect(ENROLL).not.toMatch(/permission-merge-queues:/);
    expect(hold).not.toContain('permission-administration:');
    expect(hold).toContain('Resource not accessible by integration');
    expect(hold).toContain('not in queue');
    const script = readFileSync(
      resolve(REPO_ROOT, 'scripts/merge-group-failure-hold.mjs'),
      'utf8'
    );
    expect(script).toContain('resource not accessible by integration');
    expect(script).toContain('not in queue');
    expect(script).toContain('dequeueOutcome');
  });
});
