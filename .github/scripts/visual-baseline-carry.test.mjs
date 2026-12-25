import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { protectedBaselineReason } from '../../scripts/invariants/pen-diff-lib.mjs';
import {
  failureBody,
  REFRESH_COMMAND,
  upsertComment,
} from './visual-baseline-carry.mjs';

const run = { repository: 'JovieInc/Jovie', runId: '42', attempt: '1' };

const repoFile = path =>
  readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

test('failure body names the approved homepage route, not the adopt tool that refuses it', () => {
  const body = failureBody(run);
  assert.ok(body.includes(REFRESH_COMMAND));
  assert.match(body, /homepage-baseline-approval\.mjs digest/);
  assert.doesNotMatch(body, /node scripts\/visual-baseline-adopt\.mjs/);
  assert.match(body, /actions\/runs\/42\/attempts\/1/);
});

test('the named route exists, and the adopt tool still refuses homepage pictures', () => {
  assert.match(
    repoFile('.github/workflows/visual-regression.yml'),
    /^ {6}approved_homepage_baselines:$/m
  );
  assert.ok(
    protectedBaselineReason(
      'apps/web/tests/e2e/__snapshots__/visual-regression.spec.ts/homepage-1440.png',
      JSON.parse(repoFile('docs/design-system/pen-bindings.json')),
      JSON.parse(repoFile('scripts/invariants/pen-diff.config.json'))
    )
  );
});

function fakeApi(comments) {
  const calls = [];
  const request = async (path, opts = {}) => {
    calls.push({ path, method: opts.method ?? 'GET', body: opts.body?.body });
    return opts.method ? {} : comments;
  };
  return { calls, request };
}

test('posts once on failure, then edits the same comment', async () => {
  const fresh = fakeApi([]);
  assert.equal(
    await upsertComment({
      repository: run.repository,
      pr: 7,
      failed: true,
      run,
      request: fresh.request,
    }),
    'posted'
  );
  assert.equal(fresh.calls.at(-1).method, 'POST');
  const again = fakeApi([
    { id: 9, body: '<!-- visual-baseline-carry -->\nold' },
  ]);
  assert.equal(
    await upsertComment({
      repository: run.repository,
      pr: 7,
      failed: true,
      run,
      request: again.request,
    }),
    'updated'
  );
  assert.equal(
    again.calls.at(-1).path,
    '/repos/JovieInc/Jovie/issues/comments/9'
  );
});

test('a pass resolves an earlier comment and stays silent otherwise', async () => {
  const quiet = fakeApi([{ id: 1, body: 'unrelated' }]);
  assert.equal(
    await upsertComment({
      repository: run.repository,
      pr: 7,
      failed: false,
      run,
      request: quiet.request,
    }),
    'none'
  );
  assert.equal(quiet.calls.length, 1);
  const earlier = fakeApi([
    { id: 2, body: '<!-- visual-baseline-carry -->\nx' },
  ]);
  assert.equal(
    await upsertComment({
      repository: run.repository,
      pr: 7,
      failed: false,
      run,
      request: earlier.request,
    }),
    'updated'
  );
  assert.match(earlier.calls.at(-1).body, /matches/);
});

function report(...results) {
  return {
    suites: [
      {
        specs: [],
        suites: results.map((result, index) => ({
          specs: [
            {
              title: `homepage shot ${index}`,
              tests: [{ status: 'unexpected', results: [result] }],
            },
          ],
        })),
      },
    ],
  };
}

test('classify names a real picture difference apart from a capture error', async () => {
  const { classifyReport, classifyAnnotation, PICTURE_DIFFERS_TITLE } =
    await import('./visual-baseline-carry.mjs');
  const differs = {
    status: 'failed',
    errors: [
      {
        message:
          'Error: 1200 pixels (ratio 0.02 of all image pixels) are different.',
      },
    ],
  };
  const capture = {
    status: 'failed',
    errors: [{ message: 'Error: Unable to capture screenshot' }],
  };
  const unstable = {
    status: 'failed',
    errors: [
      {
        message:
          'Failed to take two consecutive stable screenshots.\n12 pixels (ratio 0.01 of all image pixels) are different.',
      },
    ],
  };
  assert.equal(
    classifyReport(report(differs), 'failure').kind,
    'picture-differs'
  );
  assert.equal(
    classifyReport(report(capture, differs), 'failure').kind,
    'picture-differs'
  );
  assert.equal(
    classifyReport(report(capture), 'failure').kind,
    'capture-error'
  );
  assert.equal(
    classifyReport(report(unstable), 'failure').kind,
    'capture-error'
  );
  assert.equal(classifyReport(null, 'failure').kind, 'unreadable');
  assert.equal(classifyReport({ suites: [] }, 'failure').kind, 'unreadable');
  assert.equal(classifyReport(null, 'success').kind, 'match');
  assert.match(
    classifyAnnotation(classifyReport(report(differs), 'failure')),
    new RegExp(`^::error title=${PICTURE_DIFFERS_TITLE}::homepage shot 0 `)
  );
  assert.match(
    classifyAnnotation(classifyReport(report(capture), 'failure')),
    /^::warning title=Homepage capture error::/
  );
});

test('the design-match job publishes the kind and only tells the author to carry a real difference', () => {
  const workflow = repoFile('.github/workflows/design-match.yml');
  assert.match(workflow, /--reporter=line,json --grep homepage/);
  assert.match(workflow, /visual-baseline-carry\.mjs classify/);
  assert.match(
    workflow,
    /if: failure\(\) && steps\.classify\.outputs\.kind == 'picture-differs'/
  );
  assert.match(
    workflow,
    /COMPARE_KIND: \$\{\{ needs\.homepage-snapshot\.outputs\.kind \}\}/
  );
});
