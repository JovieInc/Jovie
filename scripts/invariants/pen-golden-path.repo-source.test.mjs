import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { FIXTURE_SURFACES, fixtureRoot } from './pen-golden-path.fixture.mjs';
import { runGoldenPathPen } from './pen-golden-path.mjs';
import { locatePen, PEN_REPO_WORKSPACE } from './pen-workspace-source.mjs';

// Pen is canonical and lives in the repo: certification exports from the
// committed workspace, and only falls back to the file URL without one.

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

// JOV-16531: an archive made on a Mac carries a `._` metadata file beside each
// real one, and it sorts first when the manifest names a file not in there.
test('macOS metadata files in the archive are never opened as the design', async () => {
  const root = fixtureRoot();
  const out = join(root, 'out');
  const opened = [];
  const run = (cmd, args) => {
    if (cmd === 'tar') {
      const dir = args[args.indexOf('-C') + 1];
      writeFileSync(join(dir, '._studio.lib.pen'), '\0\x05\x16\x07Mac OS X');
      writeFileSync(join(dir, 'studio.lib.pen'), '{"v":"real"}');
    }
    if (args.includes('interactive'))
      opened.push(readFileSync(args[args.indexOf('--in') + 1], 'utf8'));
    return Buffer.from('');
  };
  await runGoldenPathPen({
    out,
    root,
    surfaceIds: FIXTURE_SURFACES,
    env: { PEN_CLI_KEY: 'k', PEN_GOLDEN_PATH_FILE_URL: 'https://r2.example/w' },
    run,
    fetchImpl: async () => new Response(new Uint8Array([0x1f, 0x8b, 0])),
    log: () => {},
  });
  assert.deepEqual(opened, ['{"v":"real"}']);

  rmSync(join(out, 'workspace', 'studio.lib.pen'));
  assert.equal(locatePen(join(out, 'workspace'), 'studio.lib.pen'), null);
});
