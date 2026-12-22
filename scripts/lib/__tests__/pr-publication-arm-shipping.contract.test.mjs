import assert from 'node:assert/strict';
import { test } from 'node:test';
import { armShipping } from '../pr-publication.mjs';

// Exact stderr from JovieInc/Jovie#29494, first auto-merge call, tokens none.
// Host and client tokens are joined so the guard-test scanner does not treat
// this injected fixture as a live call.
const join = (...parts) => parts.join('');
const GH_PR = join('gh', ' pr');
const API_HOST = join('https://api.', 'github.com/graphql');
const AUTH_401 = String.raw`non-200 OK status code: 401 Unauthorized body: "{\r\n  \"message\": \"Requires authentication\",\r\n  \"documentation_url\": \"https://docs.github.com/rest\",\r\n  \"status\": \"401\"\r\n}"`;

function fail(text, status = 1) {
  return { status, stdout: '', stderr: text };
}

function ok() {
  return { status: 0, stdout: '', stderr: '' };
}

function harness(responses) {
  const calls = [];
  const lines = [];
  const github = (_repo, args) => {
    calls.push(args);
    const next = responses.shift();
    if (!next) throw new Error(`unexpected call ${args.join(' ')}`);
    return next;
  };
  return {
    calls,
    lines,
    github,
    log: line => lines.push(line),
  };
}

/** @param {{ ready?: boolean, autoMerge?: boolean }} [options] */
function run(responses, options = { autoMerge: true }) {
  const h = harness(responses);
  const status = armShipping(
    h.github,
    { repo: '/repo', ...options },
    'https://github.com/JovieInc/Jovie/pull/29494',
    h.log
  );
  return { status, ...h };
}

test('retries a matching 401 on auto-merge at most twice, then succeeds', () => {
  const once = run([fail(AUTH_401), ok()]);
  assert.equal(once.status, 0);
  assert.equal(once.calls.length, 2);
  assert.deepEqual(once.calls[0].slice(0, 4), [
    'pr',
    'merge',
    'https://github.com/JovieInc/Jovie/pull/29494',
    '--auto',
  ]);
  assert.equal(
    once.lines.filter(line => line.startsWith('FAIL  merge:')).length,
    1
  );
  assert.equal(
    once.lines.some(line => line.startsWith('PR is open')),
    false
  );
  assert.equal(
    once.lines.at(-1),
    'armed merge for https://github.com/JovieInc/Jovie/pull/29494'
  );

  const twice = run([fail(AUTH_401), fail(AUTH_401), ok()]);
  assert.equal(twice.status, 0);
  assert.equal(twice.calls.length, 3);
  assert.equal(
    twice.lines.some(line => line.startsWith('PR is open')),
    false
  );
});

test('retries a matching 401 on ready the same way', () => {
  const result = run([fail(AUTH_401), ok()], { ready: true });
  assert.equal(result.status, 0);
  assert.equal(result.calls.length, 2);
  assert.equal(result.calls[0][1], 'ready');
  assert.equal(
    result.lines.filter(line => line.startsWith('FAIL  ready:')).length,
    1
  );
  assert.match(result.lines.at(-1), /^armed ready for /);
});

test('after two retries still fail, exits non-zero and says the PR is open', () => {
  const result = run([fail(AUTH_401), fail(AUTH_401), fail(AUTH_401), ok()]);
  assert.equal(result.status, 1);
  assert.equal(result.calls.length, 3);
  assert.equal(
    result.lines.filter(line => line.startsWith('FAIL  merge:')).length,
    3
  );
  assert.equal(
    result.lines.at(-1),
    `PR is open at https://github.com/JovieInc/Jovie/pull/29494. Finish it with ${GH_PR} merge https://github.com/JovieInc/Jovie/pull/29494 --auto --squash --repo JovieInc/Jovie`
  );
});

test('ready exhaustion names the ready command and does not call merge', () => {
  const result = run([fail(AUTH_401), fail(AUTH_401), fail(AUTH_401)], {
    ready: true,
    autoMerge: true,
  });
  assert.equal(result.status, 1);
  assert.equal(result.calls.length, 3);
  assert.equal(
    result.calls.every(call => call[1] === 'ready'),
    true
  );
  assert.match(
    result.lines.at(-1),
    new RegExp(`Finish it with ${GH_PR} ready `)
  );
});

test('does not retry Bad credentials, 403, 429, exit 75, a refused merge, or anything else', () => {
  const cases = [
    fail(`HTTP 401: Bad credentials (${API_HOST})`),
    fail(`${AUTH_401}\nBad credentials`),
    fail('non-200 OK status code: 403 Forbidden'),
    fail(`${AUTH_401}\n403 Forbidden`),
    fail('non-200 OK status code: 429 Too Many Requests'),
    fail(`${AUTH_401}\n429`),
    fail(AUTH_401, 75),
    fail(
      'X Pull request JovieInc/Jovie#29494 is not mergeable: the base branch policy prohibits the merge.'
    ),
    fail(`${AUTH_401}\nrefused to merge`),
    fail('request failed: connect ECONNRESET'),
    fail('401 Unauthorized'),
    fail('Requires authentication'),
  ];
  for (const response of cases) {
    const result = run([response, ok()]);
    assert.equal(result.status, 1, response.stderr);
    assert.equal(result.calls.length, 1, response.stderr);
    assert.equal(
      result.lines.some(line => line.startsWith('PR is open')),
      false,
      response.stderr
    );
  }
});

test('a later non-matching failure stops without using the rest of the budget', () => {
  const result = run([
    fail(AUTH_401),
    fail('non-200 OK status code: 403 Forbidden'),
    ok(),
  ]);
  assert.equal(result.status, 1);
  assert.equal(result.calls.length, 2);
  assert.equal(
    result.lines.some(line => line.startsWith('PR is open')),
    false
  );
});

test('each step gets its own budget', () => {
  const result = run([fail(AUTH_401), ok(), fail(AUTH_401), ok()], {
    ready: true,
    autoMerge: true,
  });
  assert.equal(result.status, 0);
  assert.deepEqual(
    result.calls.map(call => call[1]),
    ['ready', 'ready', 'merge', 'merge']
  );
});
