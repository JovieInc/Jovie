import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, resolve } from 'node:path';
import { load as parseYaml } from 'js-yaml';
import { describe, expect, it } from 'vitest';
import { SCRIPT_CONTRACT_VITEST_TESTS } from '../../ci-fast-lanes.mjs';
import { runSentryRecurrenceObservations } from '../../sentry-autofix-recurrence.mjs';
import {
  cronGapMinutes,
  triggerNames,
  workflowTriggers,
} from '../workflow-triggers.mjs';

const REPO_ROOT = resolve(import.meta.dirname, '..', '..', '..');
const RECURRENCE = readFileSync(
  resolve(REPO_ROOT, '.github/workflows/sentry-autofix-recurrence.yml'),
  'utf8'
);

/** @type {{jobs: {recurrence: {
 * permissions: Record<string, string>,
 * steps: {name?: string, uses?: string, env?: Record<string, string>, run?: string}[]
 * }}}} */
const workflow = /** @type {any} */ (parseYaml(RECURRENCE));
const recurrenceJob = workflow.jobs.recurrence;

describe('Sentry recurrence observation workflow contract', () => {
  it('runs observations from main on a clock or manual dispatch, never source PRs', () => {
    // Clock wake (repository_dispatch) plus an hourly-or-better cron
    // backstop and manual dispatch; never a source-PR or merge-queue event.
    const on = workflowTriggers(RECURRENCE);
    for (const event of triggerNames(on)) {
      expect([
        'repository_dispatch',
        'schedule',
        'workflow_dispatch',
      ]).toContain(event);
    }
    expect(on).toHaveProperty('workflow_dispatch');
    expect(cronGapMinutes(on).max).toBeLessThanOrEqual(60);
    expect(RECURRENCE).toContain(
      "github.event_name == 'schedule' || github.event_name == 'workflow_dispatch'"
    );
    expect(RECURRENCE).toContain('node scripts/sentry-autofix-recurrence.mjs');
    expect(RECURRENCE).toContain('secrets.SENTRY_AUTH_TOKEN');
    expect(RECURRENCE).not.toContain('secrets.LINEAR_API_KEY');
    expect(SCRIPT_CONTRACT_VITEST_TESTS).toContain(
      'scripts/lib/__tests__/sentry-validation-observation.test.mjs'
    );
    expect(RECURRENCE).not.toContain('observations_only');
    expect(
      existsSync(resolve(REPO_ROOT, '.github/workflows/sentry-autofix.yml'))
    ).toBe(false);
    expect(RECURRENCE).toContain('sentry-recurrence-source-revision.txt');
    expect(RECURRENCE).toContain('sentry-recurrence-observation.json');
  });

  it.each([200, 422])(
    'checks for production markers after a short commit lookup returns %i',
    async commitStatus => {
      const step = recurrenceJob.steps.find(
        step => step.name === 'Run registered Sentry validation observations'
      );
      const jobToken = 'job-token';
      const appToken = 'app-token';
      const sha = 'a'.repeat(40);
      /** @type {typeof fetch} */
      const fetchImpl = async (url, options) => {
        const { hostname, pathname } = new URL(String(url));
        if (hostname === 'api.linear.app') {
          return Response.json({
            data: {
              issues: {
                nodes: [
                  {
                    identifier: 'JOV-1',
                    description: '<!-- sentry-observation:v1 -->',
                  },
                ],
                pageInfo: { hasNextPage: false },
              },
            },
          });
        }
        if (hostname === 'jov.ie')
          return Response.json({ buildId: sha.slice(0, 7) });
        if (pathname.includes('/commits/')) {
          return commitStatus === 200
            ? Response.json({ sha })
            : Response.json(
                { message: 'No commit found for SHA' },
                { status: 422 }
              );
        }
        if (pathname === '/search/commits') {
          expect(new URL(String(url)).searchParams.get('q')).toBe(
            `hash:${sha.slice(0, 7)} repo:JovieInc/Jovie`
          );
          return Response.json({
            total_count: 1,
            incomplete_results: false,
            items: [{ sha }],
          });
        }
        if (pathname.endsWith('/actions/artifacts')) {
          const canReadActions =
            new Headers(options?.headers).get('Authorization') ===
              `Bearer ${jobToken}` &&
            recurrenceJob.permissions.actions === 'read';
          return canReadActions
            ? Response.json({ artifacts: [] })
            : Response.json(
                { message: 'Resource not accessible by integration' },
                { status: 403 }
              );
        }
        throw new Error(`Unexpected request: ${url}`);
      };
      const run = githubToken =>
        runSentryRecurrenceObservations({
          githubToken,
          sentryToken: 'fixture-sentry',
          linearApiKey: 'fixture-linear',
          fetchImpl,
        });

      await expect(run(appToken)).resolves.toMatchObject({
        ok: false,
        reason: 'verified_production_artifact_unavailable',
      });
      const configuredToken =
        step.env.GH_TOKEN === '${{ github.token }}' ? jobToken : appToken;
      await expect(run(configuredToken)).resolves.toMatchObject({
        ok: true,
        observations: {
          artifact: { status: 'pending', sha },
          results: [],
        },
        deferred: { reason: 'verified_production_artifact_pending' },
      });
    }
  );

  it.each([
    { hasKey: true, dopplerExit: 0, nodeExit: 0, expected: 0 },
    { hasKey: true, dopplerExit: 0, nodeExit: 17, expected: 17 },
    { hasKey: false, dopplerExit: 0, nodeExit: 0, expected: 32 },
    { hasKey: false, dopplerExit: 23, nodeExit: 0, expected: 23 },
  ])(
    'isolates runtime production credentials and propagates exit $expected',
    ({ hasKey, dopplerExit, nodeExit, expected }) => {
      const step = recurrenceJob.steps.find(
        step => step.name === 'Run registered Sentry validation observations'
      );
      if (!step?.run || !step.env)
        throw new Error('Missing maintained recurrence shell');
      expect(recurrenceJob.steps).toContainEqual({
        uses: './.github/actions/setup-doppler',
      });
      expect(step.env.DOPPLER_TOKEN).toBe('${{ secrets.DOPPLER_TOKEN_PRD }}');
      expect(step.env).not.toHaveProperty('LINEAR_API_KEY');
      const root = mkdtempSync(resolve(tmpdir(), 'sentry-recurrence-shell-'));
      try {
        writeFileSync(
          resolve(root, 'git'),
          '#!/bin/bash\nprintf fixture-sha\n',
          { mode: 0o755 }
        );
        writeFileSync(
          resolve(root, 'doppler'),
          `#!/bin/bash
set -euo pipefail
[[ "$*" == 'run --project jovie-web --config prd --only-secrets=LINEAR_API_KEY --no-fallback -- env -u DOPPLER_TOKEN node scripts/sentry-autofix-recurrence.mjs' ]]
[[ "$DOPPLER_TOKEN" == 'fixture-doppler-token' ]]
if [[ "$TEST_DOPPLER_EXIT" != 0 ]]; then exit "$TEST_DOPPLER_EXIT"; fi
if [[ "$TEST_HAS_KEY" == true ]]; then export LINEAR_API_KEY=fixture-linear-key; fi
while [[ "$1" != '--' ]]; do shift; done
shift
exec "$@"
`,
          { mode: 0o755 }
        );
        writeFileSync(
          resolve(root, 'node'),
          `#!/bin/bash
set -euo pipefail
[[ "$1" == 'scripts/sentry-autofix-recurrence.mjs' ]]
[[ -z "\${DOPPLER_TOKEN+x}" ]]
[[ "$GH_TOKEN" == fixture-gh && "$SENTRY_AUTH_TOKEN" == fixture-sentry ]]
touch "$RUNNER_TEMP/node-started"
[[ "\${LINEAR_API_KEY:-}" == fixture-linear-key ]] || exit 32
printf '{"fixture":"observed"}\\n'
exit "$TEST_NODE_EXIT"
`,
          { mode: 0o755 }
        );
        const result = spawnSync(
          'bash',
          ['-e', '-o', 'pipefail', '-c', step.run],
          {
            cwd: root,
            encoding: 'utf8',
            timeout: 5000,
            env: {
              PATH: `${root}${delimiter}${process.env.PATH}`,
              RUNNER_TEMP: root,
              DOPPLER_TOKEN: 'fixture-doppler-token',
              GH_TOKEN: 'fixture-gh',
              SENTRY_AUTH_TOKEN: 'fixture-sentry',
              TEST_HAS_KEY: String(hasKey),
              TEST_DOPPLER_EXIT: String(dopplerExit),
              TEST_NODE_EXIT: String(nodeExit),
            },
          }
        );
        expect(result.error).toBeUndefined();
        expect(result.status, result.stderr).toBe(expected);
        expect(existsSync(resolve(root, 'node-started'))).toBe(
          dopplerExit === 0
        );
        expect(
          readFileSync(
            resolve(root, 'sentry-recurrence-source-revision.txt'),
            'utf8'
          )
        ).toBe('fixture-sha');
        expect(result.stdout + result.stderr).not.toContain(
          'fixture-doppler-token'
        );
        expect(
          readFileSync(
            resolve(root, 'sentry-recurrence-observation.json'),
            'utf8'
          )
        ).not.toContain('fixture-linear-key');
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    }
  );

  it('keeps recurrence off the production-mutation lease with a cost and permission boundary', () => {
    expect(RECURRENCE).toContain('permissions: {}');
    expect(RECURRENCE).toMatch(/runs-on: ubuntu-(?:latest|24\.04)/);
    expect(RECURRENCE).toContain('timeout-minutes: 10');
    expect(RECURRENCE).toContain('group: sentry-autofix-recurrence');
    expect(RECURRENCE).toContain('cancel-in-progress: false');
    expect(recurrenceJob.permissions).toEqual({
      actions: 'read',
      contents: 'read',
    });
    expect(RECURRENCE).not.toMatch(/(?:pull-requests|issues): write/);
    expect(RECURRENCE).toContain('persist-credentials: false');
    expect(RECURRENCE).toContain('name: Production – jovie');
    expect(RECURRENCE).not.toContain('group: production-mutation');
    expect(RECURRENCE).not.toContain('permission-contents: write');
    expect(RECURRENCE).not.toContain('id-token: write');
    expect(RECURRENCE).not.toContain('setup-node-pnpm');
    expect(RECURRENCE).not.toContain('jovie-fixed');
  });
});
