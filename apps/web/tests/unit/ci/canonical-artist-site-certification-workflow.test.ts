import { execFileSync, spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { load as parseYaml } from 'js-yaml';
import { describe, expect, it } from 'vitest';
import {
  cronGapMinutes,
  workflowTriggers,
} from '../../../../../scripts/lib/workflow-triggers.mjs';

const testDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(testDir, '..', '..', '..', '..', '..');
// JOV-16161: the Golden Path lane runs in its own workflow beside main CI.
const ci = readFileSync(
  resolve(repoRoot, '.github/workflows/golden-path.yml'),
  'utf8'
);
const nightly = readFileSync(
  resolve(repoRoot, '.github/workflows/golden-path-nightly.yml'),
  'utf8'
);
const packageJson = JSON.parse(
  readFileSync(resolve(repoRoot, 'apps/web/package.json'), 'utf8')
) as { scripts: Record<string, string> };
const parsedCi = parseYaml(ci) as {
  jobs: Record<
    string,
    {
      if?: string;
      'timeout-minutes'?: number;
      outputs?: {
        journey_outcome?: string;
        certification_outcome?: string;
        visual_review_mode?: string;
        visual_review_confirmed?: string;
      };
      steps?: readonly {
        id?: string;
        name?: string;
        run?: string;
        if?: string;
        env?: Record<string, string>;
        'continue-on-error'?: boolean;
      }[];
    }
  >;
  on?: {
    workflow_dispatch?: {
      inputs?: Record<
        string,
        { type?: string; default?: boolean | string; description?: string }
      >;
    };
  };
};

// Evidence probes plus the certificate writer: each runs after any earlier failure.
const EVIDENCE_STEP_IDS = [
  'canonical_revenue',
  'canonical_claim_contract',
  'canonical_waitlist',
  'canonical_profile',
  'canonical_navigation',
  'canonical_certification',
];

describe('JOV-6572 canonical artist-site certification workflow', () => {
  it('runs the exact approved profile and outbound journey on the daily lane', () => {
    const command = packageJson.scripts['test:e2e:golden-path:ci'];
    const surfaces = packageJson.scripts['test:e2e:golden-path:surfaces'];
    // Auth/billing JOURNEY_OUTCOME is claim + welcome + golden-path only.
    expect(command).toContain('claim-prebuilt.smoke.spec.ts');
    expect(command).toContain('golden-path-home-welcome.spec.ts');
    expect(command).toContain('golden-path.spec.ts');
    expect(command).not.toContain('start-entry-continuity.spec.ts');
    expect(command).not.toContain('entry-first-html-visual.spec.ts');
    expect(command).toContain('GOLDEN_PATH_REQUIRED=1');
    expect(command).not.toContain('money-path-persistence.spec.ts');
    // Layout/visual surfaces stay in CI but never rewrite JOURNEY_OUTCOME.
    expect(surfaces).toContain('start-entry-continuity.spec.ts');
    expect(surfaces).toContain('entry-first-html-visual.spec.ts');
    expect(ci).toContain('test:e2e:golden-path:surfaces');
    expect(ci).toContain('JOURNEY_EXIT=$?');
    expect(ci).toContain('exit "$JOURNEY_EXIT"');
    expect(ci).toContain('Seed required premade profile claim fixture');
    expect(ci).toContain('pnpm --filter=@jovie/web run seed:test-data');
    expect(cronGapMinutes(workflowTriggers(nightly)).max).toBeLessThanOrEqual(
      1440
    );
    expect(nightly).toContain('workflow run golden-path.yml');
  });

  it('keeps journey keyframes when later Playwright runs clear their output', () => {
    // Playwright deletes its outputDir at the start of every run. The surfaces
    // run after the journey suite wiped test-results, including the keyframe
    // manifest the visual review reads (runs 44988834237, 44989470204).
    const journey = parsedCi.jobs['ci-golden-path']?.steps?.find(
      step => step.id === 'canonical_journey'
    );
    const keyframes = relative(
      '${{ github.workspace }}/apps/web',
      journey?.env?.GOLDEN_PATH_KEYFRAME_DIR ?? ''
    );
    expect(keyframes).toBe('test-results/golden-path-keyframes/first');
    const config = readFileSync(
      resolve(repoRoot, 'apps/web/playwright.config.ts'),
      'utf8'
    );
    // No config outputDir, so a run without --output clears test-results.
    expect(config).not.toMatch(/\boutputDir\s*:/);
    const scripts = [
      ...(journey?.run ?? '').matchAll(
        /pnpm --filter @jovie\/web run (test:e2e:golden-path:\S+)/g
      ),
    ].map(match => match[1]);
    expect(scripts).toEqual([
      'test:e2e:golden-path:ci',
      'test:e2e:golden-path:surfaces',
    ]);
    for (const script of scripts.slice(1)) {
      const command = packageJson.scripts[script] ?? '';
      const outputDir =
        command.match(/--output[= ](\S+)/)?.[1] ?? 'test-results';
      const kept = relative(outputDir, keyframes);
      expect(
        kept === '' || (!kept.startsWith('..') && !isAbsolute(kept)),
        `${script} clears ${outputDir}, which holds the journey keyframes`
      ).toBe(false);
      const json =
        command.match(/PLAYWRIGHT_JSON_OUTPUT_FILE=(\S+)/)?.[1] ??
        'test-results/results.json';
      expect(json, `${script} overwrites the journey JSON report`).not.toBe(
        'test-results/results.json'
      );
    }
  });

  it('provides an ephemeral signing key before starting the claim server (JOV-8550)', () => {
    const journey = parsedCi.jobs['ci-golden-path']?.steps?.find(
      step => step.id === 'canonical_journey'
    );
    const script = journey?.run ?? '';
    const keySetup = script.match(
      /^URL_ENCRYPTION_KEY="\$\(openssl rand -base64 32\)"\r?\nexport URL_ENCRYPTION_KEY$/m
    )?.[0];
    expect(
      keySetup,
      'Pending claim cookies require a runtime signing key'
    ).toBeTruthy();
    expect(script).not.toMatch(/^export [A-Z0-9_]+="?\$\(/m);
    expect(script.indexOf(keySetup!)).toBeLessThan(
      script.indexOf('PORT=3250 node .next/standalone/apps/web/server.js')
    );
    const generateKey = () =>
      execFileSync(
        'bash',
        [
          '-eu',
          '-c',
          `${keySetup}
node -e 'process.stdout.write(process.env.URL_ENCRYPTION_KEY)'`,
        ],
        {
          encoding: 'utf8',
        }
      ).trim();
    const first = generateKey();
    const second = generateKey();
    expect(Buffer.from(first, 'base64')).toHaveLength(32);
    expect(Buffer.from(second, 'base64')).toHaveLength(32);
    expect(first).not.toBe(second);
  });

  it('joins production-faithful, deployed-profile, and live revenue evidence', () => {
    expect(ci).toContain('id: canonical_journey');
    expect(ci).toContain('id: canonical_claim_contract');
    expect(ci).toContain('id: canonical_waitlist');
    expect(ci).toContain('id: canonical_revenue');
    expect(ci).toContain('id: canonical_profile');
    expect(ci).toContain('id: canonical_navigation');
    expect(ci).toContain('scripts/m2-revenue-path-canary.ts');
    expect(ci).toContain('scripts/certify-artist-profile.ts');
    expect(ci).toContain('scripts/certify-canonical-artist-site.ts');
    expect(ci).toContain('lib/claim/finalize.test.ts');
    const claimCommand = ci.slice(
      ci.indexOf('id: canonical_claim_contract'),
      ci.indexOf('id: canonical_waitlist')
    );
    expect(claimCommand).toContain('lib/claim/finalize.test.ts');
    expect(claimCommand).not.toContain('waitlist-gating.test.ts');
    expect(ci).toContain('tests/unit/auth/waitlist-gating.test.ts');
    expect(ci).toContain('lib/auth/canonical-user-state.test.ts');
    expect(ci).toContain('tests/unit/lib/auth/access-route-matrix.test.ts');
    expect(ci).toContain('--source-revision "${{ github.sha }}"');
    expect(ci).toContain('--waitlist-status "$WAITLIST_STATUS"');
    expect(ci).toContain('--navigation-status "$NAVIGATION_STATUS"');
    const navigation = parsedCi.jobs['ci-golden-path']?.steps?.find(
      step => step.id === 'canonical_navigation'
    );
    expect(navigation?.run).toContain(
      'tests/e2e/canonical-artist-navigation.spec.ts'
    );
    expect(navigation?.run).toContain("--grep 'canonical artist navigation'");
    expect(navigation?.run).toContain('--retries=0');
    expect(navigation?.run).toContain(
      'guard-playwright-artifacts.mjs --run --'
    );
    expect(navigation?.['continue-on-error']).toBeFalsy();
    expect(ci).toContain("steps.canonical_navigation.outcome || 'skipped'");
    const certify = ci.slice(
      ci.indexOf('id: canonical_certification'),
      ci.indexOf('Upload canonical artist-site certification')
    );
    expect(certify).toContain('GH_TOKEN: ${{ github.token }}');
    expect(certify).toContain(
      '--source-history "$CERT_DIR/source-history.txt"'
    );
    expect(certify).toContain(
      'repos/${{ github.repository }}/commits?sha=${{ github.sha }}&per_page=100&page=${page}'
    );
    expect(certify).toContain('for page in 1 2 3 4 5; do');
    // Rate-limit guard: page only until the live build is found, never past a failure.
    expect(certify).toContain('"$CERT_DIR/profile-result.json"');
    expect(certify).not.toContain('curl ');
    expect(certify).toContain(
      'node packages/api-client/cli.ts gh --priority deploy -- api'
    );
    expect(certify).toContain('grep -q "^$LIVE_BUILD" "$HISTORY"');
    expect(certify).toContain('if [ "$failed" -ne 0 ]; then break; fi');
    expect(certify).toContain('>> "$HISTORY" || failed=1');
    expect(certify).toContain(': > "$HISTORY"');
    expect(certify).not.toContain('git fetch');
    const certifyScript =
      parsedCi.jobs['ci-golden-path']?.steps?.find(
        step => step.id === 'canonical_certification'
      )?.run ?? '';
    expect(certifyScript.indexOf(': > "$HISTORY"')).toBeGreaterThan(-1);
    expect(certifyScript.indexOf(': > "$HISTORY"')).toBeLessThan(
      certifyScript.indexOf('scripts/certify-canonical-artist-site.ts')
    );
    expect(ci).toContain('steps.canonical_journey.outcome');
    expect(ci).toContain('steps.canonical_claim_contract.outcome');
    expect(ci).toContain('steps.canonical_waitlist.outcome');
    expect(ci).toContain('steps.canonical_revenue.outcome');
    expect(ci).toContain('steps.canonical_profile.outcome');
  });

  it.each([false, true])(
    'executes the real history reader with one page when first-page failure is %s',
    failFirstPage => {
      const directory = mkdtempSync(join(tmpdir(), 'certification-history-'));
      try {
        const source = 'a'.repeat(40);
        const live = 'b'.repeat(40);
        const certDir = join(directory, 'certificate');
        const bin = join(directory, 'bin');
        const client = join(directory, 'packages/api-client');
        for (const target of [certDir, bin, client]) {
          mkdirSync(target, { recursive: true });
        }
        const profileReport = join(directory, 'profile-report.json');
        writeFileSync(
          profileReport,
          JSON.stringify({ snapshot: { releaseSha: live } })
        );
        writeFileSync(
          join(certDir, 'profile-result.json'),
          JSON.stringify({ reportPath: profileReport })
        );
        writeFileSync(
          join(client, 'cli.ts'),
          `const fs = require('node:fs');
fs.appendFileSync(process.env.CALL_LOG, JSON.stringify(process.argv.slice(2)) + '\\n');
if (process.env.FAIL_FIRST_PAGE === '1') process.exit(75);
process.stdout.write('${source}\\n${live}\\n');
`
        );
        writeFileSync(
          join(bin, 'gh'),
          '#!/bin/sh\nexec node packages/api-client/cli.ts gh --priority deploy -- "$@"\n',
          { mode: 0o700 }
        );
        writeFileSync(
          join(bin, 'pnpm'),
          '#!/bin/sh\nprintf "%s\\n" "$@" > "$PNPM_ARGS"\n',
          { mode: 0o700 }
        );
        writeFileSync(
          join(bin, 'curl'),
          '#!/bin/sh\necho unexpected-production-read >&2\nexit 97\n',
          { mode: 0o700 }
        );
        const script = parsedCi.jobs['ci-golden-path'].steps?.find(
          step => step.id === 'canonical_certification'
        )?.run;
        expect(script).toBeTruthy();
        const run = script!.replace(
          /\$\{\{\s*([^}]+)\s*\}\}/g,
          (_match, key: string) => {
            if (key.trim() === 'github.sha') return source;
            if (key.trim() === 'github.repository') return 'fixture/repository';
            if (key.trim() === 'runner.temp') return directory;
            return 'fixture';
          }
        );
        const callLog = join(directory, 'calls.jsonl');
        const pnpmArgs = join(directory, 'pnpm-args');
        const result = spawnSync('bash', ['-e', '-o', 'pipefail', '-c', run], {
          cwd: directory,
          encoding: 'utf8',
          timeout: 10000,
          env: {
            ...process.env,
            PATH: `${bin}:${process.env.PATH}`,
            CERT_DIR: certDir,
            CALL_LOG: callLog,
            PNPM_ARGS: pnpmArgs,
            FAIL_FIRST_PAGE: failFirstPage ? '1' : '0',
          },
        });
        expect(result.status, result.stderr).toBe(0);
        expect(result.stderr).not.toContain('unexpected-production-read');
        const calls = readFileSync(callLog, 'utf8').trim().split('\n');
        expect(calls).toHaveLength(1);
        expect(calls[0]).toContain('per_page=100&page=1');
        expect(readFileSync(join(certDir, 'source-history.txt'), 'utf8')).toBe(
          failFirstPage ? '' : `${source}\n${live}\n`
        );
        expect(readFileSync(pnpmArgs, 'utf8')).toContain('--journey-report\n');
      } finally {
        rmSync(directory, { recursive: true, force: true });
      }
    }
  );

  it('always persists the certificate and fails the job on RED', () => {
    const steps = parsedCi.jobs['ci-golden-path']?.steps ?? [];
    const step = (id: string) => steps.find(candidate => candidate.id === id);
    expect(ci).toContain('id: canonical_certification');
    expect(ci).toContain('if: ${{ always() && !cancelled() }}');
    expect(ci).toContain('--output "$CERT_DIR/certificate.json"');
    expect(ci).toContain('Upload canonical artist-site certification');
    expect(ci).toContain('retention-days: 30');
    expect(ci).toContain('scripts/golden-path-nightly-intake.mjs');
    expect(ci).toContain('scripts/canonical-artist-site-intake.mjs');
    expect(ci).toContain(
      'canonical-artist-site-certification-${{ github.run_id }}-${{ github.run_attempt }}'
    );
    expect(parsedCi.jobs['ci-golden-path']?.['timeout-minutes']).toBe(40);
    expect(parsedCi.jobs['ci-golden-path']?.outputs?.journey_outcome).toContain(
      'canonical_journey'
    );
    expect(
      parsedCi.on?.workflow_dispatch?.inputs?.enforce_visual_review?.type
    ).toBe('boolean');
    expect(
      parsedCi.jobs['ci-golden-path']?.outputs?.visual_review_mode
    ).toContain('steps.visual_review.outputs.mode');
    expect(
      parsedCi.jobs['ci-golden-path']?.outputs?.visual_review_confirmed
    ).toContain('steps.visual_review.outputs.confirmed_count');
    const visual = step('visual_review');
    expect(visual?.['continue-on-error']).toBeFalsy();
    expect(visual?.env?.GOLDEN_PATH_VISUAL_REVIEW_ENFORCE).toContain(
      'inputs.enforce_visual_review == true'
    );
    expect(visual?.run).toContain('REVIEW_ARGS+=(--advisory)');
    expect(visual?.run).toContain('"${REVIEW_ARGS[@]}"');
    const reportSteps = parsedCi.jobs['ci-golden-path-report']?.steps ?? [];
    expect(reportSteps.at(-1)?.name).toBe(
      'File or resolve the Golden Path Linear issue'
    );
    // No Golden Path step swallows its own failure: each red step turns the
    // job red where it happens, and later steps still run on always().
    for (const [jobId, job] of Object.entries(parsedCi.jobs)) {
      for (const candidate of job.steps ?? []) {
        expect(
          candidate['continue-on-error'],
          `${jobId}/${candidate.name} must fail loudly`
        ).toBeFalsy();
      }
    }
    expect(reportSteps.find(s => s.id === 'canonical_certificate')?.if).toBe(
      "${{ needs.ci-golden-path.outputs.certification_outcome != '' }}"
    );
    for (const stepId of EVIDENCE_STEP_IDS) {
      expect(
        step(stepId)?.if,
        `${stepId} must run after visual_review failure`
      ).toBe('${{ always() && !cancelled() }}');
    }
  });

  it('records all 5 canonical evidence steps and certificate writer after visual_review exits 1 while keeping job failure gating intact', () => {
    const steps = parsedCi.jobs['ci-golden-path']?.steps ?? [];
    const evalStepIf = (
      rawIf: string | undefined,
      state: { readonly jobFailed: boolean; readonly isCancelled: boolean }
    ): boolean => {
      if (!rawIf) return !state.jobFailed && !state.isCancelled;
      const expr = rawIf
        .replace(/^\$\{\{\s*|\s*\}\}$/g, '')
        .replace(/\b(steps|needs)\.([\w-]+)/g, '$1["$2"]');
      return Boolean(
        runInNewContext(expr, {
          always: () => true,
          cancelled: () => state.isCancelled,
          failure: () => state.jobFailed && !state.isCancelled,
          success: () => !state.jobFailed && !state.isCancelled,
          steps: {
            canonical_journey: { outcome: 'success' },
            'neon-branch': { outputs: { branch_id: '' } },
            ui_diff: { outputs: { no_ui_diff: 'false' } },
          },
          needs: {},
          hashFiles: () => 'hash',
        })
      );
    };

    const simulateJobAfterJourney = (
      outcomesById: Record<string, 'success' | 'failure'>,
      isCancelled = false
    ) => {
      const startIndex = steps.findIndex(s => s.id === 'canonical_journey');
      expect(startIndex).toBeGreaterThan(-1);
      let jobFailed = false;
      const executedIds: string[] = [];
      for (const candidate of steps.slice(startIndex)) {
        if (!evalStepIf(candidate.if, { jobFailed, isCancelled })) continue;
        if (candidate.id) executedIds.push(candidate.id);
        const outcome =
          (candidate.id && outcomesById[candidate.id]) ?? 'success';
        if (outcome === 'failure' && candidate['continue-on-error'] !== true) {
          jobFailed = true;
        }
      }
      return {
        executedIds,
        conclusion: isCancelled
          ? 'cancelled'
          : jobFailed
            ? 'failure'
            : 'success',
      };
    };

    // Regression for run 44680980672: visual_review exited 1, and all 5
    // canonical evidence steps + canonical_certification must still run while
    // the job conclusion stays failure even if certification itself exits 0.
    const visualFailureRun = simulateJobAfterJourney({
      canonical_journey: 'success',
      visual_review: 'failure',
      canonical_certification: 'success',
    });
    expect(visualFailureRun.executedIds).toEqual(
      expect.arrayContaining([
        'canonical_journey',
        'visual_review',
        'canonical_revenue',
        'canonical_claim_contract',
        'canonical_waitlist',
        'canonical_profile',
        'canonical_navigation',
        'canonical_certification',
      ])
    );
    expect(visualFailureRun.conclusion).toBe('failure');

    // Revenue advisory path: confirmed keyframes exit 0 (CLI --advisory), so
    // visual_review alone does not force job failure when journey + cert succeed.
    // Enforce/crash still surface as visual_review failure above (#26108).
    const advisoryPassRun = simulateJobAfterJourney({
      canonical_journey: 'success',
      visual_review: 'success',
      canonical_certification: 'success',
    });
    expect(advisoryPassRun.conclusion).toBe('success');
    expect(advisoryPassRun.executedIds).toEqual(
      expect.arrayContaining([
        'canonical_journey',
        'visual_review',
        'canonical_certification',
      ])
    );

    // Conversely, if visual_review passes and canonical_certification fails,
    // the job conclusion still fails.
    const certFailureRun = simulateJobAfterJourney({
      canonical_journey: 'success',
      visual_review: 'success',
      canonical_certification: 'failure',
    });
    expect(certFailureRun.conclusion).toBe('failure');

    // A failed probe or journey fails the job at that step, and every later
    // probe plus the certificate writer still run.
    for (const failed of ['canonical_journey', 'canonical_revenue']) {
      const probeFailureRun = simulateJobAfterJourney({ [failed]: 'failure' });
      expect(probeFailureRun.conclusion, failed).toBe('failure');
      expect(probeFailureRun.executedIds).toEqual(
        expect.arrayContaining(EVIDENCE_STEP_IDS)
      );
    }

    // Cancelled runs must skip the canonical evidence probes and writer.
    const cancelledRun = simulateJobAfterJourney({}, true);
    for (const stepId of EVIDENCE_STEP_IDS) {
      expect(cancelledRun.executedIds).not.toContain(stepId);
    }
  });

  it('still certifies when the shared database lane fails (JOV-8614)', () => {
    // Its own ephemeral branch and no needs: a red shared database lane, or
    // any other CI job, cannot skip the certification (JOV-16161).
    const job = parsedCi.jobs['ci-golden-path'] as { needs?: unknown };
    expect(job?.needs).toBeUndefined();
    const gate = parsedCi.jobs['ci-golden-path']?.if ?? '';
    expect(gate).toContain("github.event_name == 'workflow_dispatch'");
    expect(gate).toContain(
      "github.event_name == 'push' && github.ref == 'refs/heads/main'"
    );
    expect(gate).not.toContain('neon-db');
    expect(gate).not.toContain("'merge_group'");
    const report = ci.slice(ci.indexOf('  ci-golden-path-report:'));
    expect(report).toContain(
      'PRODUCER_RESULT: ${{ needs.ci-golden-path.result }}'
    );
    expect(report).toContain(
      'PRODUCER_RESULT="$PRODUCER_RESULT" node scripts/canonical-artist-site-intake.mjs'
    );
  });
});
