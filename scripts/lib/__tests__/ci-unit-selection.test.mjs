import { execFileSync, spawnSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';
import { selectedWebUnitMode } from '../../ci-unit-selection.mjs';

const root = resolve(import.meta.dirname, '../../..');
const guard = join(root, 'scripts/ci-unit-selection.mjs');
const turbo = join(root, 'node_modules/.bin/turbo');
function check(plan) {
  return spawnSync(process.execPath, [guard], {
    input: JSON.stringify(plan),
    encoding: 'utf8',
  });
}

describe('selected web unit lane', () => {
  it('fails the actual web runner when the required shard has no matching tests', () => {
    const result = spawnSync(
      'pnpm',
      [
        'exec',
        'node',
        'scripts/test-fast.mjs',
        '--passWithNoTests=false',
        '__jov_10056_nonexistent_test__',
      ],
      {
        cwd: join(root, 'apps/web'),
        encoding: 'utf8',
        env: { ...process.env, CI: 'true' },
      }
    );
    expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(1);
    expect(`${result.stdout}\n${result.stderr}`).toContain(
      'No test files found'
    );
    // Boots the real web runner. Suite budget is 60s; startup on a loaded
    // pre-push host needs the longer bound. The status assertion stays.
  }, 120_000);

  it('fails closed on missing or malformed evidence and selects a conservative fallback', () => {
    const task = {
      taskId: '@jovie/web#test:fast',
      package: '@jovie/web',
      task: 'test:fast',
      command: 'node scripts/test-fast.mjs',
    };
    expect(selectedWebUnitMode({ tasks: [task] })).toBe('affected');
    expect(check({ tasks: [task] }).stdout.trim()).toBe('affected');
    expect(selectedWebUnitMode({ tasks: [] })).toBe('affected-and-web');
    expect(() =>
      selectedWebUnitMode({ tasks: [] }, { requireWeb: true })
    ).toThrow();
    expect(
      selectedWebUnitMode({
        tasks: [
          { ...task, taskId: '@jovie/ovie#test:fast', package: '@jovie/ovie' },
        ],
      })
    ).toBe('affected-and-web');
    for (const plan of [
      {},
      null,
      { tasks: null },
      { tasks: [null] },
      { tasks: [{}] },
      { tasks: [{ ...task, package: '@jovie/ui' }] },
      { tasks: [{ ...task, command: '<NONEXISTENT>' }] },
      { tasks: [{ ...task, command: '' }] },
      { tasks: [task, task] },
    ]) {
      expect(() => selectedWebUnitMode(plan)).toThrow();
      expect(check(plan).status).not.toBe(0);
    }
    expect(
      spawnSync(process.execPath, [guard], {
        input: 'not json',
        encoding: 'utf8',
      }).status
    ).not.toBe(0);
  });

  it('executes the workflow against real Turbo: hidden inputs, sibling packages, shared dependencies, config and no-op', () => {
    // Canonicalize macOS /var -> /private/var so CLI main detection works.
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'ci-unit-selection-')));
    try {
      const write = (path, data) => writeFileSync(join(dir, path), data);
      for (const path of [
        'apps/web',
        'apps/ovie',
        'packages/jovie-cli',
        'packages/shared',
        'scripts/lib',
      ])
        mkdirSync(join(dir, path), { recursive: true });
      write(
        'package.json',
        JSON.stringify({
          name: 'selector-fixture',
          private: true,
          packageManager: 'pnpm@9.15.9',
        })
      );
      write('pnpm-workspace.yaml', 'packages:\n  - apps/*\n  - packages/*\n');
      // Cache is enabled: the fallback must not replay a stale passing web task.
      // Mirrors turbo.json: the root-read trace must reach the web task.
      write(
        'turbo.json',
        JSON.stringify({
          tasks: {
            'test:fast': { passThroughEnv: ['JOVIE_ROOT_READ_TRACE_*'] },
          },
        })
      );
      write(
        '.gitignore',
        '.turbo\nruntime-input.txt\nunit-selection-*.json\nfixture-bin/\nroot-read-trace/\ngithub-output\n'
      );
      for (const [path, name, token] of [
        ['apps/web', '@jovie/web', 'WEB_EXECUTED'],
        ['apps/ovie', '@jovie/ovie', 'OVIE_EXECUTED'],
        ['packages/jovie-cli', '@jovie/cli', 'CLI_EXECUTED'],
        ['packages/shared', '@jovie/shared', 'SHARED_EXECUTED'],
      ]) {
        write(
          `${path}/package.json`,
          JSON.stringify({
            name,
            version: '1.0.0',
            // Ovie has no test:fast task today; CLI does. Cover both cases.
            scripts: {
              [name === '@jovie/ovie' ? 'test' : 'test:fast']:
                'node verify.mjs',
            },
            ...(name === '@jovie/web'
              ? { dependencies: { '@jovie/shared': 'workspace:*' } }
              : {}),
          })
        );
        write(
          `${path}/verify.mjs`,
          `import { readFileSync } from 'node:fs';\nconsole.log('${token}');\n` +
            (name === '@jovie/web'
              ? "if (readFileSync('../../runtime-input.txt', 'utf8') !== 'valid') { console.error('INVALID_RUNTIME_INPUT'); process.exitCode = 1; }\n"
              : "if (process.argv.includes('--passWithNoTests=false')) { console.error('SIBLING_EMPTY_SHARD_POLICY_CHANGED'); process.exitCode = 1; }\n")
        );
      }
      copyFileSync(guard, join(dir, 'scripts/ci-unit-selection.mjs'));
      copyFileSync(
        join(root, 'scripts/lib/root-read-trace.mjs'),
        join(dir, 'scripts/lib/root-read-trace.mjs')
      );
      write('runtime-input.txt', 'valid');
      const git = (...args) =>
        execFileSync('git', args, {
          maxBuffer: 256 * 1024 * 1024,
          cwd: dir,
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
        });
      const commit = () => {
        git('add', '.');
        git(
          '-c',
          'user.name=CI fixture',
          '-c',
          'user.email=fixture@example.invalid',
          'commit',
          '-qm',
          'fixture'
        );
        return git('rev-parse', 'HEAD').trim();
      };
      git('init', '-q');
      let base = commit();
      // The fixture runs its own turbo.json. CI setup exports the host repo's
      // signed config (TURBO_ROOT_TURBO_JSON) and remote cache; inherited,
      // they replace the fixture's tasks and env pass-through (JOV-17598).
      const hostEnv = Object.fromEntries(
        Object.entries(process.env).filter(
          ([name]) => !name.startsWith('TURBO_')
        )
      );
      const env = {
        ...hostEnv,
        TURBO_SCM_BASE: base,
        TURBO_SCM_HEAD: base,
        TURBO_TELEMETRY_DISABLED: '1',
        TURBO_CACHE: 'local:rw',
        RUNNER_TEMP: dir,
        GITHUB_WORKSPACE: dir,
        GITHUB_OUTPUT: join(dir, 'github-output'),
        SHARD_SLUG: '1-1',
        VITEST_CI_FLAGS: '',
        RETRY_FLAG: '',
        OUTPUT_FLAG: '',
        PATH: `${join(root, 'node_modules/.bin')}:${process.env.PATH}`,
      };
      // Keep the production branch verbatim and use real Turbo/package scripts.
      // Repeated package-manager startup is not this selection contract's subject.
      const fixtureBin = join(dir, 'fixture-bin');
      mkdirSync(fixtureBin);
      const shellQuote = value => `'${value.replaceAll("'", "'\"'\"'")}'`;
      const turboLauncher = join(fixtureBin, 'turbo');
      writeFileSync(
        turboLauncher,
        [
          '#!/bin/sh',
          'set -eu',
          'if [ -n "${SELECTION_ARGV_FILE:-}" ]; then',
          '  printf "%s\\0" "$@" > "$SELECTION_ARGV_FILE"',
          '  printf "%s" "$SELECTION_SMOKE_MARKER" > "$SELECTION_ENV_FILE"',
          'fi',
          `exec ${shellQuote(turbo)} "$@"`,
          '',
        ].join('\n'),
        { mode: 0o700 }
      );
      const realPnpm = realpathSync(
        execFileSync('which', ['pnpm'], { encoding: 'utf8' }).trim()
      );
      env.PATH = `${fixtureBin}:${env.PATH}`;
      const smokeArgs = ['test:fast', '--affected', '--dry=json'];
      const smoke = label =>
        spawnSync('pnpm', ['turbo', ...smokeArgs], {
          cwd: dir,
          env: {
            ...env,
            SELECTION_ARGV_FILE: join(fixtureBin, `${label}.argv`),
            SELECTION_ENV_FILE: join(fixtureBin, `${label}.env`),
            SELECTION_SMOKE_MARKER: 'selection-smoke',
          },
          encoding: 'utf8',
        });
      // Before installing the adapter, real pnpm resolves this same launcher.
      const realSmoke = smoke('real');
      expect(realSmoke.status, `${realSmoke.stdout}\n${realSmoke.stderr}`).toBe(
        0
      );
      writeFileSync(
        join(fixtureBin, 'pnpm'),
        [
          '#!/bin/sh',
          'set -eu',
          'case "${1-}" in',
          `  turbo) shift; exec ${shellQuote(turboLauncher)} "$@" ;;`,
          '  run) [ "${2-}" = test:fast ] || exit 64; exec ' +
            shellQuote(realPnpm) +
            ' "$@" ;;',
          '  *) exit 64 ;;',
          'esac',
          '',
        ].join('\n'),
        { mode: 0o700 }
      );
      const adapterSmoke = smoke('adapter');
      expect(
        adapterSmoke.status,
        `${adapterSmoke.stdout}\n${adapterSmoke.stderr}`
      ).toBe(0);
      for (const label of ['real', 'adapter']) {
        expect(readFileSync(join(fixtureBin, `${label}.argv`), 'utf8')).toBe(
          `${smokeArgs.join('\0')}\0`
        );
        expect(readFileSync(join(fixtureBin, `${label}.env`), 'utf8')).toBe(
          'selection-smoke'
        );
      }
      expect(JSON.parse(realSmoke.stdout).tasks).toEqual(
        JSON.parse(adapterSmoke.stdout).tasks
      );
      expect(
        spawnSync(join(fixtureBin, 'pnpm'), ['unsupported'], {
          cwd: dir,
          env,
        }).status
      ).toBe(64);
      const run = args =>
        spawnSync(turbo, ['run', 'test:fast', ...args], {
          cwd: dir,
          env,
          encoding: 'utf8',
        });
      const dry = () => {
        const result = run(['--affected', '--dry=json']);
        expect(result.status, result.stderr).toBe(0);
        return JSON.parse(result.stdout);
      };
      // Execute the production branch, not a second implementation of it.
      const workflow =
        /** @type {{ jobs: Record<string, { steps: { name: string, run: string }[] }> }} */ (
          load(readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8'))
        );
      const script = workflow.jobs['ci-unit-tests'].steps.find(
        step => step.name === 'Run unit tests'
      ).run;
      const marker =
        'elif [[ "${{ github.event_name }}" == "merge_group" ]]; then';
      expect(script).toContain(marker);
      const branch = script
        .split(marker)[1]
        .split('\nelse\n')[0]
        .replaceAll('${{ matrix.shard }}', '1/1')
        .replaceAll('${{ steps.quarantine.outputs.unit_excludes }}', '');
      expect(branch).not.toContain('${{');
      const selected = () =>
        spawnSync('bash', ['-eo', 'pipefail', '-c', branch], {
          cwd: dir,
          env,
          encoding: 'utf8',
        });
      const assertGreen = (result, token = 'WEB_EXECUTED') => {
        expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
        expect(result.stdout).toContain(token);
      };
      const flags = ['--', '--passWithNoTests=false', '--shard=1/1'];
      // Warm exactly the cache key used by the production fallback.
      assertGreen(run(['--filter=@jovie/web', ...flags]));
      write('runtime-input.txt', 'invalid hidden dependency');
      const skipped = run(['--affected', ...flags]);
      expect(skipped.status, skipped.stderr).toBe(0);
      expect(skipped.stdout).not.toContain('WEB_EXECUTED');
      expect(dry().tasks).toEqual([]);
      // Without --force, the explicit task still returns cached success.
      assertGreen(run(['--filter=@jovie/web', ...flags]));
      const caught = selected();
      expect(caught.status).not.toBe(0);
      expect(`${caught.stdout}\n${caught.stderr}`).toContain(
        'INVALID_RUNTIME_INPUT'
      );
      write('runtime-input.txt', 'valid');
      assertGreen(selected()); // Conservatively selected no-op lane is valid.
      // The web lane records the hidden root input it read (JOV-17598).
      expect(readFileSync(join(dir, 'github-output'), 'utf8')).toContain(
        'selection_mode=affected-and-web'
      );
      const traced = readdirSync(join(dir, 'root-read-trace'))
        .map(name => readFileSync(join(dir, 'root-read-trace', name), 'utf8'))
        .join('');
      expect(traced).toContain('"p":"runtime-input.txt"');
      /** @type {Array<[path: string, token: string, expectsWeb: boolean]>} */
      const changes = [
        ['apps/ovie/source.js', 'WEB_EXECUTED', false],
        ['packages/jovie-cli/source.js', 'CLI_EXECUTED', false],
        ['apps/web/source.js', 'WEB_EXECUTED', true],
        ['packages/shared/source.js', 'WEB_EXECUTED', true],
        ['turbo.json', 'WEB_EXECUTED', true],
      ];
      for (const [path, token, expectsWeb] of changes) {
        env.TURBO_SCM_BASE = base;
        write(
          path,
          path === 'turbo.json'
            ? JSON.stringify({ tasks: { 'test:fast': { outputs: [] } } })
            : 'export const changed = true;\n'
        );
        base = commit();
        env.TURBO_SCM_HEAD = base;
        expect(
          dry().tasks.some(task => task.taskId === '@jovie/web#test:fast'),
          path
        ).toBe(expectsWeb);
        const result = selected();
        assertGreen(result, token);
        expect(result.stdout).toContain('WEB_EXECUTED');
        expect(result.stdout.includes('Affected graph omitted web')).toBe(
          !expectsWeb
        );
      }
      // A missing web script must not make the explicit fallback another
      // successful zero-task execution.
      write(
        'apps/web/package.json',
        JSON.stringify({ name: '@jovie/web', version: '1.0.0' })
      );
      base = commit();
      env.TURBO_SCM_BASE = base;
      env.TURBO_SCM_HEAD = base;
      const missingWeb = selected();
      expect(missingWeb.status).not.toBe(0);
      expect(missingWeb.stderr).toContain('no unique executable');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    // Real Turbo fixture: allow headroom under serial/preflight load.
  }, 180_000);
});
