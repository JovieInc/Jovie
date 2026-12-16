import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createVitest } from 'vitest/node';
import {
  CI_RESERVED_MS,
  loadDurations,
  partitionByDuration,
} from './vitest-duration-sequencer.mjs';
import {
  sourceRelativePath,
  VITEST_SOURCE_MAX_FILES_PER_SHARD,
} from './vitest-source-shard-config.mjs';

const UNSUPPORTED =
  /^--(?:related|coverage(?:\.[^=]+)?|typecheck(?:\.[^=]+)?|last-?failed|lastFailed|sinceLastRun|since-last-run|watch|standalone|mergeReports|merge-reports|clearCache|clear-cache|listTags|list-tags|filesOnly|files-only|json)(?:=|$)/u;

export function sourceShardArgs(args) {
  if (args[0] !== 'run') throw new Error('Source shards require vitest run.');
  const values = new Map();
  const run = ['run'];
  const list = ['list'];
  for (let index = 1; index < args.length; index++) {
    const arg = args[index];
    if (UNSUPPORTED.test(arg)) {
      throw new Error(`Unsupported source shard option: ${arg}`);
    }
    const key = arg.split('=', 1)[0];
    if (['--shard', '--changed', '--config'].includes(key)) {
      const value = arg.includes('=')
        ? arg.slice(key.length + 1)
        : args[++index];
      if (!value || value.startsWith('-') || values.has(key)) {
        throw new Error(`Source shards require exactly one ${key} value.`);
      }
      values.set(key, value);
      if (key === '--shard') continue;
      if (key === '--config') {
        run.push(`${key}=${value}`);
        list.push(`${key}=${value}`);
      } else {
        run.push(...(arg.includes('=') ? [arg] : [arg, value]));
      }
    } else {
      run.push(arg);
      list.push(arg);
    }
  }
  const shard = /^(\d+)\/(\d+)$/u.exec(values.get('--shard') ?? '');
  const index = Number(shard?.[1]);
  const count = Number(shard?.[2]);
  if (!shard || index < 1 || index > count || count > 64) {
    throw new Error('Source shards require a bounded index/count shard.');
  }
  const changedBase = values.get('--changed') ?? '';
  if (!/^[a-f\d]{40}$/u.test(changedBase)) {
    throw new Error('Source shards require an exact changed-base commit.');
  }
  if (!values.has('--config')) {
    throw new Error('Source shards require an explicit original config.');
  }
  return {
    index,
    count,
    changedBase,
    config: resolve(values.get('--config')),
    run,
    list,
  };
}

export function countUniqueSourceFiles(records, root) {
  const files = new Set();
  for (const record of records) {
    files.add(sourceRelativePath(root, record.file));
  }
  return files.size;
}

/**
 * Expand the virtual shard count when duration partitions would exceed the per-
 * worker file cap. The union across all workers stays the changed candidate set.
 * @param {number} uniqueFiles
 * @param {number} workerCount
 * @param {number} maxFilesPerShard
 */
export function effectiveSourceShardCount(
  uniqueFiles,
  workerCount,
  maxFilesPerShard = VITEST_SOURCE_MAX_FILES_PER_SHARD
) {
  if (
    !Number.isFinite(uniqueFiles) ||
    !Number.isFinite(workerCount) ||
    !Number.isFinite(maxFilesPerShard) ||
    uniqueFiles < 0 ||
    workerCount < 1 ||
    maxFilesPerShard < 1
  ) {
    throw new Error('Invalid source shard cap inputs.');
  }
  const balanced = Math.ceil(uniqueFiles / workerCount);
  if (balanced <= maxFilesPerShard) return workerCount;
  return Math.min(64, Math.ceil(uniqueFiles / maxFilesPerShard));
}

/**
 * @param {number} workerIndex 1-based hosted worker index
 * @param {number} workerCount hosted worker count
 * @param {number} effectiveCount virtual partition count
 */
export function workerVirtualShardIndices(
  workerIndex,
  workerCount,
  effectiveCount
) {
  if (
    workerIndex < 1 ||
    workerIndex > workerCount ||
    effectiveCount < 1 ||
    workerCount < 1
  ) {
    throw new Error('Invalid worker/virtual shard mapping.');
  }
  const indices = [];
  for (let virtual = 1; virtual <= effectiveCount; virtual++) {
    if ((virtual - 1) % workerCount === workerIndex - 1) indices.push(virtual);
  }
  return indices;
}

/** @param {string[]} runArgs */
export function runArgsWithoutChanged(runArgs) {
  const stripped = [];
  for (let index = 0; index < runArgs.length; index++) {
    const arg = runArgs[index];
    if (arg === '--changed') {
      const next = runArgs[index + 1];
      if (next && !next.startsWith('--')) index++;
      continue;
    }
    if (arg.startsWith('--changed=')) continue;
    stripped.push(arg);
  }
  return stripped;
}

/**
 * @param {readonly {file: string, projectName: string}[]} records
 * @param {string} root
 * @param {string} config
 * @param {string} changedBase
 * @param {NodeJS.ProcessEnv} env
 */
export async function filterChangedCandidates(
  records,
  root,
  config,
  changedBase,
  env
) {
  const ctx = await createVitest(
    {
      root,
      config,
      run: false,
      watch: false,
      changed: changedBase,
      passWithNoTests: true,
      fsModuleCache: false,
    },
    { ...env }
  );
  try {
    const relevant = new Set(
      (await ctx.getRelevantTestSpecifications()).map(
        spec => `${spec.moduleId}\0${spec.project.name}`
      )
    );
    return records.filter(record =>
      relevant.has(`${record.file}\0${record.projectName}`)
    );
  } finally {
    await ctx.close();
  }
}

export function planSourceShard(
  records,
  root,
  shard,
  durations = loadDurations()
) {
  if (!Array.isArray(records))
    throw new Error('Invalid Vitest candidate list.');
  const candidates = new Map();
  const groups = new Map();
  for (const record of records) {
    if (
      !record ||
      typeof record.projectName !== 'string' ||
      !record.projectName ||
      typeof record.file !== 'string'
    ) {
      throw new Error('Vitest candidate list requires named project files.');
    }
    const file = sourceRelativePath(root, record.file);
    if (realpathSync(record.file) !== record.file) {
      throw new Error(`Source test candidate is not a canonical path: ${file}`);
    }
    const key = `${file}\0${record.projectName}`;
    if (candidates.has(key)) throw new Error('Duplicate Vitest candidate.');
    candidates.set(key, { file: record.file, projectName: record.projectName });
    groups.set(file, (groups.get(file) ?? 0) + 1);
  }
  const costs = new Map(
    [...groups].map(([file, instances]) => [
      file,
      (durations.files.get(file) ?? durations.defaultMs) * instances,
    ])
  );
  const buckets = partitionByDuration(
    [...groups.keys()].sort(),
    shard.count,
    { files: costs, defaultMs: durations.defaultMs },
    CI_RESERVED_MS
  );
  const files = new Set(buckets[shard.index - 1]);
  const ordered = [...candidates].sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0
  );
  const selected = ordered
    .map(([, record]) => record)
    .filter(record => files.has(sourceRelativePath(root, record.file)));
  return {
    version: 1,
    root,
    selected,
    candidates: records.length,
    files: groups.size,
    digest: createHash('sha256').update(JSON.stringify(ordered)).digest('hex'),
  };
}

export function sourceShardConfigText(config, manifest) {
  const helper = new URL('./vitest-source-shard-config.mjs', import.meta.url);
  return [
    `import original from ${JSON.stringify(pathToFileURL(config).href)};`,
    `import { sourceShardConfig } from ${JSON.stringify(helper.href)};`,
    `export default sourceShardConfig(original, ${JSON.stringify(manifest)});`,
    '',
  ].join('\n');
}

const DESIGN_RATCHET_TESTS = new Set([
  'tests/unit/design-system/arbitrary-values-ratchet.test.ts',
  'tests/unit/design-system/duplicate-component-names-ratchet.test.ts',
]);

/** @param {string} gitRoot @param {NodeJS.ProcessEnv} env */
function hydrateDesignRatchetBase(gitRoot, env) {
  const options = { cwd: gitRoot, env };
  const ref = `origin/${env.GITHUB_BASE_REF || 'main'}`;
  const tip = execFileSync(
    'git',
    ['rev-parse', '--verify', `${ref}^{commit}`],
    options
  )
    .toString('utf8')
    .trim();
  const fork = execFileSync('git', ['merge-base', tip, 'HEAD'], options)
    .toString('utf8')
    .trim();
  execFileSync(
    'bash',
    ['.github/scripts/hydrate-design-ratchet-base.sh', tip, fork],
    {
      cwd: gitRoot,
      env,
      stdio: 'inherit',
    }
  );
}

/** List globally, narrow to the exact changed graph, partition, then run the
 * narrowed include set without a second `--changed` pass (parallel workers stay
 * enabled). Virtual shards spill when a partition would exceed the file cap.
 */
export async function runSourceShard(
  args,
  execute,
  { cwd = process.cwd(), env = process.env } = {}
) {
  const parsed = sourceShardArgs(args);
  const childEnv = { ...env };
  delete childEnv.VITEST_SOURCE_PREPARTITION;
  const root = realpathSync(cwd);
  const gitRoot = realpathSync(
    execFileSync('git', ['rev-parse', '--show-toplevel'], {
      cwd: root,
      encoding: 'utf8',
      env: childEnv,
    }).trim()
  );
  const maxFilesPerShard = Number(
    childEnv.VITEST_SOURCE_MAX_FILES_PER_SHARD ??
      VITEST_SOURCE_MAX_FILES_PER_SHARD
  );
  const directory = mkdtempSync(join(tmpdir(), 'jovie-vitest-source-'));
  try {
    const within = relative(gitRoot, directory);
    if (within === '' || (!within.startsWith('../') && within !== '..')) {
      throw new Error(
        'Generated Vitest config must be outside the Git worktree.'
      );
    }
    const listFile = join(directory, 'candidates.json');
    const listed = await execute(
      [...parsed.list, '--filesOnly', `--json=${listFile}`],
      childEnv
    );
    if (listed !== 0)
      throw new Error(`Vitest candidate discovery failed (${listed}).`);
    const allRecords = JSON.parse(readFileSync(listFile, 'utf8'));
    const changedRecords = await filterChangedCandidates(
      allRecords,
      root,
      parsed.config,
      parsed.changedBase,
      childEnv
    );
    const uniqueFiles = countUniqueSourceFiles(changedRecords, root);
    const effectiveCount = effectiveSourceShardCount(
      uniqueFiles,
      parsed.count,
      maxFilesPerShard
    );
    const virtualIndices = workerVirtualShardIndices(
      parsed.index,
      parsed.count,
      effectiveCount
    );
    let exitCode = 0;
    for (const virtualIndex of virtualIndices) {
      const manifest = planSourceShard(changedRecords, root, {
        index: virtualIndex,
        count: effectiveCount,
      });
      if (
        manifest.selected.some(record =>
          DESIGN_RATCHET_TESTS.has(sourceRelativePath(root, record.file))
        )
      ) {
        hydrateDesignRatchetBase(gitRoot, childEnv);
      }
      const configFile = join(
        directory,
        `shard.${virtualIndex}-${effectiveCount}.config.mts`
      );
      writeFileSync(configFile, sourceShardConfigText(parsed.config, manifest));
      console.log(
        `[source-vitest-shard] worker=${parsed.index}/${parsed.count} shard=${virtualIndex}/${effectiveCount} changedCandidates=${changedRecords.length} uniqueFiles=${uniqueFiles} selected=${manifest.selected.length} cap=${maxFilesPerShard} manifest=${manifest.digest}`
      );
      const run = runArgsWithoutChanged(parsed.run).map(arg =>
        arg.startsWith('--config=') ? `--config=${configFile}` : arg
      );
      const status = await execute(run, {
        ...childEnv,
        VITEST_JUNIT_OUTPUT_FILE:
          env.VITEST_JUNIT_OUTPUT_FILE ??
          (virtualIndices.length === 1
            ? `test-report.${parsed.index}-${parsed.count}.junit.xml`
            : `test-report.${parsed.index}-${parsed.count}.${virtualIndex}-${effectiveCount}.junit.xml`),
      });
      if (status !== 0) exitCode = status;
    }
    return exitCode;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
