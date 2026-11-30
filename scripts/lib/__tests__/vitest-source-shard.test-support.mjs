import { execFileSync, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createVitest } from 'vitest/node';
import {
  planSourceShard,
  sourceShardConfigText,
} from '../../../apps/web/scripts/vitest-source-shard.mjs';

const ROOT = resolve(import.meta.dirname, '../../..');
const RUNNER = join(ROOT, 'apps/web/scripts/test-fast.mjs');
const MODULES = join(ROOT, 'apps/web/node_modules');
const shellQuote = value => `'${value.replaceAll("'", "'\"'\"'")}'`;
const url = value => JSON.stringify(pathToFileURL(value).href);

export const fixtureEnv = () =>
  Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))
  );

async function withoutOuterGitState(run) {
  const inherited = Object.entries(process.env).filter(([key]) =>
    key.startsWith('GIT_')
  );
  for (const [key] of inherited) delete process.env[key];
  try {
    return await run();
  } finally {
    for (const [key, value] of inherited) process.env[key] = value;
  }
}

export function fixture() {
  const directory = mkdtempSync(join(tmpdir(), 'source-vitest-fixture-'));
  const root = join(directory, 'repo');
  const output = join(directory, 'output');
  mkdirSync(root);
  mkdirSync(output);
  const write = (file, text) => {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  };
  const git = (...args) =>
    execFileSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      env: {
        ...fixtureEnv(),
        GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z',
        GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  git('init', '-q');
  write('.gitignore', 'node_modules\ntest-report.*\n');
  write(
    'package.json',
    JSON.stringify({
      name: 'source-vitest-fixture',
      private: true,
      type: 'module',
      scripts: { 'test:fast': `node ${shellQuote(RUNNER)}` },
    })
  );
  // Own all mutable caches; only installed packages are shared with the repo.
  mkdirSync(join(root, 'node_modules'));
  for (const entry of readdirSync(MODULES)) {
    if (['.vite', '.vite-temp', '.vitest-cache', '.cache'].includes(entry))
      continue;
    symlinkSync(join(MODULES, entry), join(root, 'node_modules', entry));
  }
  write('vitest.config.mts', "export { default } from './fast.config.mts';\n");
  write(
    'fast.config.mts',
    `
import { readCliExcludePatterns } from ${url(join(ROOT, 'scripts/lib/ci-web-vitest-fast-args.mjs'))};
import RetryVisibilityReporter from ${url(join(ROOT, 'scripts/lib/vitest-retry-reporter.mjs'))};
const junit = process.env.VITEST_JUNIT_OUTPUT_FILE ?? ${JSON.stringify(join(output, 'native.junit.xml'))};
export default {
  root: ${JSON.stringify(root)},
  test: {
    environment: 'node',
    setupFiles: [${JSON.stringify(join(root, 'setup.mjs'))}],
    globalSetup: [${JSON.stringify(join(root, 'global.mjs'))}],
    forceRerunTriggers: ['**/force-all.txt'],
    exclude: ['tests/always-excluded.test.js', ...readCliExcludePatterns(process.argv)],
    reporters: [
      ['json', { outputFile: process.env.FIXTURE_RESULT_FILE ?? ${JSON.stringify(join(output, 'unused.json'))} }],
      ['junit', { outputFile: junit }],
      new RetryVisibilityReporter({ outputFile: junit.replace(/\\.junit\\.xml$/, '.flaky.json') }),
    ],
    projects: [
      { extends: true, test: { name: 'alpha', environment: 'node', globalSetup: [${JSON.stringify(join(root, 'global.mjs'))}], provide: { projectName: 'alpha' }, include: ['tests/**/*.test.js'] } },
      { extends: true, test: { name: 'beta', environment: 'node', globalSetup: [${JSON.stringify(join(root, 'global.mjs'))}], provide: { projectName: 'beta' }, include: ['tests/b.test.js', 'tests/shared.test.js'] } },
    ],
  },
};
`
  );
  write('setup.mjs', 'globalThis.fixtureSetup = true;\n');
  write('global.mjs', 'export default function () {}\n');
  write('source.js', 'export const value = 1;\n');
  write('other.js', 'export const value = 1;\n');
  write('removed.js', 'export const value = 1;\n');
  const unit = (file, source = 'source.js') =>
    write(
      file,
      `
import { it, expect, inject } from 'vitest';
import { value } from '../${source}';
it(inject('projectName') + '::${file}', () => {
  expect(value).toBeTypeOf('number');
  expect(process.env.VITEST_SOURCE_PREPARTITION).toBeUndefined();
});
`
    );
  for (const name of [
    'a',
    'shared',
    'quarantined',
    'always-excluded',
    'deleted',
    '(literal)[x]{a,b}!+@|',
  ]) {
    unit(`tests/${name}.test.js`);
  }
  unit('tests/b.test.js', 'other.js');
  write(
    'tests/deleted-dependency.test.js',
    `
import { it, expect, inject } from 'vitest';
const result = await import('../removed.js').catch(() => ({ value: 0 }));
it(inject('projectName') + '::tests/deleted-dependency.test.js', () => expect(result.value).toBeTypeOf('number'));
`
  );
  git('add', '.');
  git(
    '-c',
    'user.name=Fixture',
    '-c',
    'user.email=fixture@example.invalid',
    'commit',
    '-qm',
    'fixture base'
  );
  const base = git('rev-parse', 'HEAD');
  return {
    directory,
    root,
    output,
    write,
    unit,
    git,
    base,
    cleanup: () => rmSync(directory, { recursive: true, force: true }),
  };
}

/** @typedef {ReturnType<typeof fixture>} SourceFixture */
/** @param {SourceFixture} fixture
 * @param {{ shard?: string, extra?: string[], enabled?: boolean }} [options]
 */
export function runFixture(
  fixture,
  { shard, extra = [], enabled = true } = {}
) {
  const resultFile = join(
    fixture.output,
    `${shard?.replace('/', '-') ?? 'native'}-result.json`
  );
  const env = /** @type {NodeJS.ProcessEnv} */ ({
    ...fixtureEnv(),
    CI: 'true',
    FIXTURE_RESULT_FILE: resultFile,
  });
  delete env.VITEST_SOURCE_PREPARTITION;
  delete env.VITEST_JUNIT_OUTPUT_FILE;
  if (shard && enabled) env.VITEST_SOURCE_PREPARTITION = 'true';
  const result = spawnSync(
    'pnpm',
    [
      'test:fast',
      '--',
      '--pool=forks',
      '--maxWorkers=1',
      '--fileParallelism',
      '--retry=1',
      '--changed',
      fixture.base,
      '--passWithNoTests',
      ...(shard ? [`--shard=${shard}`] : []),
      '--exclude=tests/quarantined.test.js',
      ...extra,
    ],
    {
      cwd: fixture.root,
      env,
      encoding: 'utf8',
      timeout: 40_000,
      maxBuffer: 4 * 1024 * 1024,
    }
  );
  const report = existsSync(resultFile)
    ? JSON.parse(readFileSync(resultFile, 'utf8'))
    : null;
  return {
    ...result,
    report,
    output: `${result.stdout ?? ''}\n${result.stderr ?? ''}`,
    names:
      report?.testResults
        .flatMap(file => file.assertionResults.map(item => item.title))
        .sort() ?? [],
  };
}

export async function nativeSelection(
  fixture,
  config = join(fixture.root, 'vitest.config.mts')
) {
  return withoutOuterGitState(async () => {
    const ctx = await createVitest({
      root: fixture.root,
      config,
      run: true,
      watch: false,
      changed: fixture.base,
      maxWorkers: 1,
      passWithNoTests: true,
      fsModuleCache: false,
    });
    try {
      const records = (await ctx.globTestSpecifications()).map(spec => ({
        file: spec.moduleId,
        projectName: spec.project.name,
      }));
      const relevant = (await ctx.getRelevantTestSpecifications())
        .map(spec => `${spec.project.name}\0${spec.moduleId}`)
        .sort();
      return { records, relevant };
    } finally {
      await ctx.close();
    }
  });
}

export async function partitionSelections(fixture, records) {
  const selections = [];
  for (let index = 1; index <= 8; index++) {
    const manifest = planSourceShard(records, fixture.root, {
      index,
      count: 8,
    });
    const config = join(fixture.output, `shard-${index}.config.mts`);
    writeFileSync(
      config,
      sourceShardConfigText(join(fixture.root, 'vitest.config.mts'), manifest)
    );
    selections.push((await nativeSelection(fixture, config)).relevant);
  }
  return selections;
}
