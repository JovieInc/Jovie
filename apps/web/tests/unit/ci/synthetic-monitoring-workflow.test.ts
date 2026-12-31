import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { GATEWAY_ALLOWLIST_NAME } from '@/lib/constants/ai-models';

const GITHUB_SECRET_NAMES = [
  'CRON_SECRET',
  'DOPPLER_TOKEN_PRD',
  'E2E_PROD_MAILBOX_PROVIDER',
  'E2E_PROD_OTP_CHECK_ORIGIN',
  'E2E_PROD_OTP_CHECK_TOKEN',
  'E2E_PROD_OTP_CHECK_URL',
  'E2E_PROD_SIGNUP_EMAIL_BASE',
  'LINEAR_API_KEY',
  'PRODUCTION_WAITLIST_CANARY_READ_TOKEN',
  'SLACK_WEBHOOK_URL',
  'VERCEL_AUTOMATION_BYPASS_SECRET',
  'VERCEL_ORG_ID',
  'VERCEL_READONLY_TOKEN',
  'VERCEL_TOKEN',
] as const;

const testDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(testDir, '..', '..', '..', '..', '..');
const workflowPath = resolve(
  repoRoot,
  '.github/workflows/synthetic-monitoring.yml'
);
const webAiHealthRunnerPath = resolve(
  repoRoot,
  '.github/scripts/run-web-ai-health.mjs'
);

function getStepBlock(workflow: string, stepName: string): string {
  const lines = workflow.split('\n');
  const start = lines.findIndex(line => line.trim() === `- name: ${stepName}`);

  expect(start, `Missing workflow step: ${stepName}`).toBeGreaterThanOrEqual(0);

  const block: string[] = [];

  for (let index = start; index < lines.length; index++) {
    const line = lines[index]!;

    if (index > start && line.startsWith('      - name: ')) break;
    if (index > start && /^[a-zA-Z0-9_-]+:/.test(line)) break;

    block.push(line);
  }

  return block.join('\n');
}

describe('synthetic monitoring workflow parser', () => {
  it.each([
    [workflowPath, 0],
    [workflowPath, 1],
  ])(
    'keeps canary exit and token isolation for %s with probe exit %i',
    (path, probeExit) => {
      const step = getStepBlock(
        readFileSync(path as string, 'utf8'),
        'Run Production Waitlist Canary'
      );
      const command = step
        .split('        run: |\n')[1]!
        .split('\n')
        .map(line => line.replace(/^ {10}/, ''))
        .join('\n');
      const directory = mkdtempSync(join(tmpdir(), 'jovie-waitlist-canary-'));
      try {
        const node = join(directory, 'node');
        writeFileSync(
          node,
          '#!/bin/sh\n[ -z "${DOPPLER_TOKEN:-}" ] || exit 91\nprintf "guard-command:%s\\n" "$*"\nexit 17\n'
        );
        chmodSync(node, 0o755);
        const result = spawnSync(
          'bash',
          [
            '-e',
            '-c',
            `
        doppler() {
          if [[ "\${@: -1}" == env ]]; then return "$FIXTURE_PROBE_EXIT"; fi
          while [[ "$1" != -- ]]; do shift; done
          shift
          "$@"
        }
        ${command}
      `,
          ],
          {
            encoding: 'utf8',
            env: {
              ...process.env,
              PATH: `${directory}:${process.env.PATH}`,
              DOPPLER_TOKEN: 'synthetic-canary-token',
              FIXTURE_PROBE_EXIT: String(probeExit),
            },
          }
        );
        expect(result.status, result.stderr).toBe(17);
        expect(result.stdout.match(/guard-command:/g)).toHaveLength(1);
        expect(result.stdout).toContain(
          'guard-playwright-artifacts.mjs --run -- pnpm'
        );
        expect(result.stdout).toContain(
          'tests/e2e/synthetic-production-waitlist.spec.ts'
        );
        expect(result.stdout).not.toContain('synthetic-canary-token');
      } finally {
        rmSync(directory, { recursive: true, force: true });
      }
    }
  );

  it('lets a red spec fail the job and names it in the summary', () => {
    const workflow = readFileSync(workflowPath, 'utf8');
    const specSteps = workflow
      .split(/^      - /m)
      .filter(step => step.includes('exec playwright test tests/e2e/'));

    expect(specSteps).toHaveLength(6);
    for (const step of specSteps) {
      expect(step).not.toContain('continue-on-error:');
    }

    const summaryStep = getStepBlock(
      workflow,
      'Summarize synthetic spec outcomes'
    );
    expect(summaryStep).toContain('!cancelled()');
    expect(summaryStep).toContain(
      'WAITLIST_OUTCOME: ${{ steps.waitlist.outcome }}'
    );

    const scratch = mkdtempSync(join(tmpdir(), 'jovie-synthetic-summary-'));
    try {
      const summary = join(scratch, 'summary.md');
      const result = spawnSync(
        'bash',
        ['-e', '-c', summaryStep.split('        run: |\n')[1]!],
        {
          encoding: 'utf8',
          env: {
            ...process.env,
            GITHUB_STEP_SUMMARY: summary,
            AUTH_UI_OUTCOME: 'success',
            GOLDEN_PATH_OUTCOME: 'success',
            LEGACY_OTP_OUTCOME: 'skipped',
            WAITLIST_OUTCOME: 'failure',
            PUBLIC_PROFILE_OUTCOME: 'success',
            START_CHAT_OUTCOME: 'success',
          },
        }
      );
      expect(result.status, result.stderr).toBe(0);
      expect(readFileSync(summary, 'utf8')).toContain(
        '- `synthetic-production-waitlist.spec.ts`: failure'
      );
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  it('uses the shared parser module instead of inline skip-as-failure logic', () => {
    const workflow = readFileSync(workflowPath, 'utf8');
    const parseStep = getStepBlock(workflow, 'Parse test results');

    expect(parseStep).toContain(
      "require('./.github/scripts/parse-synthetic-test-results.js')"
    );
    expect(parseStep).toContain('parseSyntheticTestResults');
    expect(parseStep).toContain('formatGithubOutput');
    expect(parseStep).not.toContain('failed.length > 0 || skipped.length > 0');
  });

  it('lets the artifact guard scan retry error-context.md instead of poisoning the producer', () => {
    for (const path of [workflowPath]) {
      const workflow = readFileSync(path, 'utf8');
      const producerEnv = workflow
        .split('\n')
        .find(line =>
          line.includes('PLAYWRIGHT_ARTIFACT_REQUIRE_PRODUCER_STAGE')
        );

      expect(producerEnv, `${path} sets the producer stage env`).toBeDefined();
      expect(producerEnv).toContain(
        "PLAYWRIGHT_ARTIFACT_ALLOW_MARKDOWN: 'true'"
      );
    }
  });

  it('uploads public-profile screenshots only through the bounded test-results artifact', () => {
    const workflow = readFileSync(workflowPath, 'utf8');
    const uploadStep = getStepBlock(workflow, 'Upload test results');

    expect(workflow).not.toContain('Upload Public Profile Smoke Screenshots');
    expect(workflow).not.toContain('public-profile-smoke-screenshots');
    expect(uploadStep).toContain('apps/web/test-results/');
    expect(uploadStep).toContain('retention-days: 30');
  });

  it('replaces the destructive account canary with the retained waitlist traversal', () => {
    for (const path of [workflowPath]) {
      const workflow = readFileSync(path, 'utf8');
      const canaryStep = getStepBlock(
        workflow,
        'Run Production Waitlist Canary'
      );

      expect(canaryStep).toContain("E2E_SYNTHETIC_MODE: 'true'");
      expect(canaryStep).toContain(
        'tests/e2e/synthetic-production-waitlist.spec.ts'
      );
      expect(canaryStep).toContain(
        'env -u DOPPLER_TOKEN -u DATABASE_URL node .github/scripts/guard-playwright-artifacts.mjs'
      );
      expect(canaryStep).toContain('Tim-only OTP secrets absent');
      expect(canaryStep).not.toContain('--only-secrets');
      expect(canaryStep).not.toContain('DOPPLER_TOKEN:');
      expect(canaryStep).not.toContain('DATABASE_URL=');
      expect(workflow).toContain(
        'SYNTHETIC_PLAYWRIGHT_JSON_OUTPUT_FILE: test-results/synthetic-production-waitlist-results.json'
      );
    }
  });

  it('escapes multiline failed_tests output so the Slack payload stays valid JSON', () => {
    const failedTests = [
      'synthetic-production-waitlist: Test results file not found (apps/web/test-results/synthetic-production-waitlist-results.json)',
      'Skipped tests:',
      'onboarding-robot-full: creates a profile, verifies dashboard/public profile, and cleans up',
    ].join('\n');
    const escapedExpression =
      "${{ toJSON(format('```{0}```', steps.test-results.outputs.failed_tests)) }}";

    for (const path of [workflowPath]) {
      const workflow = readFileSync(path, 'utf8');
      const alertStep = getStepBlock(workflow, 'Send Slack Alert on Failure');

      expect(alertStep).toContain(escapedExpression);
      expect(alertStep).not.toContain(
        '${{ steps.test-results.outputs.failed_tests }}'
      );

      const payload = alertStep
        .split('custom_payload: |')[1]!
        .split('\n        env:')[0]!
        .split('\n')
        .map(line => line.replace(/^ {12}/, ''))
        .join('\n')
        .replace(
          escapedExpression,
          JSON.stringify(`\`\`\`${failedTests}\`\`\``)
        )
        .replace(/\$\{\{[^}]*\}\}/g, 'x');

      expect(() => JSON.parse(payload)).not.toThrow();
    }
  });

  it('warns for the deferred production onboarding robot without an auth bypass', () => {
    const workflow = readFileSync(workflowPath, 'utf8');
    const step = getStepBlock(
      workflow,
      'Run Onboarding Robot Full Synthetic (JOV-2681)'
    );

    const failureStep = getStepBlock(
      workflow,
      'Warn while the onboarding robot is deferred'
    );
    const directory = mkdtempSync(join(tmpdir(), 'jovie-onboarding-robot-'));
    const output = join(directory, 'output');
    const summary = join(directory, 'summary');
    const runStep = (block: string) =>
      spawnSync('bash', ['-e', '-c', block.split('        run: |\n')[1]!], {
        env: {
          ...process.env,
          GITHUB_OUTPUT: output,
          GITHUB_STEP_SUMMARY: summary,
        },
        encoding: 'utf8',
      });

    try {
      const result = runStep(step);
      expect(result.status).toBe(0);
      expect(result.stdout).toContain(
        '::warning title=Onboarding robot skipped::'
      );
      expect(result.stdout).toContain('synthetic-robot-auth-unavailable');
      expect(result.stdout).toContain('JOV-8809');
      expect(readFileSync(output, 'utf8')).toContain(
        'robot_skip_reason=synthetic-robot-auth-unavailable:'
      );
      expect(readFileSync(output, 'utf8')).toContain('JOV-8809');
      expect(readFileSync(output, 'utf8')).toContain(
        'robot_status=not_implemented\n'
      );
      expect(readFileSync(summary, 'utf8')).toContain(
        'synthetic-robot-auth-unavailable'
      );
      expect(failureStep).toContain(
        "if: ${{ always() && steps.onboarding-robot.outputs.robot_status == 'not_implemented' }}"
      );
      expect(failureStep).toContain('JOV-8809');
      expect(failureStep).not.toContain('continue-on-error:');
      expect(failureStep).not.toContain('::error::');
      const failure = runStep(failureStep);
      expect(failure.status).toBe(0);
      expect(failure.stdout).toContain(
        '::warning title=Onboarding robot skipped::synthetic-robot-auth-unavailable: deferred while JOV-8809 is open.'
      );
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }

    expect(step).not.toContain('onboarding-robot.full.spec.ts');
    expect(step).not.toContain('/api/dev/test-auth/session');
    expect(step).not.toContain('DOPPLER_TOKEN');
    expect(workflow).toContain(
      'ROBOT_SKIP_REASON: ${{ steps.onboarding-robot.outputs.robot_skip_reason }}'
    );
    expect(workflow).toContain(
      'robotSkipReason: process.env.ROBOT_SKIP_REASON'
    );
  });

  it('pauses both production schedules and preserves manual dispatch', () => {
    const workflow = readFileSync(workflowPath, 'utf8');

    expect(workflow).not.toMatch(/^\s+schedule:/m);
    expect(workflow).toMatch(/^  workflow_dispatch:/m);
  });

  it('keeps the five-surface Web AI health probe available via manual dispatch', () => {
    const workflow = readFileSync(workflowPath, 'utf8');

    expect(workflow).toContain("github.event.schedule == '47 7 * * *'");
    expect(workflow).toContain('name: Web AI Health (Daily)');
    expect(workflow).toContain('secrets.CRON_SECRET');
    expect(workflow).toContain('--name CRON_SECRET');
    expect(workflow).not.toContain('--only-secrets=CRON_SECRET --no-fallback');
    expect(workflow).toContain('--url https://jov.ie/api/cron/web-ai-health');
    expect(workflow).toContain('scripts/web-ai-health-intake.mjs');
    expect(workflow).toContain('name: File high-priority Linear bug signal');
    expect(workflow).not.toContain(
      '--only-secrets=AI_GATEWAY_API_KEY --no-fallback'
    );
  });

  it('reads GitHub secrets before Doppler and documents those exact names', () => {
    const workflow = readFileSync(workflowPath, 'utf8');
    const doc = readFileSync(
      resolve(repoRoot, 'docs/SYNTHETIC_MONITORING.md'),
      'utf8'
    );
    const referenced = [
      ...workflow.matchAll(/\$\{\{\s*secrets\.([A-Z][A-Z0-9_]*)/g),
    ].map(match => match[1]);

    expect(new Set(referenced)).toEqual(new Set(GITHUB_SECRET_NAMES));
    expect(workflow).toContain('resolve-synthetic-secrets.mjs');
    expect(workflow).toContain('doppler run --preserve-env --');
    expect(workflow).not.toContain('--no-fallback');
    for (const name of GITHUB_SECRET_NAMES) {
      expect(doc).toContain(`\`${name}\``);
    }
    expect(doc).toContain('GitHub secrets this workflow reads');
    expect(doc).toContain('synthetic-otp-unavailable');
  });

  it('keeps the workflow receipt validator on the canonical gateway allowlist name', () => {
    const runner = readFileSync(webAiHealthRunnerPath, 'utf8');

    expect(runner).toContain(`'${GATEWAY_ALLOWLIST_NAME}'`);
  });

  it('runs Playwright against the immutable production deployment, not jov.ie (JOV-17080)', () => {
    const workflow = readFileSync(workflowPath, 'utf8');

    expect(workflow).toContain('resolve-canonical-production-deployment.mjs');
    expect(workflow).toContain(
      'steps.production-target.outputs.deployment_url'
    );
    const authUi = getStepBlock(
      workflow,
      'Run Layer A Auth UI Canary (JOV-2446)'
    );
    expect(authUi).toContain('steps.production-target.outputs.deployment_url');
    expect(authUi).toContain(
      'VERCEL_AUTOMATION_BYPASS_SECRET: ${{ secrets.VERCEL_AUTOMATION_BYPASS_SECRET }}'
    );
    expect(authUi).not.toContain('PLAYWRIGHT_TEST_BASE_URL: https://jov.ie');
    expect(workflow).toContain(
      'Canonical host identity smoke (minimal jov.ie)'
    );
  });
});
