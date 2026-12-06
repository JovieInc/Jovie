// ci-lane: script-contract-node group=pr-visual-capture-workspace
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { verifyStagingAliasForCert } from '../verify-staging-alias-for-cert.mjs';

const SHA = 'a'.repeat(40);
const DEPLOYMENT = 'dpl_ExpectedPreview';
const URL = 'https://staging.jov.ie/api/health/build-info';
const exactPreview = {
  commitSha: SHA,
  deploymentId: DEPLOYMENT,
  environment: 'preview',
};
const otherPreview = {
  commitSha: 'b'.repeat(40),
  deploymentId: 'dpl_NewerPreview',
  environment: 'preview',
};

/** @returns {typeof fetch} */
function fetchBuildInfo(body, response = {}) {
  return async () =>
    /** @type {Response} */ (
      /** @type {unknown} */ ({
        status: 200,
        redirected: false,
        url: URL,
        async text() {
          return typeof body === 'string' ? body : JSON.stringify(body);
        },
        ...response,
      })
    );
}

const target = { expectedSha: SHA, deploymentId: DEPLOYMENT, attempts: 1 };

describe('verifyStagingAliasForCert', () => {
  it('accepts the already-bound Preview through a fresh read', async () => {
    const result = await verifyStagingAliasForCert({
      ...target,
      fetchImpl: async (url, options) => {
        assert.equal(url, URL);
        assert.equal(options?.method, 'GET');
        assert.equal(options?.redirect, 'manual');
        assert.equal(options?.credentials, 'omit');
        assert.equal(options?.cache, 'no-store');
        return fetchBuildInfo(exactPreview)(url, options);
      },
    });
    assert.deepEqual(result, {
      alias: 'staging.jov.ie',
      commitSha: SHA,
      deploymentId: DEPLOYMENT,
    });
  });

  for (const [name, fetchImpl] of [
    ['a different verified staging preview', fetchBuildInfo(otherPreview)],
    [
      'the same SHA on a different deployment',
      fetchBuildInfo({ ...exactPreview, deploymentId: 'dpl_Other' }),
    ],
    [
      'the production environment',
      fetchBuildInfo({ ...exactPreview, environment: 'production' }),
    ],
    [
      'a redirected response',
      fetchBuildInfo(exactPreview, { redirected: true }),
    ],
    [
      'a response for another URL',
      fetchBuildInfo(exactPreview, {
        url: 'https://jov.ie/api/health/build-info',
      }),
    ],
    ['a non-success response', fetchBuildInfo(exactPreview, { status: 503 })],
    ['an invalid response body', fetchBuildInfo('invalid JSON')],
    [
      'an oversized body',
      fetchBuildInfo(JSON.stringify(exactPreview) + ' '.repeat(8_192)),
    ],
    [
      'a transport error',
      async () => {
        throw new Error('unreachable');
      },
    ],
  ]) {
    it(`blocks certification on ${name}`, async () => {
      await assert.rejects(
        () =>
          verifyStagingAliasForCert({
            ...target,
            fetchImpl: /** @type {typeof fetch} */ (fetchImpl),
          }),
        /Checkout certification requires staging\.jov\.ie to serve exact Preview/
      );
    });
  }

  it('can observe the Staging Controller binding the expected Preview during the wait', async () => {
    const reads = [otherPreview, exactPreview];
    const delays = [];
    const result = await verifyStagingAliasForCert({
      ...target,
      attempts: 2,
      fetchImpl: (url, options) => fetchBuildInfo(reads.shift())(url, options),
      sleep: async delay => {
        delays.push(delay);
      },
    });
    assert.equal(result?.deploymentId, DEPLOYMENT);
    assert.deepEqual(delays, [4_000]);
    assert.equal(reads.length, 0);
  });

  it('skips Checkout when the staged Preview is a proven descendant', async () => {
    const result = await verifyStagingAliasForCert({
      ...target,
      fetchImpl: fetchBuildInfo(otherPreview),
      isDescendant: (baseSha, servedSha) => {
        assert.equal(baseSha, SHA);
        assert.equal(servedSha, otherPreview.commitSha);
        return true;
      },
    });
    assert.equal(result, null);
  });

  it('rejects malformed staging identity before looking up ancestry', async () => {
    await assert.rejects(
      () =>
        verifyStagingAliasForCert({
          ...target,
          fetchImpl: fetchBuildInfo({
            ...otherPreview,
            commitSha: [otherPreview.commitSha],
          }),
          isDescendant: () => assert.fail('unexpected ancestry lookup'),
        }),
      /Checkout certification requires staging\.jov\.ie to serve exact Preview/
    );
  });

  it('fails closed when the ancestry lookup is unavailable', async () => {
    await assert.rejects(
      () =>
        verifyStagingAliasForCert({
          ...target,
          fetchImpl: fetchBuildInfo(otherPreview),
          isDescendant: () => {
            throw new Error('compare unavailable');
          },
        }),
      /compare unavailable/
    );
  });

  it('rejects an incomplete expected identity before requesting build-info', async () => {
    await assert.rejects(
      () =>
        verifyStagingAliasForCert({
          ...target,
          deploymentId: 'missing',
          fetchImpl: async () => assert.fail('unexpected request'),
        }),
      /Exact same-build Preview identity is required/
    );
  });
});
