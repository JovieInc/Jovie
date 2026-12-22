import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { readGithubJson } from './lib/github-json-read.mjs';
import { cacheLivenessRunLists } from './lib/liveness-run-list-cache.mjs';

const apiUrl = 'https://api.github.test';
const repository = 'JovieInc/Jovie';
const url = `${apiUrl}/repos/${repository}/actions/workflows/ci.yml/runs?per_page=30`;
const body = { workflow_runs: [{ id: 1 }] };

test('liveness revalidates a restored run list with a rotated Actions token', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 0, 1) });
  const dir = await mkdtemp(join(tmpdir(), 'liveness-run-list-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const read = (token, fetchImpl, target = url) =>
    readGithubJson(target, {
      fetchImpl: cacheLivenessRunLists(
        fetchImpl,
        {
          JOVIE_API_STATE_DIR: dir,
          GITHUB_REPOSITORY: repository,
          GH_TOKEN: token,
        },
        apiUrl
      ),
      token,
      apiUrl,
    });

  assert.deepEqual(
    await read('first-token', (_, init) => {
      assert.equal(new Headers(init.headers).get('if-none-match'), null);
      return Response.json(body, { headers: { etag: '"same"' } });
    }),
    { ok: true, body }
  );
  assert.deepEqual(
    await read('rotated-token', (_, init) => {
      assert.equal(
        new Headers(init.headers).get('authorization'),
        'Bearer rotated-token'
      );
      assert.equal(new Headers(init.headers).get('if-none-match'), '"same"');
      return new Response(null, { status: 304 });
    }),
    { ok: true, body }
  );
  assert.deepEqual(
    await read('rotated-token', (_, init) => {
      if (new Headers(init.headers).has('authorization'))
        return new Response(null, { status: 403 });
      assert.equal(new Headers(init.headers).get('if-none-match'), null);
      return Response.json(body);
    }),
    { ok: true, body }
  );
  assert.deepEqual(
    await read(
      'rotated-token',
      (_, init) => {
        assert.equal(new Headers(init.headers).get('if-none-match'), null);
        return Response.json(body);
      },
      url.replace(repository, 'another/repo')
    ),
    { ok: true, body }
  );
});

test('liveness passes URL objects from the api-client through to other providers', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'liveness-run-list-'));
  try {
    const seen = [];
    const wrapped = cacheLivenessRunLists(
      async input => {
        seen.push(String(input));
        return Response.json({ deployments: [] });
      },
      {
        JOVIE_API_STATE_DIR: dir,
        GITHUB_REPOSITORY: repository,
        GH_TOKEN: 't',
      },
      apiUrl
    );
    const target = new URL('https://api.vercel.com/v6/deployments?limit=1');
    const response = await wrapped(target, { headers: {} });
    assert.equal(response.status, 200);
    assert.deepEqual(seen, [target.href]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
