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
        run?: string;
        if?: string;
        env?: Record<string, string>;
        'continue-on-error'?: boolean;
      }[];
    }
  >;
};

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
        'canonical_navigation',
        'canonical_certification',
      ])
    );

    const enforceOrCrash = simulate({
      canonical_journey: 'success',
      visual_review: 'failure',
      canonical_certification: 'success',
    });
    expect(enforceOrCrash.conclusion).toBe('failure');

    const visual = steps.find(s => s.id === 'visual_review');
    expect(visual?.['continue-on-error']).toBeFalsy();
    expect(visual?.run).toContain('REVIEW_ARGS+=(--advisory)');
    expect(visual?.env?.GOLDEN_PATH_VISUAL_REVIEW_ENFORCE).toContain(
      'enforce_visual_review'
    );
  });
});
