// @vitest-environment node
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  planSourceShard,
  runSourceShard,
  sourceShardArgs,
  sourceShardConfigText,
} from '../../../scripts/vitest-source-shard.mjs';
import {
  literalTestGlob,
  sourceRelativePath,
  sourceShardConfig,
} from '../../../scripts/vitest-source-shard-config.mjs';

const BASE = 'a'.repeat(40);
const temporaryRoots: string[] = [];
let relevantSpecs: Array<{ moduleId: string; project: { name: string } }> = [];

vi.mock('vitest/node', async importOriginal => {
  const actual = await importOriginal<typeof import('vitest/node')>();
  return {
    ...actual,
    createVitest: vi.fn(async () => ({
      getRelevantTestSpecifications: async () =>
        relevantSpecs.map(spec => ({
          moduleId: spec.moduleId,
          project: { name: spec.project.name },
        })),
      close: vi.fn(async () => {}),
    })),
  };
});

function fixture() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'web-source-shard-')));
  temporaryRoots.push(root);
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const key of Object.keys(env)) {
    if (key.startsWith('GIT_')) delete env[key];
  }
  execFileSync('git', ['init', '--quiet', root], { env });
  const config = join(root, 'vitest.config.mts');
  writeFileSync(config, 'export default {};\n');
  const file = (name: string) => {
    const path = join(root, name);
    writeFileSync(path, 'export {};\n');
    return path;
  };
  const args = [
    'run',
    `--config=${config}`,
    '--changed',
    BASE,
    '--shard=1/1',
    '--pool=forks',
    '--retry=1',
    '--exclude=quarantined.test.ts',
    '--passWithNoTests',
  ];
  return { root, env, config, file, args };
}

function originalConfig(root: string) {
  return {
    root,
    resolve: { alias: { '@': root } },
    plugins: [{ name: 'original-plugin' }],
    test: {
      setupFiles: ['setup.ts'],
      globalSetup: ['global.ts'],
      forceRerunTriggers: ['**/force-all'],
      exclude: ['quarantined.test.ts'],
      pool: 'forks',
      retry: 0,
      projects: ['node', 'jsdom'].map(name => ({
        extends: true,
        test: {
          name,
          environment: name,
          include: ['**/*.test.ts'],
          exclude: ['project-excluded.test.ts'],
        },
      })),
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  for (const root of temporaryRoots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

describe('source shard selection', () => {
  it('retains execution flags while listing before changed-graph selection', () => {
    const { args, config } = fixture();
    const parsed = sourceShardArgs(args);
    expect(parsed).toMatchObject({ index: 1, count: 1, config });
    expect(parsed.run).toEqual(args.filter(arg => arg !== '--shard=1/1'));
    expect(parsed.list).toEqual([
      'list',
      ...args
        .slice(1)
        .filter(arg => !['--shard=1/1', '--changed', BASE].includes(arg)),
    ]);
    const paired = sourceShardArgs([
      'run',
      '--config',
      config,
      `--changed=${BASE}`,
      '--shard',
      '2/8',
    ]);
    expect(paired.run).toEqual([
      'run',
      `--config=${config}`,
      `--changed=${BASE}`,
    ]);
    expect(paired.list).toEqual(['list', `--config=${config}`]);
    expect(paired.index).toBe(2);
  });

  it('rejects ambiguous, unbounded, or unsupported selection before execution', () => {
    const { args } = fixture();
    const invalid = [
      ['list', ...args.slice(1)],
      args.filter(arg => !arg.startsWith('--config=')),
      args.map(arg => (arg === BASE ? 'main' : arg)),
      ...['0/8', '9/8', '1/65'].map(shard =>
        args.map(arg => (arg === '--shard=1/1' ? `--shard=${shard}` : arg))
      ),
      ...[
        '--config=second.mts',
        '--shard=2/8',
        '--changed',
        '--coverage',
        '--watch',
        '--json=result.json',
      ].map(arg => [...args, arg]),
    ];
    for (const command of invalid) {
      expect(() => sourceShardArgs(command)).toThrow(
        /Source shards|Unsupported source/
      );
    }
  });

  it('covers every project instance once, keeping shared files together and empty shards explicit', () => {
    const { root, file } = fixture();
    const shared = file('shared.test.ts');
    const records = [
      { file: shared, projectName: 'node' },
      { file: shared, projectName: 'jsdom' },
      { file: file('other.test.ts'), projectName: 'node' },
    ];
    const durations = {
      files: new Map([['shared.test.ts', 20]]),
      defaultMs: 5,
    };
    const plans = Array.from({ length: 8 }, (_, index) =>
      planSourceShard(records, root, { index: index + 1, count: 8 }, durations)
    );
    expect(plans.flatMap(plan => plan.selected)).toEqual(
      expect.arrayContaining(records)
    );
    expect(plans.flatMap(plan => plan.selected)).toHaveLength(records.length);
    expect(
      plans.filter(plan => plan.selected.some(record => record.file === shared))
    ).toHaveLength(1);
    expect(plans.filter(plan => plan.selected.length === 0)).toHaveLength(6);
    expect(new Set(plans.map(plan => plan.digest)).size).toBe(1);
    plans.forEach((plan, index) => {
      expect(
        planSourceShard(
          [...records].reverse(),
          root,
          { index: index + 1, count: 8 },
          durations
        )
      ).toEqual(plan);
      expect(plan).toMatchObject({ version: 1, root, candidates: 3, files: 2 });
    });
  });

  it('fails closed on malformed, duplicate, outside-root, or noncanonical candidates', () => {
    const { root, file } = fixture();
    const record = { file: file('one.test.ts'), projectName: 'node' };
    const shard = { index: 1, count: 8 };
    expect(() => planSourceShard({}, root, shard)).toThrow(/Invalid/);
    expect(() => planSourceShard([{ file: record.file }], root, shard)).toThrow(
      /named project/
    );
    expect(() => planSourceShard([record, record], root, shard)).toThrow(
      /Duplicate/
    );
    expect(() =>
      planSourceShard(
        [{ ...record, file: join(root, '..', 'outside.test.ts') }],
        root,
        shard
      )
    ).toThrow(/outside/);
    const alias = join(root, 'alias.test.ts');
    symlinkSync(record.file, alias);
    expect(() =>
      planSourceShard([{ ...record, file: alias }], root, shard)
    ).toThrow(/canonical/);
    expect(() => sourceRelativePath(root, 'relative.test.ts')).toThrow(
      /absolute/
    );
    expect(() => sourceRelativePath(root, root)).toThrow(/outside/);
  });
});

describe('source shard config', () => {
  it('narrows each project without changing setup, exclusions, aliases, or retry policy', () => {
    const { root, config } = fixture();
    const original = originalConfig(root);
    const manifest = {
      version: 1,
      root,
      selected: [
        { file: join(root, '(group)[one].test.ts'), projectName: 'node' },
      ],
    };
    const narrowed = sourceShardConfig(original, manifest);
    const expected = structuredClone(original);
    expected.test.projects[0].test.include = ['\\(group\\)\\[one\\].test.ts'];
    expected.test.projects[1].test.include = [];
    expect(narrowed).toEqual(expected);
    expect(original.test.projects[0].test.include).toEqual(['**/*.test.ts']);
    expect(literalTestGlob('a{b,c}*!?+@|.ts')).toBe(
      'a\\{b,c\\}\\*\\!\\?\\+\\@\\|.ts'
    );
    const text = sourceShardConfigText(config, manifest);
    expect(text).toContain(
      `import original from ${JSON.stringify(pathToFileURL(config).href)};`
    );
    expect(text).toContain(
      `export default sourceShardConfig(original, ${JSON.stringify(manifest)});`
    );
    expect(sourceShardConfigText(config, manifest)).toBe(text);
  });

  it('rejects widening or unsupported project shapes and invalid manifest membership', () => {
    const { root } = fixture();
    const original = originalConfig(root);
    const record = { file: join(root, 'one.test.ts'), projectName: 'node' };
    const manifest = { version: 1, root, selected: [record] };
    const unsupported = [
      null,
      { ...original, root: dirname(root) },
      { ...original, test: { ...original.test, include: ['**/*.test.ts'] } },
      { ...original, test: { ...original.test, projects: [] } },
      ...[
        { includeSource: ['**/*.ts'] },
        { typecheck: { enabled: true } },
        { browser: { enabled: true } },
        { experimental: { recordDependencies: true } },
        { dir: 'nested' },
      ].map(selection => ({
        ...original,
        test: { ...original.test, ...selection },
      })),
      {
        ...original,
        test: { projects: [{ extends: false, test: { name: 'node' } }] },
      },
      {
        ...original,
        test: {
          projects: [original.test.projects[0], original.test.projects[0]],
        },
      },
    ];
    for (const config of unsupported) {
      expect(() => sourceShardConfig(config, manifest)).toThrow(
        /Unsupported|requires/
      );
    }
    for (const selected of [
      [record, record],
      [{ ...record, projectName: 'missing' }],
      [{ file: record.file }],
    ]) {
      expect(() =>
        sourceShardConfig(original, { ...manifest, selected })
      ).toThrow(/Duplicate|Unknown|name their project/);
    }
    expect(() =>
      sourceShardConfig(original, { ...manifest, version: 2 })
    ).toThrow(/Unsupported/);
  });
});

describe('source shard runner', () => {
  it.each([undefined, 'custom.junit.xml'])(
    'runs the narrowed config and preserves the real exit status and report identity (%s)',
    async report => {
      const { root, env, config, file, args } = fixture();
      const records = [{ file: file('one.test.ts'), projectName: 'node' }];
      relevantSpecs = records.map(record => ({
        moduleId: record.file,
        project: { name: record.projectName },
      }));
      const childEnv = {
        ...env,
        VITEST_SOURCE_PREPARTITION: 'true',
        VITEST_JUNIT_OUTPUT_FILE: report,
      };
      const calls: string[][] = [];
      let staging = '';
      vi.spyOn(console, 'log').mockImplementation(() => {});
      const status = await runSourceShard(
        args,
        async (command: string[], actualEnv: NodeJS.ProcessEnv) => {
          calls.push(command);
          expect(actualEnv.VITEST_SOURCE_PREPARTITION).toBeUndefined();
          expect(actualEnv.PATH).toBe(env.PATH);
          if (command[0] === 'list') {
            const json = command
              .find(arg => arg.startsWith('--json='))
              ?.slice(7);
            expect(json).toBeDefined();
            staging = dirname(json as string);
            expect(staging.startsWith(`${root}/`)).toBe(false);
            expect(command).toContain('--filesOnly');
            writeFileSync(json as string, JSON.stringify(records));
            return 0;
          }
          const generated = join(staging, 'shard.1-1.config.mts');
          expect(command).toEqual(
            args
              .filter(
                arg =>
                  arg !== '--shard=1/1' && arg !== '--changed' && arg !== BASE
              )
              .map(arg =>
                arg.startsWith('--config=') ? `--config=${generated}` : arg
              )
          );
          expect(command.some(arg => arg === '--changed')).toBe(false);
          expect(readFileSync(generated, 'utf8')).toContain(
            pathToFileURL(config).href
          );
          expect(readFileSync(generated, 'utf8')).toContain(
            JSON.stringify(records)
          );
          expect(actualEnv.VITEST_JUNIT_OUTPUT_FILE).toBe(
            report ?? 'test-report.1-1.junit.xml'
          );
          return 7;
        },
        { cwd: root, env: childEnv }
      );
      expect(status).toBe(7);
      expect(calls).toHaveLength(2);
      expect(existsSync(staging)).toBe(false);
      expect(childEnv.VITEST_SOURCE_PREPARTITION).toBe('true');
    }
  );

  it.each(['discovery', 'json', 'execution'])(
    'fails closed and removes temporary config after a %s failure',
    async failure => {
      const { root, env, args } = fixture();
      const calls: string[][] = [];
      let staging = '';
      vi.spyOn(console, 'log').mockImplementation(() => {});
      const result = runSourceShard(
        args,
        async (command: string[]) => {
          calls.push(command);
          if (command[0] === 'list') {
            const json = command
              .find(arg => arg.startsWith('--json='))
              ?.slice(7) as string;
            staging = dirname(json);
            if (failure === 'discovery') return 3;
            writeFileSync(json, failure === 'json' ? '{' : '[]');
            return 0;
          }
          expect(
            readFileSync(join(staging, 'shard.1-1.config.mts'), 'utf8')
          ).toContain('"selected":[]');
          throw new Error('runner rejected');
        },
        { cwd: root, env }
      );
      await expect(result).rejects.toThrow(
        failure === 'discovery'
          ? /discovery failed \(3\)/
          : failure === 'json'
            ? /JSON|property name/
            : /runner rejected/
      );
      expect(calls).toHaveLength(failure === 'execution' ? 2 : 1);
      expect(existsSync(staging)).toBe(false);
    }
  );
});
