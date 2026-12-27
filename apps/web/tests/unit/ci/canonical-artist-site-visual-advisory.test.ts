import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { load as parseYaml } from 'js-yaml';
import { describe, expect, it } from 'vitest';

const testDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(testDir, '..', '..', '..', '..', '..');
const parsedCi = parseYaml(
  readFileSync(resolve(repoRoot, '.github/workflows/golden-path.yml'), 'utf8')
) as {
  jobs: Record<
    string,
    {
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
};

const LIVE_EVIDENCE_STEP_IDS = [
  'canonical_revenue',
  'canonical_profile',
  'canonical_certification',
];

const EVIDENCE_STEP_IDS = [
  'canonical_revenue',
  'canonical_claim_contract',
  'canonical_waitlist',
  'canonical_profile',
  'canonical_certification',
];

describe('golden-path visual review advisory job gating (JOV-6920)', () => {
  it('default advisory success does not alone force job failure; enforce/crash still can', () => {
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
            canonical_profile: { outcome: 'success' },
            'neon-branch': { outputs: { branch_id: '' } },
            ui_diff: { outputs: { no_ui_diff: 'false' } },
          },
          needs: {},
          vars: { PRODUCTION_DEPLOYMENTS_PAUSED: '' },
          hashFiles: () => 'hash',
        })
      );
    };

    const simulate = (
      outcomesById: Record<string, 'success' | 'failure'>,
      isCancelled = false
    ) => {
      const startIndex = steps.findIndex(s => s.id === 'canonical_journey');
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

    const advisory = simulate({
      canonical_journey: 'success',
      visual_review: 'success',
      canonical_certification: 'success',
    });
    expect(advisory.conclusion).toBe('success');
    expect(advisory.executedIds).toEqual(
      expect.arrayContaining([
        'canonical_journey',
        'visual_review',
        'canonical_claim_contract',
        'canonical_waitlist',
      ])
    );

    const enforceOrCrash = simulate({
      canonical_journey: 'success',
      visual_review: 'failure',
      canonical_certification: 'success',
    });
    expect(enforceOrCrash.conclusion).toBe('failure');

    const priceChange = simulate({
      canonical_revenue: 'failure',
      canonical_certification: 'failure',
    });
    expect(priceChange.conclusion).toBe('success');
    const live = parsedCi.jobs['live-artist-probes'];
    expect(live).toMatchObject({ needs: ['ci-golden-path'] });
    for (const id of [...LIVE_EVIDENCE_STEP_IDS, 'canonical_navigation']) {
      expect(steps.some(step => step.id === id)).toBe(false);
      expect(live.steps?.some(step => step.id === id)).toBe(true);
    }
    const report = parsedCi.jobs['ci-golden-path-report'].steps;
    expect(report?.at(-1)?.env?.GOLDEN_PATH_RESULT).toBe(
      '${{ needs.ci-golden-path.result }}'
    );
    expect(simulate({ canonical_journey: 'failure' }).conclusion).toBe(
      'failure'
    );
    const visual = steps.find(s => s.id === 'visual_review');
    expect(visual?.['continue-on-error']).toBeFalsy();
    expect(visual?.run).toContain('REVIEW_ARGS+=(--advisory)');
    expect(visual?.env?.GOLDEN_PATH_VISUAL_REVIEW_ENFORCE).toContain(
      'enforce_visual_review'
    );
  });
  it('keeps independent evidence and a red job when a probe fails', () => {
    const steps = [
      ...(parsedCi.jobs['ci-golden-path']?.steps ?? []),
      ...(parsedCi.jobs['live-artist-probes']?.steps ?? []),
    ];
    const evalStepIf = (
      rawIf: string | undefined,
      state: { readonly jobFailed: boolean; readonly isCancelled: boolean },
      profileOutcome: string,
      productionPaused: boolean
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
            canonical_profile: { outcome: profileOutcome },
            'neon-branch': { outputs: { branch_id: '' } },
            ui_diff: { outputs: { no_ui_diff: 'false' } },
          },
          needs: {},
          vars: { PRODUCTION_DEPLOYMENTS_PAUSED: String(productionPaused) },
          hashFiles: () => 'hash',
        })
      );
    };

    const simulateJobAfterJourney = (
      outcomesById: Record<string, 'success' | 'failure'>,
      isCancelled = false,
      productionPaused = false
    ) => {
      const startIndex = steps.findIndex(s => s.id === 'canonical_journey');
      expect(startIndex).toBeGreaterThan(-1);
      let jobFailed = false;
      let profileOutcome = 'skipped';
      const executedIds: string[] = [];
      for (const candidate of steps.slice(startIndex)) {
        const state = { jobFailed, isCancelled };
        if (!evalStepIf(candidate.if, state, profileOutcome, productionPaused))
          continue;
        if (candidate.id) executedIds.push(candidate.id);
        const outcome =
          (candidate.id && outcomesById[candidate.id]) ?? 'success';
        if (candidate.id === 'canonical_profile') profileOutcome = outcome;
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

    const visualFailureRun = simulateJobAfterJourney({
      canonical_journey: 'success',
      visual_review: 'failure',
      canonical_certification: 'success',
    });
    expect(visualFailureRun.executedIds).toEqual(
      expect.arrayContaining([
        ...EVIDENCE_STEP_IDS,
        'canonical_journey',
        'visual_review',
        'canonical_navigation',
      ])
    );
    expect(visualFailureRun.conclusion).toBe('failure');

    const certFailureRun = simulateJobAfterJourney({
      canonical_journey: 'success',
      visual_review: 'success',
      canonical_certification: 'failure',
    });
    expect(certFailureRun.conclusion).toBe('failure');

    const redProbes = [
      'canonical_journey',
      'canonical_revenue',
      'canonical_profile',
    ];
    for (const failed of redProbes) {
      const probeFailureRun = simulateJobAfterJourney({ [failed]: 'failure' });
      expect(probeFailureRun.conclusion, failed).toBe('failure');
      expect(probeFailureRun.executedIds).toEqual(
        expect.arrayContaining(EVIDENCE_STEP_IDS)
      );
      expect(probeFailureRun.executedIds.includes('canonical_navigation')).toBe(
        failed !== 'canonical_profile'
      );
    }

    const pausedRun = simulateJobAfterJourney({}, false, true);
    for (const stepId of [...LIVE_EVIDENCE_STEP_IDS, 'canonical_navigation']) {
      expect(pausedRun.executedIds).not.toContain(stepId);
    }
    expect(pausedRun.executedIds).toEqual(
      expect.arrayContaining([
        'canonical_journey',
        'canonical_claim_contract',
        'canonical_waitlist',
      ])
    );
    const reportSteps = parsedCi.jobs['ci-golden-path-report']?.steps ?? [];
    const intake = reportSteps.find(
      step => step.name === 'File canonical artist-site defects'
    );
    const state = { jobFailed: false, isCancelled: false };
    expect(evalStepIf(intake?.if, state, 'skipped', true)).toBe(false);
    expect(evalStepIf(intake?.if, state, 'success', false)).toBe(true);
    expect(evalStepIf(reportSteps.at(-1)?.if, state, 'skipped', true)).toBe(
      true
    );

    const cancelledRun = simulateJobAfterJourney({}, true);
    for (const stepId of [...EVIDENCE_STEP_IDS, 'canonical_navigation']) {
      expect(cancelledRun.executedIds).not.toContain(stepId);
    }
  });
});
