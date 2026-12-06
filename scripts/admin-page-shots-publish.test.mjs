// ci-lane: script-contract-node
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { load as yamlLoad } from 'js-yaml';
import {
  assertNotPubliclyReadable,
  issueDescription,
  publishShots,
} from './admin-page-shots-publish.mjs';

/** @param {unknown} fn @returns {typeof fetch} */
const asFetch = fn => /** @type {typeof fetch} */ (fn);

const ASSET = 'https://uploads.linear.app/ws/abc/def';
const UPLOAD = 'https://storage.example.test/signed-put';
const WORKFLOW = '.github/workflows/admin-page-shots.yml';

function shotsDir() {
  const dir = mkdtempSync(join(tmpdir(), 'admin-shots-'));
  writeFileSync(join(dir, 'p-desktop.png'), Buffer.from([0x89, 0x50]));
  writeFileSync(join(dir, 'p-phone.png'), Buffer.from([0x89, 0x50]));
  writeFileSync(
    join(dir, 'manifest.json'),
    JSON.stringify({
      origin: 'https://jov.ie',
      shots: [
        {
          path: '/app/book-preview?author=A',
          size: 'desktop',
          file: 'p-desktop.png',
        },
        {
          path: '/app/book-preview?author=A',
          size: 'phone',
          file: 'p-phone.png',
        },
      ],
    })
  );
  return dir;
}

/** Fake Linear + storage. `assetStatus` is what an anonymous GET of a picture returns. */
function fakeNetwork(assetStatus) {
  const calls = [];
  const json = body => ({
    ok: true,
    status: 200,
    text: async () => JSON.stringify(body),
  });
  const fetchImpl = async (url, init = {}) => {
    const query =
      url === 'https://api.linear.app/graphql'
        ? JSON.parse(init.body).query
        : '';
    calls.push({ url: String(url), method: init.method, query });
    if (query) {
      if (query.includes('fileUpload'))
        return json({
          data: {
            fileUpload: {
              success: true,
              uploadFile: { uploadUrl: UPLOAD, assetUrl: ASSET, headers: [] },
            },
          },
        });
      if (query.includes('AdminPageShotIssue'))
        return json({ data: { issues: { nodes: [] } } });
      if (query.includes('issueCreate'))
        return json({
          data: {
            issueCreate: { success: true, issue: { identifier: 'JOV-1' } },
          },
        });
      throw new Error(`unexpected query ${query.slice(0, 40)}`);
    }
    if (url === UPLOAD) return { ok: true, status: 200 };
    if (url === ASSET) return { ok: assetStatus < 400, status: assetStatus };
    throw new Error(`unexpected url ${url}`);
  };
  return { calls, fetchImpl: asFetch(fetchImpl) };
}

const env = {
  LINEAR_COOLDOWN_STATE_DIR: mkdtempSync(join(tmpdir(), 'cool-')),
  LINEAR_COOLDOWN_FALLBACK_DIR: mkdtempSync(join(tmpdir(), 'cool-fb-')),
};

test('leak eval: a picture readable without sign-in fails the run', async () => {
  for (const status of [200, 206, 301, 302]) {
    const result = await assertNotPubliclyReadable(
      ASSET,
      asFetch(async () => ({ status }))
    );
    assert.equal(result.ok, false, `status ${status} must count as public`);
  }
});

test('leak eval: "could not check" is not "private"', async () => {
  const result = await assertNotPubliclyReadable(
    ASSET,
    asFetch(async () => {
      throw new Error('offline');
    })
  );
  assert.deepEqual(result, { ok: false, reason: 'leak_check_transport' });
});

test('leak eval: a picture that needs sign-in passes', async () => {
  for (const status of [401, 403, 404]) {
    const result = await assertNotPubliclyReadable(
      ASSET,
      asFetch(async () => ({ status }))
    );
    assert.equal(result.ok, true);
  }
});

test('leak eval sends no credentials', async () => {
  /** @type {any} */
  let seen = {};
  await assertNotPubliclyReadable(
    ASSET,
    asFetch(async (/** @type {unknown} */ _url, /** @type {any} */ init) => {
      seen = init;
      return { status: 401 };
    })
  );
  assert.deepEqual(seen.headers, {});
  assert.equal(seen.redirect, 'manual');
});

test('a leaked picture stops the run before any issue links it', async () => {
  const { calls, fetchImpl } = fakeNetwork(200);
  const result = await publishShots({
    dir: shotsDir(),
    runUrl: 'https://github.com/x/y/actions/runs/1',
    apiKey: 'lin_test',
    fetchImpl,
    env,
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'leak_check_public_200');
  assert.equal(
    calls.some(call =>
      /AdminPageShotIssue|issueCreate|issueUpdate/u.test(call.query)
    ),
    false,
    'no issue may be found, created or updated after a leak'
  );
  assert.deepEqual(result.pages, []);
});

test('private pictures land on one issue per page', async () => {
  const { fetchImpl } = fakeNetwork(401);
  const result = await publishShots({
    dir: shotsDir(),
    runUrl: 'https://github.com/x/y/actions/runs/1',
    apiKey: 'lin_test',
    fetchImpl,
    env,
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.pages, [
    { path: '/app/book-preview?author=A', identifier: 'JOV-1', count: 2 },
  ]);
});

test('a missing manifest or picture fails loudly', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'admin-shots-empty-'));
  const { fetchImpl } = fakeNetwork(401);
  const result = await publishShots({
    dir,
    runUrl: 'r',
    apiKey: 'k',
    fetchImpl,
    env,
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'manifest_missing');
});

test('the issue body names each size and the run', () => {
  const body = issueDescription(
    '/app/book-preview?author=A',
    [{ size: 'desktop', assetUrl: ASSET }],
    'https://run'
  );
  assert.match(body, /!\[desktop\]\(https:\/\/uploads\.linear\.app/u);
  assert.match(body, /https:\/\/run/u);
});

test('leak eval: the workflow never publishes a picture from this public repo', () => {
  const text = readFileSync(WORKFLOW, 'utf8');
  const workflow = /** @type {any} */ (yamlLoad(text));
  assert.deepEqual(Object.keys(workflow.on), ['workflow_dispatch']);
  assert.deepEqual(workflow.permissions, { contents: 'read' });
  const job = workflow.jobs.shots;
  assert.match(job.if, /github\.ref == 'refs\/heads\/main'/u);
  for (const step of job.steps) {
    const uses = String(step.uses ?? '');
    assert.doesNotMatch(
      uses,
      /upload-artifact|upload-safe-playwright-artifact|upload-pages/u
    );
  }
  const run = job.steps.map(step => String(step.run ?? '')).join('\n');
  assert.match(run, /shots_dir="\$RUNNER_TEMP\//u);
  assert.match(run, /trap 'rm -rf "\$shots_dir"/u);
  const summary = run.slice(run.indexOf('GITHUB_STEP_SUMMARY') - 400);
  assert.doesNotMatch(
    summary,
    /\.png|assetUrl|!\[|base64|uploads\.linear\.app/u
  );
  assert.doesNotMatch(run, /git (add|commit|push)/u);
  // The capture process never sees the Linear key, and neither key leaves CI.
  assert.match(run, /env -u DOPPLER_TOKEN -u LINEAR_API_KEY/u);
});
