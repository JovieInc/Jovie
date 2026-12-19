import { execFile, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { fetchBase } from '../../verified-result-reuse.mjs';
import {
  classifyTracePath,
  isTracedCommand,
  isTracedShellInvocation,
  shellCommandHead,
} from '../root-read-trace.mjs';
import {
  buildManifest,
  decideReuse,
  digestEntry,
  manifestHash,
  readJunitFiles,
  readTraceDir,
  renderReceipt,
  signManifest,
  verifySignature,
} from '../verified-result-reuse.mjs';

const PRELOAD = pathToFileURL(
  path.resolve(import.meta.dirname, '../root-read-trace.mjs')
).href;
const roots = [];

function fixtureRepo() {
  const root = mkdtempSync(path.join(tmpdir(), 'verified-reuse-'));
  roots.push(root);
  mkdirSync(path.join(root, 'apps/web/tests'), { recursive: true });
  mkdirSync(path.join(root, 'scripts/lib'), { recursive: true });
  mkdirSync(path.join(root, 'docs'), { recursive: true });
  writeFileSync(path.join(root, 'scripts/lib/policy.json'), '{"limit":1}');
  writeFileSync(
    path.join(root, 'scripts/lib/helper.mjs'),
    'export const value = 1;\n'
  );
  writeFileSync(path.join(root, 'scripts/lib/shared.json'), '{}');
  writeFileSync(path.join(root, 'docs/a.md'), 'a');
  writeFileSync(path.join(root, 'docs/unread.md'), 'never read');
  writeFileSync(path.join(root, 'apps/web/own.json'), '{}');
  return root;
}

function runTraced(root, script) {
  const traceDir = path.join(root, '.trace');
  writeFileSync(path.join(root, 'apps/web/probe.mjs'), script);
  execFileSync(process.execPath, ['probe.mjs'], {
    cwd: path.join(root, 'apps/web'),
    env: {
      ...process.env,
      NODE_OPTIONS: `--import=${PRELOAD}`,
      JOVIE_ROOT_READ_TRACE_DIR: traceDir,
      JOVIE_ROOT_READ_TRACE_ROOT: root,
      JOVIE_ROOT_READ_TRACE_PACKAGE: 'apps/web',
    },
    stdio: 'pipe',
  });
  return readTraceDir(traceDir);
}

const asFile = file =>
  `globalThis.__vitest_worker__ = { filepath: process.cwd() + '/${file}' };`;

const PROBE = `
import fs from 'node:fs';
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { value } from '../../scripts/lib/helper.mjs';
fs.readFileSync('../../scripts/lib/shared.json');
${asFile('tests/a.test.ts')}
fs.readFileSync('../../scripts/lib/policy.json');
fs.readdirSync('../../docs');
fs.existsSync('../../scripts/lib/absent.json');
fs.readFileSync('own.json');
await readFile('../../docs/a.md');
execFileSync(process.execPath, ['-e', "require('node:fs').statSync('../../docs/a.md')"]);
if (value !== 1) process.exit(1);
`;

const JUNIT = files =>
  `<testsuites>${files
    .map(
      ([name, time, failures = 0]) =>
        `<testsuite name="${name}" tests="1" failures="${failures}" errors="0" time="${time}"></testsuite>`
    )
    .join('')}</testsuites>`;

afterEach(() => {
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true });
});

describe('root read trace', () => {
  it('classifies only repository paths outside the package', () => {
    expect(classifyTracePath('/r/scripts/x.mjs', '/r', 'apps/web')).toBe(
      'scripts/x.mjs'
    );
    expect(classifyTracePath('/r/apps/web/x.ts', '/r', 'apps/web')).toBeNull();
    expect(classifyTracePath('/r/apps/webby/x.ts', '/r', 'apps/web')).toBe(
      'apps/webby/x.ts'
    );
    expect(
      classifyTracePath('/r/node_modules/a/index.js', '/r', 'apps/web')
    ).toBeNull();
    expect(classifyTracePath('/r/.git/HEAD', '/r', 'apps/web')).toBeNull();
    expect(classifyTracePath('/elsewhere/x', '/r', 'apps/web')).toBeNull();
  });

  it('treats only node, turbo and repo-independent commands as traceable children', () => {
    expect(isTracedCommand('node')).toBe(true);
    expect(isTracedCommand(process.execPath)).toBe(true);
    expect(isTracedCommand('/r/node_modules/.bin/vitest')).toBe(true);
    expect(isTracedCommand('turbo')).toBe(true);
    expect(isTracedCommand('ps')).toBe(true);
    expect(isTracedCommand('bash')).toBe(false);
    expect(isTracedCommand('git')).toBe(false);
    expect(shellCommandHead("node scripts/x.mjs '--flag=a b'")).toBe('node');
    expect(
      shellCommandHead(
        'node scripts/test-fast.mjs --pool\\=forks --shard\\=1/14'
      )
    ).toBe('node');
    expect(shellCommandHead('node a.mjs | grep x')).toBeNull();
    expect(shellCommandHead('node a.mjs \\')).toBeNull();
    expect(shellCommandHead('node a.mjs scripts/*.json')).toBeNull();
    expect(shellCommandHead('node "$(cat x)"')).toBeNull();
    expect(
      isTracedShellInvocation('sh', [
        '-c',
        'node scripts/test-fast.mjs --shard=1/14',
      ])
    ).toBe(true);
    expect(isTracedShellInvocation('bash', ['-c', 'git status'])).toBe(false);
    expect(isTracedShellInvocation('bash', ['script.sh'])).toBe(false);
  });

  it('attributes reads to the running test file and keeps harness reads shard-wide', () => {
    const root = fixtureRepo();
    const trace = runTraced(root, PROBE);
    expect([...trace.global.entries.keys()].sort()).toEqual([
      'path:scripts/lib/helper.mjs',
      'path:scripts/lib/shared.json',
    ]);
    // The node child spawned by the test file stays attributed to it.
    expect(
      [...trace.files.get('tests/a.test.ts').entries.keys()].sort()
    ).toEqual([
      'list:docs',
      'path:docs/a.md',
      'path:scripts/lib/absent.json',
      'path:scripts/lib/policy.json',
    ]);
    expect([...trace.global.opaque]).toEqual([]);
    expect(trace.processes.has('probe.mjs')).toBe(true);
  });

  it('marks non-node children opaque for the file that spawned them', () => {
    const root = fixtureRepo();
    const trace = runTraced(
      root,
      `import { spawnSync } from 'node:child_process'; ${asFile('tests/b.test.ts')} spawnSync('bash', ['-c', 'git status']);`
    );
    expect([...trace.files.get('tests/b.test.ts').opaque]).toEqual([
      'child_process.spawnSync:bash',
    ]);
  });

  it('flags a process that runs more than one test file', () => {
    const root = fixtureRepo();
    const trace = runTraced(
      root,
      `import fs from 'node:fs'; ${asFile('tests/a.test.ts')} fs.readFileSync('../../docs/a.md'); ${asFile('tests/b.test.ts')} fs.readFileSync('../../docs/a.md');`
    );
    expect([...trace.global.opaque]).toEqual(['multi-file-process']);
  });

  it('keeps promisified execFile resolving to stdout and stderr', async () => {
    const root = fixtureRepo();
    const trace = runTraced(
      root,
      `import { execFile } from 'node:child_process'; import { promisify } from 'node:util';
const result = await promisify(execFile)(process.execPath, ['-e', 'process.stdout.write("ok")']);
if (result.stdout !== 'ok' || typeof result.stderr !== 'string') process.exit(3);`
    );
    expect([...trace.global.opaque]).toEqual([]);
    expect(execFile).toBeTypeOf('function');
  });
});

describe('verified-result reuse decision', () => {
  const key = { invocation: 'inv', wiring: 'wire' };
  const junit = readJunitFiles([
    JUNIT([
      ['tests/a.test.ts', '2.5'],
      ['tests/c.test.ts', '1.0'],
    ]),
  ]);

  function baseManifest(root) {
    const trace = runTraced(root, PROBE);
    return buildManifest({
      root,
      trace,
      junit,
      target: '@jovie/web#test:fast',
      shard: '1/14',
      sha: 'a'.repeat(40),
      ...key,
    });
  }
  const decide = (base, root, overrides = {}) =>
    decideReuse({
      base,
      current: key,
      root,
      selectionMode: 'affected-and-web',
      headFiles: Object.keys(junit),
      ...overrides,
    });

  it('reuses every file when no traced input changed, even if unread files did', () => {
    const root = fixtureRepo();
    const base = baseManifest(root);
    writeFileSync(path.join(root, 'docs/unread.md'), 'edited');
    writeFileSync(path.join(root, 'scripts/lib/new-unrelated.mjs'), '');
    const decision = decide(base, root);
    expect(decision.verdict).toBe('would-reuse');
    expect(decision.reusable).toEqual(['tests/a.test.ts', 'tests/c.test.ts']);
  });

  it.each([
    [
      'edited read file',
      root =>
        writeFileSync(
          path.join(root, 'scripts/lib/policy.json'),
          '{"limit":2}'
        ),
      'path:scripts/lib/policy.json',
    ],
    [
      'created probed file',
      root => writeFileSync(path.join(root, 'scripts/lib/absent.json'), '{}'),
      'path:scripts/lib/absent.json',
    ],
    [
      'added file to listed dir',
      root => writeFileSync(path.join(root, 'docs/b.md'), 'b'),
      'list:docs',
    ],
  ])(
    'reruns only the file whose input changed after an %s',
    (_label, mutate, changedKey) => {
      const root = fixtureRepo();
      const base = baseManifest(root);
      mutate(root);
      const decision = decide(base, root);
      expect(decision.verdict).toBe('partial');
      expect(decision.mustRun).toEqual(['tests/a.test.ts']);
      expect(decision.reusable).toEqual(['tests/c.test.ts']);
      expect(decision.changed).toEqual([changedKey]);
    }
  );

  it('reruns the whole shard when a shard-wide input changed', () => {
    const root = fixtureRepo();
    const base = baseManifest(root);
    writeFileSync(
      path.join(root, 'scripts/lib/helper.mjs'),
      'export const value = 2;\n'
    );
    const decision = decide(base, root);
    expect(decision.verdict).toBe('must-run');
    expect(decision.mustRun).toEqual(['tests/a.test.ts', 'tests/c.test.ts']);
    expect(decision.reasons).toEqual(['1 shard-wide input(s) changed']);
  });

  it('reruns the whole shard without a base or when graph, invocation, wiring, membership or harness differ', () => {
    const root = fixtureRepo();
    const base = baseManifest(root);
    expect(decide(null, root).reasons).toEqual(['no verified base result']);
    expect(decide(base, root, { selectionMode: 'affected' }).verdict).toBe(
      'must-run'
    );
    expect(
      decide(base, root, { current: { ...key, invocation: 'other' } }).verdict
    ).toBe('must-run');
    expect(
      decide(base, root, { current: { ...key, wiring: 'other' } }).verdict
    ).toBe('must-run');
    expect(decide(base, root, { headFiles: ['tests/a.test.ts'] }).verdict).toBe(
      'must-run'
    );
    expect(
      decide(
        { ...base, global: { ...base.global, opaque: ['multi-file-process'] } },
        root
      ).verdict
    ).toBe('must-run');
  });

  it('always reruns a file whose trace is opaque', () => {
    const root = fixtureRepo();
    const base = baseManifest(root);
    base.files['tests/c.test.ts'].opaque = ['child_process.spawnSync:git'];
    const decision = decide(base, root);
    expect(decision.mustRun).toEqual(['tests/c.test.ts']);
    expect(decision.fileReasons['tests/c.test.ts']).toEqual([
      'opaque: child_process.spawnSync:git',
    ]);
  });

  it('digests missing, directory and file entries distinctly', () => {
    const root = fixtureRepo();
    expect(digestEntry(root, { kind: 'path', path: 'nope' })).toBe('missing');
    expect(digestEntry(root, { kind: 'path', path: 'docs' })).toBe('dir');
    expect(digestEntry(root, { kind: 'path', path: 'docs/a.md' })).toMatch(
      /^file:[a-f0-9]{64}$/
    );
    expect(digestEntry(root, { kind: 'list', path: 'docs' })).toMatch(
      /^list:[a-f0-9]{64}$/
    );
  });

  it('reads per-file JUnit outcomes', () => {
    expect(
      readJunitFiles([JUNIT([['tests/x &amp; y.test.ts', '1.5', 1]])])
    ).toEqual({
      'tests/x & y.test.ts': { seconds: 1.5, failed: true },
    });
  });

  it('signs manifests and rejects tampered bodies', () => {
    const hash = manifestHash({
      target: 't',
      shard: '1/14',
      sha: 'b'.repeat(40),
    });
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    const tag = signManifest(hash, '{"a":1}', 'secret');
    expect(verifySignature(hash, '{"a":1}', 'secret', tag)).toBe(true);
    expect(verifySignature(hash, '{"a":2}', 'secret', tag)).toBe(false);
    expect(verifySignature(hash, '{"a":1}', '', tag)).toBe(false);
  });

  it('verifies the base manifest only where the signing key is held (JOV-17604)', async () => {
    const sha = 'c'.repeat(40);
    const hash = manifestHash({ target: 't', shard: '1/14', sha });
    const body = '{"schema":1}';
    const respond = tag => async () =>
      new Response(body, { headers: tag ? { 'x-artifact-tag': tag } : {} });
    const previous = process.env.CF_TURBO_SIGNATURE_KEY;
    try {
      delete process.env.CF_TURBO_SIGNATURE_KEY;
      const candidate = await fetchBase('t', '1/14', sha, respond(null));
      expect(candidate.base).toEqual({ schema: 1 });
      expect(candidate.note).toMatch(/not checked/);

      process.env.CF_TURBO_SIGNATURE_KEY = 'secret';
      const signed = await fetchBase(
        't',
        '1/14',
        sha,
        respond(signManifest(hash, body, 'secret'))
      );
      expect(signed).toEqual({ base: { schema: 1 }, error: null, note: null });
      const forged = await fetchBase(
        't',
        '1/14',
        sha,
        respond(signManifest(hash, body, 'other'))
      );
      expect(forged.base).toBeNull();
      expect(forged.error).toBe('base manifest signature invalid');
      expect(await fetchBase('t', '1/14', sha, async () => null)).toEqual({
        base: null,
        error: null,
        note: null,
      });
    } finally {
      if (previous === undefined) delete process.env.CF_TURBO_SIGNATURE_KEY;
      else process.env.CF_TURBO_SIGNATURE_KEY = previous;
    }
  });

  it('flags a would-reuse file that failed as a soundness violation', () => {
    const root = fixtureRepo();
    const base = baseManifest(root);
    const decision = decide(base, root);
    const receipt = renderReceipt({
      shard: '1/14',
      target: 't',
      baseSha: 'b',
      headSha: 'h',
      decision,
      base,
      headJunit: { 'tests/c.test.ts': { seconds: 1, failed: true } },
      outcome: 'failure',
    });
    expect(receipt.violations).toEqual(['tests/c.test.ts']);
    expect(receipt.markdown).toContain('Soundness violation');
    expect(receipt.markdown).toContain(
      'would reuse 2 of 2 files (~3.5s of test time)'
    );
  });
});
