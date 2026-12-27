import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { failureBody, upsertComment } from './visual-baseline-carry.mjs';

const run = { repository: 'JovieInc/Jovie', runId: '42', attempt: '1' };

const repoFile = path =>
  readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

test('failure body tells a broken page from an unapproved design and asks for no picture refresh', () => {
  const body = failureBody(run);
  assert.match(body, /PICTURE-BROKEN/);
  assert.match(body, /PICTURE-NEEDS-OK/);
  assert.match(body, /homepage-baseline-approval\.mjs digest/);
  assert.doesNotMatch(
    body,
    /approved_homepage_baselines|visual-baseline-adopt/
  );
  assert.match(body, /actions\/runs\/42\/attempts\/1/);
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
  assert.match(earlier.calls.at(-1).body, /picture check passes/);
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

test('classify names a verdict on the page apart from a capture error', async () => {
  const { classifyReport, classifyAnnotation, PICTURE_DIFFERS_TITLE } =
    await import('./visual-baseline-carry.mjs');
  const failed = message => ({ status: 'failed', errors: [{ message }] });
  const broken = failed(
    'Error: PICTURE-BROKEN 375px: no-main-action (nothing to press on the first screen)'
  );
  const needsOk = failed(
    'Error: PICTURE-NEEDS-OK 1440px: 41% of the first screen looks different, and no approval travels with this change'
  );
  const capture = failed('Error: page.goto: net::ERR_CONNECTION_REFUSED');
  const kind = (...results) =>
    classifyReport(report(...results), 'failure').kind;
  assert.equal(kind(broken), 'picture-differs');
  assert.equal(kind(needsOk), 'picture-differs');
  assert.equal(kind(capture, broken), 'picture-differs');
  assert.equal(kind(capture), 'capture-error');
  assert.equal(classifyReport(null, 'failure').kind, 'unreadable');
  assert.equal(classifyReport({ suites: [] }, 'failure').kind, 'unreadable');
  assert.equal(classifyReport(null, 'success').kind, 'match');
  assert.match(
    classifyAnnotation(classifyReport(report(broken), 'failure')),
    new RegExp(
      `^::error title=${PICTURE_DIFFERS_TITLE}::PICTURE-BROKEN 375px: `
    )
  );
  assert.match(
    classifyAnnotation(classifyReport(report(capture), 'failure')),
    /^::warning title=Homepage capture error::/
  );
});

test('the check throws the verdicts that classify reads', () => {
  const judge = repoFile('apps/web/tests/e2e/utils/picture-check.ts');
  assert.match(judge, /`PICTURE-BROKEN \$\{screen\}: /);
  assert.match(judge, /`PICTURE-NEEDS-OK \$\{screen\}: /);
});

test('the design-match job publishes the kind and only tells the author about a verdict on the page', () => {
  const workflow = repoFile('.github/workflows/design-match.yml');
  assert.match(workflow, /tests\/e2e\/picture-check\.spec\.ts/);
  assert.match(workflow, /--reporter=line,json$/m);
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
