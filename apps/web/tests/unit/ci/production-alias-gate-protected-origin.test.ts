import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { getJobBlock, getStepBlock } from './deploy-workflow-yaml';

const repoRoot = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..',
  '..',
  '..'
);
const controllerPath = resolve(
  repoRoot,
  '.github/workflows/production-controller.yml'
);
const releasePath = resolve(
  repoRoot,
  '.github/workflows/production-release.yml'
);
const bypassRef =
  'PLAYWRIGHT_VERCEL_BYPASS_SECRET: ${{ secrets.VERCEL_AUTOMATION_BYPASS_SECRET }}';

describe('protected-origin credentials for deployment-url alias budgets', () => {
  it('requires bypass secret and expected SHA when the controller gate targets *.vercel.app', () => {
    const aliasGate = getJobBlock(
      readFileSync(controllerPath, 'utf8'),
      'production-public-profile-alias-gate'
    );
    const aliasStep = getStepBlock(
      aliasGate,
      'Gate canonical public-profile aliases on usable results'
    );

    expect(aliasStep).toContain('--base-url "$production_deployment_url"');
    expect(aliasStep).toContain(bypassRef);
    expect(aliasStep).toContain(
      'EXPECTED_COMMIT_SHA: ${{ needs.authorize-production.outputs.expected_sha }}'
    );
    expect(aliasStep).toContain(
      'Protected-origin credentials are required before production alias budgets'
    );
    expect(aliasStep).not.toMatch(
      /VERCEL_AUTOMATION_BYPASS_SECRET:\s*\$\{\{ secrets\.VERCEL_AUTOMATION_BYPASS_SECRET \}\}/
    );
  });

  it('keeps the same bypass + SHA contract on staged promote alias budgets', () => {
    const promote = getJobBlock(
      readFileSync(releasePath, 'utf8'),
      'promote-production'
    );
    const staged = getStepBlock(
      promote,
      'Prove public-profile alias budgets on exact staged build'
    );

    expect(staged).toContain(bypassRef);
    expect(staged).toContain('EXPECTED_COMMIT_SHA: ${{ inputs.expected_sha }}');
    expect(staged).toContain(
      'Protected-origin credentials are required before production promotion'
    );
  });
});
