import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { load as parseYaml } from 'js-yaml';
import { describe, expect, it } from 'vitest';

const testDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(testDir, '..', '..', '..', '..', '..');
const ci = readFileSync(
  resolve(repoRoot, '.github/workflows/golden-path.yml'),
  'utf8'
);
const parsedCi = parseYaml(ci) as {
  on?: {
    workflow_dispatch?: {
      inputs?: Record<
        string,
        { type?: string; default?: boolean | string; description?: string }
      >;
    };
  };
  jobs: Record<
    string,
    {
      outputs?: {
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
};

describe('golden-path keyframe advisory demotion contracts', () => {
  it('wires enforce input/outputs and keeps continue-on-error absent', () => {
    expect(
      parsedCi.on?.workflow_dispatch?.inputs?.enforce_visual_review?.type
    ).toBe('boolean');
    expect(
      parsedCi.jobs['ci-golden-path']?.outputs?.visual_review_mode
    ).toContain('steps.visual_review.outputs.mode');
    expect(
      parsedCi.jobs['ci-golden-path']?.outputs?.visual_review_confirmed
    ).toContain('steps.visual_review.outputs.confirmed_count');
    const visual = parsedCi.jobs['ci-golden-path']?.steps?.find(
      step => step.id === 'visual_review'
    );
    expect(visual?.['continue-on-error']).toBeFalsy();
    expect(visual?.env?.GOLDEN_PATH_VISUAL_REVIEW_ENFORCE).toContain(
      'inputs.enforce_visual_review == true'
    );
    expect(visual?.run).toContain('REVIEW_ARGS+=(--advisory)');
    expect(visual?.run).toContain('"${REVIEW_ARGS[@]}"');
  });

  it('advisory success does not alone force job failure when journey+cert succeed', () => {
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

    const startIndex = steps.findIndex(s => s.id === 'canonical_journey');
    expect(startIndex).toBeGreaterThan(-1);
    let jobFailed = false;
    const executedIds: string[] = [];
    const outcomesById: Record<string, 'success' | 'failure'> = {
      canonical_journey: 'success',
      visual_review: 'success',
      canonical_certification: 'success',
    };
    for (const candidate of steps.slice(startIndex)) {
      if (!evalStepIf(candidate.if, { jobFailed, isCancelled: false }))
        continue;
      if (candidate.id) executedIds.push(candidate.id);
      const outcome = (candidate.id && outcomesById[candidate.id]) ?? 'success';
      if (outcome === 'failure' && candidate['continue-on-error'] !== true) {
        jobFailed = true;
      }
    }
    expect(jobFailed).toBe(false);
    expect(executedIds).toEqual(
      expect.arrayContaining([
        'canonical_journey',
        'visual_review',
        'canonical_certification',
      ])
    );
  });
});
