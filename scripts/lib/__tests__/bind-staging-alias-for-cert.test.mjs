import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  assertExpectedShaHasAliasFloor,
  bindStagingAliasForCert,
  ensureFloorAncestryVisible,
  STAGING_ALIAS_FLOOR_SHA,
} from '../bind-staging-alias-for-cert.mjs';

const SHA = '01cf688f3e7d0b9a4c2f1e8d7a6b5c4d3e2f1a0b';
const DEPLOYMENT = 'dpl_HPdKPqZkTestSameBuildPreview01';
const ORIGIN = 'https://jovie-3gzq428m1-jovie.vercel.app';
const PRE_FLOOR_SHA = 'd34250ddaff04c4b768a28168599fec3d36b4b2e';

describe('ensureFloorAncestryVisible', () => {
  it('fetches floor + expected, then unshallows when merge-base is still cut', () => {
    const executed = [];
    let mergeBaseCalls = 0;

    ensureFloorAncestryVisible({
      expectedSha: SHA,
      execute(args) {
        executed.push(args);
        if (args[0] === 'git' && args[1] === 'fetch') {
          return '';
        }
        if (
          args[0] === 'git' &&
          args[1] === 'merge-base' &&
          args[2] !== '--is-ancestor'
        ) {
          mergeBaseCalls += 1;
          // First tip fetch still shallow-cut; after unshallow, connected.
          if (mergeBaseCalls === 1) {
            throw new Error('fatal: Not a valid object name');
          }
          return STAGING_ALIAS_FLOOR_SHA;
        }
        throw new Error(`unexpected ${args.join(' ')}`);
      },
    });

    assert.deepEqual(executed[0], [
      'git',
      'fetch',
      '--no-tags',
      '--filter=blob:none',
      'origin',
      STAGING_ALIAS_FLOOR_SHA,
      SHA,
    ]);
    assert.deepEqual(executed[2], [
      'git',
      'fetch',
      '--no-tags',
      '--filter=blob:none',
      '--unshallow',
      'origin',
    ]);
    assert.equal(mergeBaseCalls, 2);
  });

  it('skips unshallow when tip fetch already connects ancestry', () => {
    const executed = [];

    ensureFloorAncestryVisible({
      expectedSha: SHA,
      execute(args) {
        executed.push(args);
        if (args[0] === 'git' && args[1] === 'fetch') {
          return '';
        }
        if (args[0] === 'git' && args[1] === 'merge-base') {
          return STAGING_ALIAS_FLOOR_SHA;
        }
        throw new Error(`unexpected ${args.join(' ')}`);
      },
    });

    assert.equal(
      executed.filter(args => args.includes('--unshallow')).length,
      0
    );
    assert.deepEqual(executed[0].slice(0, 5), [
      'git',
      'fetch',
      '--no-tags',
      '--filter=blob:none',
      'origin',
    ]);
  });
});

describe('bindStagingAliasForCert', () => {
  it('aliases staging.jov.ie then proves SHA + dpl on build-info', async () => {
    const executed = [];
    let fetches = 0;

    const result = await bindStagingAliasForCert({
      expectedSha: SHA,
      deploymentId: DEPLOYMENT,
      deploymentUrl: ORIGIN,
      vercelOrgId: 'team_test',
      isAncestor: (older, newer) =>
        older === STAGING_ALIAS_FLOOR_SHA && newer === SHA,
      execute(args) {
        executed.push(args);
        return { status: 0 };
      },
      fetchImpl: /** @type {typeof fetch} */ (
        /** @type {unknown} */ (
          async url => {
            fetches += 1;
            assert.equal(url, 'https://staging.jov.ie/api/health/build-info');
            return {
              status: 200,
              redirected: false,
              url: 'https://staging.jov.ie/api/health/build-info',
              async text() {
                return JSON.stringify({
                  commitSha: SHA,
                  deploymentId: DEPLOYMENT,
                  environment: 'preview',
                });
              },
            };
          }
        )
      ),
      async sleep() {},
      attempts: 2,
      sleepMs: 0,
    });

    assert.deepEqual(executed[0], [
      './node_modules/.bin/vercel',
      'alias',
      'set',
      ORIGIN,
      'staging.jov.ie',
      '--scope',
      'team_test',
    ]);
    assert.equal(fetches, 1);
    assert.deepEqual(result, {
      alias: 'staging.jov.ie',
      commitSha: SHA,
      deploymentId: DEPLOYMENT,
      origin: ORIGIN,
    });
  });

  it('rejects incomplete same-build Preview identity', async () => {
    await assert.rejects(
      () =>
        bindStagingAliasForCert({
          expectedSha: 'short',
          deploymentId: DEPLOYMENT,
          deploymentUrl: ORIGIN,
          vercelOrgId: 'team_test',
          isAncestor() {
            return true;
          },
          execute() {
            throw new Error('must not alias without exact identity');
          },
        }),
      /Exact same-build Preview identity/
    );
  });

  it('refuses to bind a Preview that lacks the staging-alias floor', async () => {
    const executed = [];
    await assert.rejects(
      () =>
        bindStagingAliasForCert({
          expectedSha: PRE_FLOOR_SHA,
          deploymentId: DEPLOYMENT,
          deploymentUrl: ORIGIN,
          vercelOrgId: 'team_test',
          isAncestor: (older, newer) =>
            older === STAGING_ALIAS_FLOOR_SHA && newer === PRE_FLOOR_SHA
              ? false
              : true,
          execute(args) {
            executed.push(args);
            throw new Error('must not alias pre-floor Preview');
          },
        }),
      /lacks staging-alias floor/
    );
    assert.deepEqual(executed, []);
  });

  it('assertExpectedShaHasAliasFloor fails closed for pre-floor SHA', () => {
    assert.throws(
      () =>
        assertExpectedShaHasAliasFloor({
          expectedSha: PRE_FLOOR_SHA,
          ensureVisible: false,
          execute() {
            throw new Error('not ancestor');
          },
        }),
      /lacks staging-alias floor/
    );
  });

  it('deepens then allows a post-floor SHA under default ancestry', async () => {
    const executed = [];
    let fetches = 0;

    const result = await bindStagingAliasForCert({
      expectedSha: SHA,
      deploymentId: DEPLOYMENT,
      deploymentUrl: ORIGIN,
      vercelOrgId: 'team_test',
      execute(args) {
        executed.push(args);
        if (args[0] === 'git' && args[1] === 'fetch') {
          return '';
        }
        if (args[0] === 'git' && args[1] === 'merge-base') {
          if (args[2] === '--is-ancestor') {
            assert.equal(args[3], STAGING_ALIAS_FLOOR_SHA);
            assert.equal(args[4], SHA);
            return '';
          }
          return STAGING_ALIAS_FLOOR_SHA;
        }
        if (args[0] === './node_modules/.bin/vercel') {
          return { status: 0 };
        }
        throw new Error(`unexpected ${args.join(' ')}`);
      },
      fetchImpl: /** @type {typeof fetch} */ (
        /** @type {unknown} */ (
          async () => {
            fetches += 1;
            return {
              status: 200,
              redirected: false,
              url: 'https://staging.jov.ie/api/health/build-info',
              async text() {
                return JSON.stringify({
                  commitSha: SHA,
                  deploymentId: DEPLOYMENT,
                  environment: 'preview',
                });
              },
            };
          }
        )
      ),
      async sleep() {},
      attempts: 1,
      sleepMs: 0,
    });

    assert.ok(
      executed.some(
        args =>
          args[0] === 'git' &&
          args[1] === 'fetch' &&
          args.includes(STAGING_ALIAS_FLOOR_SHA) &&
          args.includes(SHA)
      )
    );
    assert.ok(executed.some(args => args[0] === './node_modules/.bin/vercel'));
    assert.equal(fetches, 1);
    assert.equal(result.commitSha, SHA);
  });

  it('deepens then still refuses a pre-floor SHA', async () => {
    const executed = [];

    await assert.rejects(
      () =>
        bindStagingAliasForCert({
          expectedSha: PRE_FLOOR_SHA,
          deploymentId: DEPLOYMENT,
          deploymentUrl: ORIGIN,
          vercelOrgId: 'team_test',
          execute(args) {
            executed.push(args);
            if (args[0] === 'git' && args[1] === 'fetch') {
              return '';
            }
            if (args[0] === 'git' && args[1] === 'merge-base') {
              if (args[2] === '--is-ancestor') {
                throw new Error('exit 1');
              }
              return 'some-common-ancestor';
            }
            throw new Error('must not alias pre-floor Preview');
          },
        }),
      /lacks staging-alias floor/
    );

    assert.ok(
      executed.some(
        args =>
          args[0] === 'git' &&
          args[1] === 'fetch' &&
          args.includes(STAGING_ALIAS_FLOOR_SHA) &&
          args.includes(PRE_FLOOR_SHA)
      )
    );
    assert.equal(
      executed.filter(args => args[0] === './node_modules/.bin/vercel').length,
      0
    );
  });

  it('fails closed when alias does not converge', async () => {
    await assert.rejects(
      () =>
        bindStagingAliasForCert({
          expectedSha: SHA,
          deploymentId: DEPLOYMENT,
          deploymentUrl: ORIGIN,
          vercelOrgId: 'team_test',
          isAncestor: () => true,
          execute() {
            return { status: 0 };
          },
          fetchImpl: /** @type {typeof fetch} */ (
            /** @type {unknown} */ (
              async () => ({
                status: 200,
                redirected: false,
                url: 'https://staging.jov.ie/api/health/build-info',
                async text() {
                  return JSON.stringify({
                    commitSha: 'ffffffffffffffffffffffffffffffffffffffff',
                    deploymentId: 'dpl_OtherTip',
                    environment: 'preview',
                  });
                },
              })
            )
          ),
          async sleep() {},
          attempts: 2,
          sleepMs: 0,
        }),
      /did not converge/
    );
  });
});
