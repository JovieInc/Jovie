import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'vitest';
import { classify } from '../../marketing-pr-lane.mjs';

const quiet = { log() {}, warn() {}, error() {} };
const response = (body, status = 200) => ({ status, json: () => body });

function fakeGitHub(files) {
  const calls = [];
  return {
    calls,
    rest: async (method, path, body) => {
      calls.push({ method, path, body });
      if (method === 'GET') {
        const page = Number(/[?&]page=(\d+)/.exec(path)[1]);
        return response(files.slice((page - 1) * 100, page * 100));
      }
      return response({});
    },
  };
}

function harness(pr) {
  const dir = mkdtempSync(join(tmpdir(), 'marketing-pr-lane-'));
  const eventPath = join(dir, 'event.json');
  const outputPath = join(dir, 'output');
  writeFileSync(eventPath, JSON.stringify({ pull_request: pr }));
  writeFileSync(outputPath, '');
  return {
    env: {
      GITHUB_EVENT_PATH: eventPath,
      GITHUB_OUTPUT: outputPath,
      GITHUB_REPOSITORY: 'JovieInc/Jovie',
    },
    output: () => readFileSync(outputPath, 'utf8'),
  };
}

const basePr = extra => ({
  number: 29400,
  state: 'open',
  draft: false,
  changed_files: 2,
  head: { ref: 'feat/hero', repo: { full_name: 'JovieInc/Jovie' } },
  labels: [],
  ...extra,
});

describe('classify', () => {
  test('labels a marketing-only PR and asks for a Green Enroll wake', async () => {
    const github = fakeGitHub([
      { filename: 'apps/web/app/(home)/page.tsx' },
      { filename: 'apps/web/components/marketing/Hero.tsx' },
    ]);
    const { env, output } = harness(basePr());
    const result = await classify({ env, github, log: quiet });
    assert.deepEqual(result.add, ['marketing-fast-track']);
    assert.equal(result.jump, true);
    assert.match(output(), /jump=true/);
    assert.deepEqual(
      github.calls
        .filter(item => item.method === 'POST')
        .map(item => item.body),
      [{ labels: ['marketing-fast-track'] }]
    );
  });

  test('a draft gets the label but no wake', async () => {
    const github = fakeGitHub([{ filename: 'docs/marketing/LANGUAGE.md' }]);
    const { env, output } = harness(basePr({ draft: true, changed_files: 1 }));
    const result = await classify({ env, github, log: quiet });
    assert.deepEqual(result.add, ['marketing-fast-track']);
    assert.equal(result.jump, false);
    assert.match(output(), /jump=false/);
  });

  test('a push that adds a non-marketing file removes the label', async () => {
    const github = fakeGitHub([
      { filename: 'apps/web/components/marketing/Hero.tsx' },
      { filename: 'apps/web/lib/db/schema.ts' },
    ]);
    const { env } = harness(
      basePr({ labels: [{ name: 'marketing-fast-track' }] })
    );
    const result = await classify({ env, github, log: quiet });
    assert.deepEqual(result.remove, ['marketing-fast-track']);
    assert.equal(result.jump, false);
    assert.ok(
      github.calls.some(
        item =>
          item.method === 'DELETE' &&
          item.path.endsWith('/labels/marketing-fast-track')
      )
    );
  });

  test('more files than the lane admits is never read or labeled', async () => {
    const github = fakeGitHub([]);
    const { env } = harness(basePr({ changed_files: 5000 }));
    const result = await classify({ env, github, log: quiet });
    assert.equal(result.classification.reason, 'too-many-files');
    assert.equal(github.calls.length, 0);
  });

  test('skips cross-repository PRs', async () => {
    const github = fakeGitHub([]);
    const { env } = harness(
      basePr({ head: { ref: 'x', repo: { full_name: 'fork/Jovie' } } })
    );
    assert.deepEqual(await classify({ env, github, log: quiet }), {
      skipped: true,
    });
  });
});
