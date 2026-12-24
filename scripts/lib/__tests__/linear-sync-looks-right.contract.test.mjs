import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  importLifecycleHelper,
  missingLifecycleHelper,
  syncLinearIssueOnMerge,
} from '../linear-sync-on-merge.mjs';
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
  const run = (fetchImpl, bindings, env = {}) =>
    syncLinearIssueOnMerge({
      env: {
        ...BASE_ENV,
        PR_NUMBER: '101',
        PR_BODY: '<!-- linear-issue-identifier:JOV-1 -->',
        HEAD_REF: 'feature/no-ticket',
        ...env,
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
  it('reads the committed bindings from the checkout when none are passed', async () => {
    const root = mkdtempSync(join(tmpdir(), 'looks-right-bindings-'));
    try {
      mkdirSync(join(root, 'docs/design-system'), { recursive: true });
      writeFileSync(
        join(root, 'docs/design-system/pen-bindings.json'),
        JSON.stringify(penBindings)
      );
      const { world, fetchImpl } = createWorld();
      world.issues['JOV-1'].title = 'DS swarm: /pricing';
      const result = await run(fetchImpl, undefined, {
        GITHUB_WORKSPACE: root,
      });
      expect(result.results[0].target).toBe('Validating');
      expect(world.updates).toEqual(['JOV-1:Validating']);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('lifecycle helper loading', () => {
  const path = '../design/looks-right-lib.mjs';
  const failure = (code, file) =>
    Object.assign(new Error('load failed'), {
      code,
      url: new URL(file, new URL('../', import.meta.url)).href,
    });
  it('returns the module, or null only when that exact file is absent', async () => {
    const helper = { looksRightHolds: () => [] };
    expect(await importLifecycleHelper(async () => helper, path)).toBe(helper);
    expect(
      await importLifecycleHelper(
        () => Promise.reject(failure('ERR_MODULE_NOT_FOUND', path)),
        path
      )
    ).toBeNull();
  });
  it.each([
    [
      'a missing transitive dependency',
      'ERR_MODULE_NOT_FOUND',
      '../design/x.mjs',
    ],
    ['a broken module', 'ERR_INVALID_MODULE', path],
  ])('rethrows %s', async (_name, code, file) => {
    const error = failure(code, file);
    await expect(
      importLifecycleHelper(() => Promise.reject(error), path)
    ).rejects.toBe(error);
  });
  it('forbids lifecycle writes through an absent helper', () => {
    expect(
      missingLifecycleHelper('scripts/design/looks-right-lib.mjs')
    ).toThrow(
      'scripts/design/looks-right-lib.mjs is absent from this sparse checkout; lifecycle writes are forbidden'
    );
  });
});
