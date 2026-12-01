import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { load as yamlLoad } from 'js-yaml';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../../..');
const yaml = f =>
  /** @type {any} */ (
    yamlLoad(readFileSync(resolve(root, '.github/workflows', f), 'utf8'))
  );

describe('golden-path visual_review advisory wiring', () => {
  it('wires visual_review --advisory unless enforce input/var is true', () => {
    const doc = yaml('golden-path.yml');
    const job = doc.jobs['ci-golden-path'];
    const visual = job.steps.find(s => s.id === 'visual_review');
    expect(doc.on.workflow_dispatch.inputs.enforce_visual_review.type).toBe(
      'boolean'
    );
    expect(doc.on.workflow_dispatch.inputs.enforce_visual_review.default).toBe(
      false
    );
    expect(job.outputs.visual_review_mode).toContain(
      'steps.visual_review.outputs.mode'
    );
    expect(job.outputs.visual_review_confirmed).toContain(
      'steps.visual_review.outputs.confirmed_count'
    );
    expect(visual['continue-on-error']).toBeUndefined();
    expect(visual.env.GOLDEN_PATH_VISUAL_REVIEW_ENFORCE).toContain(
      'inputs.enforce_visual_review == true'
    );
    expect(visual.env.GOLDEN_PATH_VISUAL_REVIEW_ENFORCE).toContain(
      "vars.GOLDEN_PATH_VISUAL_REVIEW_ENFORCE == 'true'"
    );
    expect(visual.run).toContain('REVIEW_ARGS+=(--advisory)');
    expect(visual.run).toContain(
      'ENFORCE_VISUAL="${GOLDEN_PATH_VISUAL_REVIEW_ENFORCE:-false}"'
    );
    expect(visual.run).toContain('"${REVIEW_ARGS[@]}"');
    expect(visual.run).toContain('mode=advisory');
    expect(visual.run).toContain('mode=enforced');
    expect(visual.run).toContain('confirmed_count=');
  });
});
