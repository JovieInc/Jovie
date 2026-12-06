// ci-lane: script-contract-node
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { BRIEF_DIR, MANIFEST, runGoldenPathPen } from './pen-golden-path.mjs';
import { PEN_REPO_WORKSPACE } from './pen-workspace-source.mjs';

// Pen is canonical and lives in the repo: certification exports from the
// committed workspace, and only falls back to the file URL without one.
const FIXTURE_SURFACES = ['signup-signin', 'checkout'];

function fixtureRoot() {
  const root = mkdtempSync(join(tmpdir(), 'pen-gp-repo-'));
  mkdirSync(join(root, 'docs/pen-stills/golden-path'), { recursive: true });
  mkdirSync(join(root, BRIEF_DIR), { recursive: true });
  writeFileSync(join(root, BRIEF_DIR, 'request-access.md'), '# Brief\n');
  const frame = (sectionId, penNodeId, route) => ({
    sectionId,
    penNodeId,
    fileHash: null,
    stillPath: `docs/pen-stills/golden-path/${sectionId.replace('/', '.')}.png`,
    viewport: 1440,
    mode: 'dark',
    route,
    status: 'active',
  });
  writeFileSync(
    join(root, MANIFEST),
    JSON.stringify({
      schema: 'pen-still-manifest/v1',
      penFile: { name: 'canonical.lib.pen' },
      frames: [
        frame('signup-signin/signin', 'oaz9c', '/signin'),
        frame('signup-signin/request-access', 'pending-no-design', '/waitlist'),
        frame('checkout/pricing', 'hLRZB', '/pricing'),
      ],
    })
  );
  return root;
}

function withRepoWorkspace(root, files) {
  for (const [name, body] of Object.entries(files)) {
    const path = join(root, PEN_REPO_WORKSPACE, name);
    mkdirSync(join(path, '..'), { recursive: true });
    writeFileSync(path, body);
  }
}

test('the committed Pen workspace is the source: no download and no file URL needed', async () => {
  const root = fixtureRoot();
  withRepoWorkspace(root, {
    'canonical.lib.pen': '{"v":"repo"}',
    'hero-studies/bloom.glsl': 'void main() {}',
  });
  const out = join(root, 'out');
  const lines = [];
  const seen = [];
  const result = await runGoldenPathPen({
    out,
    root,
    surfaceIds: FIXTURE_SURFACES,
    env: { PEN_CLI_KEY: 'k' },
    accepted: [],
    run: (cmd, args, opts = {}) => {
      if (args.includes('interactive')) {
        seen.push(readFileSync(args[args.indexOf('--in') + 1], 'utf8'));
        // The shader beside the .pen resolves from the export's cwd.
        assert.ok(existsSync(join(opts.cwd, 'hero-studies/bloom.glsl')));
      }
      return Buffer.from('');
    },
    fetchImpl: async () => assert.fail('the repo workspace needs no download'),
    log: line => lines.push(line),
  });
  assert.deepEqual(result.skipped, []);
  assert.deepEqual(seen, ['{"v":"repo"}']);
  assert.ok(lines.includes(`Pen source: repo ${PEN_REPO_WORKSPACE}`));
  // The committed file is never written: the export ran on a copy.
  assert.equal(
    readFileSync(join(root, PEN_REPO_WORKSPACE, 'canonical.lib.pen'), 'utf8'),
    '{"v":"repo"}'
  );
});

test('a changed asset in the committed workspace changes the export cache key', async () => {
  const keyFor = async shader => {
    const root = fixtureRoot();
    withRepoWorkspace(root, {
      'canonical.lib.pen': '{"v":"repo"}',
      'hero-studies/bloom.glsl': shader,
    });
    const result = await runGoldenPathPen({
      out: join(root, 'out'),
      root,
      surfaceIds: FIXTURE_SURFACES,
      env: { PEN_CLI_KEY: 'k' },
      accepted: [],
      fetchOnly: true,
      run: () => Buffer.from(''),
      fetchImpl: async () => assert.fail('no download'),
      log: () => {},
    });
    return result.cacheKey;
  };
  assert.equal(await keyFor('a'), await keyFor('a'));
  assert.notEqual(await keyFor('a'), await keyFor('b'));
});

test('without a committed .pen it falls back to the file URL and says so', async () => {
  const root = fixtureRoot();
  withRepoWorkspace(root, { 'README.md': '# Pen workspace\n' });
  const lines = [];
  const noUrl = await runGoldenPathPen({
    out: join(root, 'out'),
    root,
    surfaceIds: FIXTURE_SURFACES,
    env: { PEN_CLI_KEY: 'k' },
    run: () => assert.fail('nothing may run'),
    log: () => {},
  });
  assert.deepEqual(noUrl.skipped, ['PEN_GOLDEN_PATH_FILE_URL']);
  await runGoldenPathPen({
    out: join(root, 'out'),
    root,
    surfaceIds: FIXTURE_SURFACES,
    env: { PEN_CLI_KEY: 'k', PEN_GOLDEN_PATH_FILE_URL: 'https://r2.example/w' },
    accepted: [],
    fetchOnly: true,
    run: () => Buffer.from(''),
    fetchImpl: async () => new Response('{"v":"url"}'),
    log: line => lines.push(line),
  });
  assert.ok(
    lines.some(l =>
      l.startsWith('Pen source: PEN_GOLDEN_PATH_FILE_URL, because')
    )
  );
});
