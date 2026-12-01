import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { load as yamlLoad } from 'js-yaml';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../../..');
const workflow = /** @type {any} */ (
  yamlLoad(
    readFileSync(resolve(root, '.github/workflows/golden-path.yml'), 'utf8')
  )
);

describe('golden-path visual review advisory wiring (JOV-6920)', () => {
  it('passes --advisory unless enforce input/var is set; no continue-on-error', () => {
    const golden = workflow.jobs['ci-golden-path'];
    const visual = golden.steps.find(s => s.id === 'visual_review');
    expect(visual['continue-on-error']).toBeUndefined();
    expect(visual.env.GOLDEN_PATH_VISUAL_REVIEW_ENFORCE).toContain(
      'GOLDEN_PATH_VISUAL_REVIEW_ENFORCE'
    );
    expect(visual.env.GOLDEN_PATH_VISUAL_REVIEW_ENFORCE).toContain(
      'enforce_visual_review'
    );
    expect(visual.run).toContain('REVIEW_ARGS+=(--advisory)');
    expect(visual.run).toContain('"${REVIEW_ARGS[@]}"');
    expect(
      workflow.on.workflow_dispatch.inputs.enforce_visual_review.type
    ).toBe('boolean');
    expect(golden.outputs.visual_review_mode).toContain(
      'steps.visual_review.outputs.mode'
    );
    expect(golden.outputs.visual_review_confirmed).toContain(
      'steps.visual_review.outputs.confirmed_count'
    );
  });
});
