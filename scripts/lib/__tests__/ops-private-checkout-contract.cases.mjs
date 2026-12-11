import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { load as loadYaml } from 'js-yaml';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = resolve(import.meta.dirname, '..', '..', '..');

const OPS_PRIVATE_CHECKOUT_REF = JSON.parse(
  readFileSync(
    resolve(REPO_ROOT, 'scripts/lib/ops-private-checkout-ref.json'),
    'utf8'
  )
);

/** @param {string} workflowPath */
function opsPrivateCheckoutSteps(workflowPath) {
  const workflow =
    /** @type {{ jobs?: Record<string, { steps?: Array<{ uses?: string; with?: Record<string, string> }> }> }} */ (
      loadYaml(readFileSync(workflowPath, 'utf8'))
    );
  const steps = [];
  for (const job of Object.values(workflow.jobs ?? {})) {
    for (const step of job.steps ?? []) {
      if (
        step.uses?.startsWith('actions/checkout@') &&
        step.with?.repository === 'JovieInc/Ops'
      ) {
        steps.push(step);
      }
    }
  }
  return steps;
}

describe('ci-fast workflow contract (Ops private checkout pins)', () => {
  describe('JovieInc/Ops private checkouts (installation REST default-branch guard)', () => {
    const workflows = [
      '.github/workflows/source-validation.yml',
      '.github/workflows/privacy-audit.yml',
      '.github/workflows/remediation-sweep.yml',
    ];

    it('keeps a single manifest pin for every Ops sparse checkout', () => {
      expect(OPS_PRIVATE_CHECKOUT_REF.ref).toMatch(/^[0-9a-f]{40}$/);
      expect(OPS_PRIVATE_CHECKOUT_REF.repository).toBe('JovieInc/Ops');
      for (const relative of workflows) {
        const path = resolve(REPO_ROOT, relative);
        const text = readFileSync(path, 'utf8');
        expect(text).toContain(`# ops-ref: ${OPS_PRIVATE_CHECKOUT_REF.ref}`);
        const checkouts = opsPrivateCheckoutSteps(path);
        expect(checkouts).toHaveLength(1);
        expect(checkouts[0].with?.ref).toBe(OPS_PRIVATE_CHECKOUT_REF.ref);
      }
    });
  });
});
