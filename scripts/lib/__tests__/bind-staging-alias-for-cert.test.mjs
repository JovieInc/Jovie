import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  STAGING_ALIAS_FLOOR_SHA,
  assertExpectedShaHasAliasFloor,
  bindStagingAliasForCert,
} from '../bind-staging-alias-for-cert.mjs';

const SHA = '01cf688f3e7d0b9a4c2f1e8d7a6b5c4d3e2f1a0b';
const DEPLOYMENT = 'dpl_HPdKPqZkTestSameBuildPreview01';
const ORIGIN = 'https://jovie-3gzq428m1-jovie.vercel.app';
const PRE_FLOOR_SHA = 'd34250ddaff04c4b768a28168599fec3d36b4b2e';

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
          execute() {
            throw new Error('not ancestor');
          },
        }),
      /lacks staging-alias floor/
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
