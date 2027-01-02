import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import {
  cacheDir,
  isAskPreflight,
  jovieRoutes,
  readCiPin,
  resolveCiSource,
  runAskPreflight,
} from '../ask-preflight.mjs';

const SHA = 'a'.repeat(40);
const MATCHER = [
  "const ask = process.argv.slice(2).filter((a) => a !== '--json').join(' ');",
  "if (process.argv[1] === new URL(import.meta.url).pathname) console.log(JSON.stringify({ schema: 'company-preflight-result/v1', version: 'abc123def456', ask, catches: [{ id: 'capy-captain-model' }], routes: [{id: 'company', how: 'Shared check'}] }));",
  "export const render = (r) => 'Pre-flight ' + r.version + ': ' + r.catches.map((c) => c.id).join(',') + '\\n' + r.routes.map(x => x.how).join('\\n');",
].join('\n');
const FILES = {
  'canon/preflight/manifest.json': JSON.stringify({
    files: ['lib/preflight.mjs', 'canon/preflight/manifest.json'],
  }),
  'lib/preflight.mjs': MATCHER,
};

function repoWithPin(pin = '# ci-ref: ' + SHA) {
  const root = mkdtempSync(join(tmpdir(), 'ask-preflight-repo-'));
  mkdirSync(join(root, '.github/workflows'), { recursive: true });
  writeFileSync(
    join(root, '.github/workflows/company-guards.yml'),
    'name: x\n' + pin + '\n'
  );
  return root;
}

/** @param {Record<string, string>} [files] */
function fakeFetch(files = FILES) {
  const calls = [];
  const impl = async url => {
    calls.push(url);
    const path = url.replace(
      'https://raw.githubusercontent.com/JovieInc/ci/' + SHA + '/',
      ''
    );
    return path in files
      ? { ok: true, status: 200, text: async () => files[path] }
      : { ok: false, status: 404, text: async () => '' };
  };
  return { impl, calls };
}

describe('ask pre-flight loader', () => {
  it('reads the ci pin from company-guards.yml and fails loud without one', () => {
    assert.equal(readCiPin(repoWithPin()), SHA);
    assert.throws(() => readCiPin(repoWithPin('# no pin')), /no "# ci-ref/);
  });

  it('fetches every manifest file at the pinned SHA once, then reuses the cache', async () => {
    const env = {
      XDG_CACHE_HOME: mkdtempSync(join(tmpdir(), 'ask-preflight-cache-')),
    };
    const root = repoWithPin();
    const first = fakeFetch();
    const src = await resolveCiSource({ env, root, fetchImpl: first.impl });
    assert.deepEqual(src, { dir: cacheDir(SHA, env), ref: SHA });
    assert.equal(first.calls.length, 2);
    assert.equal(
      readFileSync(join(src.dir, 'lib/preflight.mjs'), 'utf8'),
      MATCHER
    );
    const second = fakeFetch();
    await resolveCiSource({ env, root, fetchImpl: second.impl });
    assert.equal(second.calls.length, 0);
  });

  it('says the pin bump is pending when the pinned ci has no pre-flight', async () => {
    const env = {
      XDG_CACHE_HOME: mkdtempSync(join(tmpdir(), 'ask-preflight-cache-')),
    };
    await assert.rejects(
      resolveCiSource({
        env,
        root: repoWithPin(),
        fetchImpl: fakeFetch({}).impl,
      }),
      /has no canon\/preflight\/manifest.json yet/
    );
  });

  it('runs the pinned matcher and prints the receipt with version and ci SHA', async () => {
    const env = {
      ...process.env,
      XDG_CACHE_HOME: mkdtempSync(join(tmpdir(), 'ask-preflight-cache-')),
      JOVIE_CI_DIR: '',
    };
    let out = '';
    const code = await runAskPreflight(['Put all the Capy captains on Opus'], {
      env,
      root: repoWithPin(),
      fetchImpl: fakeFetch().impl,
      stdout: t => {
        out += t;
      },
      stderr: () => {},
    });
    assert.equal(code, 0);
    assert.ok(out.includes('Pre-flight abc123def456: capy-captain-model'));
    assert.ok(
      out.includes(
        'Pre-flight receipt: abc123def456 · JovieInc/ci@' + SHA.slice(0, 12)
      )
    );
    let json = '';
    await runAskPreflight(['--json', 'Put the captains on Opus'], {
      env,
      root: repoWithPin(),
      fetchImpl: fakeFetch().impl,
      stdout: t => {
        json += t;
      },
      stderr: () => {},
    });
    assert.deepEqual(JSON.parse(json).ci, { repo: 'JovieInc/ci', ref: SHA });
  });

  it('adds scoped guidance to both outputs and preserves company routes', async t => {
    const root = repoWithPin();
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const env = { XDG_CACHE_HOME: root };
    async function preflight(ask, json = true) {
      let out = '';
      await runAskPreflight(json ? [ask, '--json'] : [ask], {
        root,
        env,
        fetchImpl: fakeFetch().impl,
        stdout: t => {
          out += t;
        },
      });
      return json ? JSON.parse(out).routes : out;
    }

    const ask = 'Fix Stripe webhook';
    const [company, stripe] = await preflight(ask);
    assert.equal(company.id, 'company');
    assert.ok(stripe);
    assert.match(stripe.how, /webhooks\.test-utils\.ts/);
    assert.match(stripe.how, /vitest run .*webhooks\.idempotency\.test\.ts/);
    assert.ok((await preflight(ask, false)).includes(stripe.how));

    assert.deepEqual(await preflight('Copy the file'), [company]);
  });

  it('routes engineering and writing asks without matching unrelated requests', () => {
    for (const request of [
      'Fix GitHub webhooks',
      'Add event delivery retries',
      'Change retry logic',
    ]) {
      const [route] = jovieRoutes(request);
      assert.match(route.how, /seed/);
      assert.match(route.how, /replay/i);
      assert.doesNotMatch(route.how, /stripe/i);
    }
    for (const request of [
      'Draft a creator bio',
      'Rewrite landing page copy',
      'Shorten this product line',
    ]) {
      const [route] = jovieRoutes(request);
      assert.match(route.how, /pnpm copy:check/);
      assert.match(route.how, /pnpm output:check/);
    }
    assert.equal(jovieRoutes('Fix webhooks and rewrite the hero').length, 2);
    for (const request of ['Check package delivery', 'Retry the deploy']) {
      assert.deepEqual(jovieRoutes(request), []);
    }
  });

  it('JOVIE_CI_DIR loads a local checkout and the receipt says local', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ask-preflight-ci-'));
    for (const [path, text] of Object.entries(FILES)) {
      mkdirSync(join(dir, path, '..'), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
    let out = '';
    await runAskPreflight(['--ask', 'deploy'], {
      env: { ...process.env, JOVIE_CI_DIR: dir },
      root: repoWithPin(),
      fetchImpl: () => {
        throw new Error('no fetch');
      },
      stdout: t => {
        out += t;
      },
      stderr: () => {},
    });
    assert.ok(out.includes('JovieInc/ci@local:' + dir));
  });

  it('routes free text to the ask pre-flight and paths to the content pre-flight', () => {
    assert.equal(
      isAskPreflight(['Put all captains on Opus'], () => false),
      true
    );
    assert.equal(
      isAskPreflight(['--ask', 'deploy'], () => false),
      true
    );
    assert.equal(
      isAskPreflight(['out/project'], () => false),
      false
    );
    assert.equal(
      isAskPreflight(['my project dir'], () => true),
      false
    );
    assert.equal(
      isAskPreflight([], () => false),
      false
    );
  });
});
