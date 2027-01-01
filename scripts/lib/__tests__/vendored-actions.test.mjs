import { spawnSync } from 'node:child_process';
import {
  appendFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, win32 } from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import {
  checkVendored,
  loadManifest,
  minifyBundle,
  pinConsumerUpdates,
  stripBuildDirectives,
  VENDOR_ROOT,
  workflowPins,
} from '../../vendor-actions.mjs';

const repoRoot = resolve(import.meta.dirname, '../../..');
const composite = readFileSync(
  resolve(repoRoot, '.github/actions/setup-node-pnpm/action.yml'),
  'utf8'
);

function sandbox() {
  const root = mkdtempSync(join(tmpdir(), 'vendored-actions-'));
  for (const dir of ['.github/workflows', '.github/actions'])
    cpSync(resolve(repoRoot, dir), join(root, dir), { recursive: true });
  const consumer = 'packages/jovie-cli/scripts/npm-publish-workflow.test.ts';
  mkdirSync(dirname(join(root, consumer)), { recursive: true });
  cpSync(resolve(repoRoot, consumer), join(root, consumer));
  return root;
}

describe('vendored actions (JOV-8754)', () => {
  it.each(['..\\outside', 'D:\\outside'])(
    'rejects the Windows consumer escape %s before reading it',
    file => {
      expect(() =>
        pinConsumerUpdates(
          'C:\\repo',
          { pinConsumers: [file] },
          'a'.repeat(40),
          win32
        )
      ).toThrow('inside the repository');
    }
  );

  it('synchronizes exact pin consumers and detects stale or missing consumers', () => {
    const root = sandbox();
    try {
      const action = loadManifest(root).actions.find(
        item => item.dir === 'pnpm-action-setup'
      );
      const next = 'a'.repeat(40);
      const updates = pinConsumerUpdates(root, action, next);
      expect(updates).toHaveLength(2);
      for (const update of updates) {
        expect(readFileSync(update.path, 'utf8')).toContain(
          `${action.repo}@${action.sha}`
        );
        expect(update.source).toContain(`${action.repo}@${next}`);
        expect(update.source).not.toContain(`${action.repo}@${action.sha}`);
        writeFileSync(update.path, update.source);
      }
      expect(
        checkVendored(root).filter(problem => problem.includes('expected only'))
      ).toHaveLength(1);
      expect(pinConsumerUpdates(root, { ...action, sha: next }, next)).toEqual(
        updates
      );
      for (const update of updates) writeFileSync(update.path, 'no pin here');
      expect(() => pinConsumerUpdates(root, action, next)).toThrow(
        'expected only'
      );
      expect(() =>
        pinConsumerUpdates(
          root,
          { ...action, pinConsumers: ['../outside'] },
          next
        )
      ).toThrow('inside the repository');
      expect(
        pinConsumerUpdates(root, { ...action, pinConsumers: undefined }, next)
      ).toEqual([]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('removes build directives without changing runtime strings, tokens or licenses', () => {
    const lint = ['eslint', 'disable-next-line'].join('-');
    const type = ['@ts', 'ignore'].join('-');
    const source = [
      '/*! MIT license: preserve this notice */',
      `// ${lint} no-console`,
      `const literal = "// ${lint}";`,
      `const template = \`/* ${type} */\`;`,
      `const regex = /https?:\\/\\//; // ${lint}`,
      `const value = 1/* ${lint} */+2;`,
      `if (value) { /* ${lint} */`,
      `  // ${type}`,
      `  globalThis.result = [literal, template, regex.test('https://example.com'), value];`,
      '}',
      '',
    ].join('\n');
    const output = stripBuildDirectives(source);
    expect(output).toContain('/*! MIT license: preserve this notice */');
    expect(output).toContain(`"// ${lint}"`);
    expect(output).toContain(`\`/* ${type} */\``);
    expect(output.split('\n')).toHaveLength(source.split('\n').length);
    expect(output).not.toContain(`// ${type}`);
    expect(output).not.toContain(`// ${lint} no-console`);
    expect(output).not.toContain(`/* ${lint} */`);
    const before = {};
    const after = {};
    runInNewContext(source, before);
    runInNewContext(output, after);
    expect(after.result).toEqual(before.result);
    expect(stripBuildDirectives(output)).toBe(output);
    expect(() => stripBuildDirectives('const = ;')).toThrow(
      'invalid vendored JavaScript'
    );
  });

  it('requires known processing and original upstream hashes for processed actions', () => {
    const root = sandbox();
    try {
      const manifest = loadManifest(root);
      const cache = manifest.actions.find(
        action => action.dir === 'actions-cache'
      );
      cache.processing = 'unknown/v1';
      delete cache.upstreamFiles.LICENSE;
      writeFileSync(
        join(root, VENDOR_ROOT, 'manifest.json'),
        JSON.stringify(manifest)
      );
      expect(checkVendored(root)).toContain(
        'actions-cache: unknown processing unknown/v1'
      );
      expect(checkVendored(root)).toContain(
        'actions-cache/LICENSE: missing upstream hash'
      );
      const refreshed = spawnSync(
        process.execPath,
        [
          resolve(repoRoot, 'scripts/vendor-actions.mjs'),
          '--refresh',
          'actions-cache',
        ],
        { cwd: root, encoding: 'utf8', env: { ...process.env, PATH: '' } }
      );
      expect(refreshed.status).toBe(1);
      expect(refreshed.stderr).toContain('unknown processing unknown/v1');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('match the manifest byte for byte and the SHAs the workflows pin', () => {
    expect(checkVendored(repoRoot)).toEqual([]);
    const pins = workflowPins(repoRoot);
    for (const action of loadManifest(repoRoot).actions)
      expect(pins.get(action.repo), action.repo).toEqual(new Set([action.sha]));
  });

  // JOV-18435 added actions/download-artifact@036e459b... # v7.0.2 to
  // pr-size-guard.yml. That SHA does not exist on actions/download-artifact
  // (GitHub 422), so every merge group's Workflow Load Guard died at
  // "Prepare all required actions" before any step ran. Vendored actions
  // already refuse mixed SHAs; download-artifact is not vendored, so pin
  // uniqueness has to live here.
  it('pins actions/download-artifact to one SHA across workflows', () => {
    expect(workflowPins(repoRoot).get('actions/download-artifact')).toEqual(
      new Set(['9000827ccba6bdab643e8b6fd33ac0654aef8333'])
    );
  });

  it('serve the setup-node-pnpm composite with no remote nested pnpm or cache action', () => {
    expect(composite).toContain(
      'uses: ./.github/actions/vendor/pnpm-action-setup'
    );
    expect(composite).toContain(
      'uses: ./.github/actions/vendor/actions-cache/restore'
    );
    expect(composite).toContain(
      'uses: ./.github/actions/vendor/actions-cache/save'
    );
    expect(composite).not.toMatch(/uses:\s+pnpm\/action-setup@/);
    expect(composite).not.toMatch(/uses:\s+actions\/cache(\/restore|\/save)?@/);
  });

  it('flags a tampered file, an unlisted file and a stale pin', () => {
    const root = sandbox();
    try {
      const [cache] = loadManifest(root).actions.filter(
        action => action.dir === 'actions-cache'
      );
      appendFileSync(
        join(root, VENDOR_ROOT, 'actions-cache/dist/restore-only/index.js'),
        '\n// tampered\n'
      );
      writeFileSync(join(root, VENDOR_ROOT, 'actions-cache/extra.js'), 'x');
      const workflow = join(root, '.github/workflows/zz-bump.yml');
      const bumped = `${'a'.repeat(40)}`;
      writeFileSync(
        workflow,
        `steps:\n  - uses: actions/cache/restore@${bumped}\n`
      );
      const problems = checkVendored(root);
      expect(problems).toContain(
        'actions-cache/dist/restore-only/index.js: hash mismatch'
      );
      expect(problems).toContain(
        '.github/actions/vendor/actions-cache/extra.js: not in manifest'
      );
      expect(
        problems.some(problem =>
          problem.startsWith(
            `actions-cache: vendored ${cache.repo}@${cache.sha} but workflows pin @${bumped}`
          )
        )
      ).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('flags a single conflicting workflow pin even while most pins match', () => {
    const root = sandbox();
    try {
      const bumped = 'a'.repeat(40);
      writeFileSync(
        join(root, '.github/workflows/zz-single-bump.yml'),
        `steps:\n  - uses: actions/cache/restore@${bumped}\n`
      );
      expect(
        checkVendored(root).some(problem =>
          problem.includes(`but workflows pin @${bumped}`)
        )
      ).toBe(true);
      const checked = spawnSync(
        process.execPath,
        [resolve(repoRoot, 'scripts/vendor-actions.mjs'), '--check'],
        { cwd: root, encoding: 'utf8' }
      );
      expect(checked.status).toBe(1);
      expect(checked.stderr).toContain(`but workflows pin @${bumped}`);
      const refreshed = spawnSync(
        process.execPath,
        [
          resolve(repoRoot, 'scripts/vendor-actions.mjs'),
          '--refresh',
          'actions-cache',
        ],
        { cwd: root, encoding: 'utf8', env: { ...process.env, PATH: '' } }
      );
      expect(refreshed.status).toBe(1);
      expect(refreshed.stderr).toContain('conflicting workflow pins');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('minifies bundles but keeps names, license comments and behaviour', () => {
    const source = [
      '/*! @license MIT keep-me */',
      'class CacheServiceError extends Error {}',
      'export function longFunctionName(value) {',
      '  const doubled = value * 2;',
      '  return `${new CacheServiceError("x").constructor.name}:${doubled}`;',
      '}',
      '',
    ].join('\n');
    const output = minifyBundle(source);
    expect(output).toContain('keep-me');
    expect(output).toContain('CacheServiceError');
    const cjs = minifyBundle(
      'module.exports = function add(a, b) { return a + b; };\n'
    );
    expect(
      runInNewContext(
        `const module = { exports: {} }; ${cjs}; module.exports(2, 3)`
      )
    ).toBe(5);
  });

  it('keeps the minified actions-cache bundles small (repo-size budget)', () => {
    const cache = loadManifest(repoRoot).actions.find(
      action => action.dir === 'actions-cache'
    );
    expect(cache.processing).toBe('minify/v1');
    for (const file of Object.keys(cache.files).filter(f => f.endsWith('.js')))
      expect(
        readFileSync(resolve(repoRoot, VENDOR_ROOT, cache.dir, file)).length
      ).toBeLessThan(1_600_000);
  });
});
