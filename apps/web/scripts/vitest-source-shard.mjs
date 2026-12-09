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
import {
  CI_RESERVED_MS,
  loadDurations,
  partitionByDuration,
} from './vitest-duration-sequencer.mjs';
import { sourceRelativePath } from './vitest-source-shard-config.mjs';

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
        // The fast config inspects the original bare --changed argument.
        // Preserve its spelling as well as its value and CLI precedence.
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
  if (!/^[a-f\d]{40}$/u.test(values.get('--changed') ?? '')) {
    throw new Error('Source shards require an exact changed-base commit.');
  }
  if (!values.has('--config')) {
    throw new Error('Source shards require an explicit original config.');
  }
  return { index, count, config: resolve(values.get('--config')), run, list };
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
  // A file shared by multiple projects stays together. Its cost includes
  // every project instance; no project can disappear behind global filters.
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

/** Native listing is cheap only without --changed. Keep changed selection in
 * the final run, after an exact project-aware partition of those candidates.
 * execute returns the real Vitest subprocess status; any planning error fails.
 */
export async function runSourceShard(
  args,
  execute,
  { cwd = process.cwd(), env = process.env } = {}
) {
  const parsed = sourceShardArgs(args);
  // The selector belongs to this wrapper, not nested test:fast commands that
  // test files may launch. Keep every other caller-provided environment value.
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
    const manifest = planSourceShard(
      JSON.parse(readFileSync(listFile, 'utf8')),
      root,
      parsed
    );
    if (
      manifest.selected.some(record =>
        DESIGN_RATCHET_TESTS.has(sourceRelativePath(root, record.file))
      )
    ) {
      hydrateDesignRatchetBase(gitRoot, childEnv);
    }
    const configFile = join(directory, 'shard.config.mts');
    writeFileSync(configFile, sourceShardConfigText(parsed.config, manifest));
    console.log(
      `[source-vitest-shard] shard=${parsed.index}/${parsed.count} candidates=${manifest.candidates} files=${manifest.files} selected=${manifest.selected.length} manifest=${manifest.digest}`
    );
    // Replace the wrapper's one original --config; a duplicate CLI config is
    // ambiguous. Empty shards retain include:[] and still use Vitest's normal
    // no-affected-tests result/reporters rather than an empty command success.
    const run = parsed.run.map(arg =>
      arg.startsWith('--config=') ? `--config=${configFile}` : arg
    );
    return await execute(run, {
      ...childEnv,
      VITEST_JUNIT_OUTPUT_FILE:
        env.VITEST_JUNIT_OUTPUT_FILE ??
        `test-report.${parsed.index}-${parsed.count}.junit.xml`,
    });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
