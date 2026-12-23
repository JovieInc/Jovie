import { describe, expect, it } from 'vitest';
import { syncLinearIssueOnMerge } from '../linear-sync-on-merge.mjs';
import {
  createWorld,
  HARNESS_MANIFEST,
  NO_UI_MATRIX,
  REPO,
} from './fixtures/validation-world.mjs';

const BASE_ENV = {
  LINEAR_API_KEY: 'lin_test',
  GITHUB_TOKEN: 'gh_test',
  GITHUB_REPOSITORY: REPO,
};

describe('looks-right completion hold (JOV-17939)', () => {
  const penBindings = {
    schema: 'jovie.pen-binding/v1',
    routes: {
      '/pricing': {
        scope: 'marketing',
        enforce: false,
        sources: ['apps/web/app/(marketing)/pricing/*'],
        viewports: {},
      },
    },
  };
  const run = (fetchImpl, bindings) =>
    syncLinearIssueOnMerge({
      env: {
        ...BASE_ENV,
        PR_NUMBER: '101',
        PR_BODY: '<!-- linear-issue-identifier:JOV-1 -->',
        HEAD_REF: 'feature/no-ticket',
      },
      fetchImpl,
      harnessManifest: HARNESS_MANIFEST,
      assuranceMatrix: NO_UI_MATRIX,
      penBindings: bindings,
      verifyMarker: () => true,
      log: () => {},
    });
  it('holds a screen issue in Validating while its screen has no approved design', async () => {
    const { world, fetchImpl } = createWorld();
    world.issues['JOV-1'].title = 'DS swarm: /pricing';
    const result = await run(fetchImpl, penBindings);
    expect(result.results[0].target).toBe('Validating');
    expect(world.updates).toEqual(['JOV-1:Validating']);
    expect(result.results[0].comment).toContain(
      'Looks right is no-design for /pricing'
    );
  });
  it('closes an issue that names no screen', async () => {
    const { world, fetchImpl } = createWorld();
    world.issues['JOV-1'].title = 'Fix the webhook retry';
    expect((await run(fetchImpl, penBindings)).results[0].target).toBe('Done');
  });
});
