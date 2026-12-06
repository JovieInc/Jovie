import { spawnSync } from 'node:child_process';
import {
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const packageName = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;
const stableVersion = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const registry = 'https://registry.npmjs.org';
const day = 86_400_000;
const sections = ['dependencies', 'devDependencies', 'optionalDependencies'];

const readJson = path => JSON.parse(readFileSync(path, 'utf8'));
const writeJson = (path, json) =>
  writeFileSync(path, `${JSON.stringify(json, null, 2)}\n`);

function compareVersions(left, right) {
  const a = left.split('.').map(Number);
  const b = right.split('.').map(Number);
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

function updateTier(from, to) {
  const [major, minor] = from.split('.');
  const [nextMajor, nextMinor] = to.split('.');
  if (major !== nextMajor || (major === '0' && minor !== nextMinor)) {
    return { days: 7, compatibility: true };
  }
  return { days: minor === nextMinor ? 1 : 3, compatibility: false };
}

export function selectRelease(from, metadata, now) {
  if (!stableVersion.test(from))
    throw new Error(`Invalid patch version: ${from}`);
  const to = Object.keys(metadata.versions ?? {})
    .filter(version => {
      if (!stableVersion.test(version) || compareVersions(version, from) <= 0) {
        return false;
      }
      const released = Date.parse(metadata.time?.[version]);
      return now - released >= updateTier(from, version).days * day;
    })
    .sort(compareVersions)
    .at(-1);
  return to ? { to, compatibility: updateTier(from, to).compatibility } : null;
}

function patchEntries(manifest) {
  return Object.entries(manifest.pnpm?.patchedDependencies ?? {}).map(
    ([spec, path]) => {
      const at = spec.lastIndexOf('@');
      const name = spec.slice(0, at);
      const from = spec.slice(at + 1);
      if (!packageName.test(name) || !stableVersion.test(from)) {
        throw new Error(`Expected an exact stable patch key: ${spec}`);
      }
      return { name, from, path, spec };
    }
  );
}

async function discover() {
  const entries = patchEntries(readJson('package.json'));
  if (new Set(entries.map(entry => entry.name)).size !== entries.length) {
    throw new Error('Expected one patched version per package');
  }
  const now = Date.now();
  const candidates = await Promise.all(
    entries.map(async ({ name, from }) => {
      const response = await fetch(`${registry}/${encodeURIComponent(name)}`, {
        signal: AbortSignal.timeout(30_000),
      });
      if (!response.ok) throw new Error(`${name}: npm HTTP ${response.status}`);
      const update = selectRelease(from, await response.json(), now);
      return update && { name, from, ...update };
    })
  );
  return candidates.filter(Boolean);
}

export function advancePolicy(manifest, spec, to, path, isDirect) {
  const entry = patchEntries(manifest).find(entry => entry.spec === spec);
  if (
    !entry ||
    !stableVersion.test(to) ||
    compareVersions(to, entry.from) <= 0
  ) {
    throw new Error(`Invalid patch upgrade ${spec} to ${to}`);
  }
  const { name, from } = entry;
  const policy = manifest.pnpm;
  policy.patchedDependencies = Object.fromEntries(
    Object.entries(policy.patchedDependencies).map(([key, value]) =>
      key === spec ? [`${name}@${to}`, path] : [key, value]
    )
  );
  const overrides = (policy.overrides ??= {});
  let movedOverride = false;
  for (const [selector, value] of Object.entries(overrides)) {
    const dependency = selector.split('>').at(-1);
    if (
      (dependency === name || dependency.startsWith(`${name}@`)) &&
      value === from
    ) {
      overrides[selector] = to;
      if (!selector.includes('>')) movedOverride = true;
    }
  }
  if (!isDirect && !movedOverride) overrides[spec] = to;
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    ...options,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(
      `${command} ${args.join(' ')} failed:\n${result.stdout ?? ''}${result.stderr ?? ''}`
    );
  }
  return result.stdout;
}

function checkPatch(spec, patch) {
  const directory = mkdtempSync(join(tmpdir(), 'pnpm-patch-check-'));
  try {
    const [packed] = JSON.parse(
      run(
        'npm',
        ['pack', spec, '--json', '--ignore-scripts', '--registry', registry],
        { cwd: directory }
      )
    );
    run('tar', ['-xzf', basename(packed.filename), '--strip-components=1'], {
      cwd: directory,
    });
    const result = spawnSync('git', ['apply', '--verbose', '--check', patch], {
      cwd: directory,
      encoding: 'utf8',
    });
    if (result.error) throw result.error;
    if (result.status === 0) return '';
    if (result.status !== 1)
      throw new Error(result.stderr ?? 'git apply failed');
    return result.stderr;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function prepare(name, from, to) {
  const root = readJson('package.json');
  const entry = patchEntries(root).find(
    entry => entry.name === name && entry.from === from
  );
  if (!entry || !stableVersion.test(to) || compareVersions(to, from) <= 0) {
    throw new Error(`Invalid candidate: ${name}@${from} → ${to}`);
  }
  const oldPath = entry.path;
  if (!oldPath.startsWith('patches/') || dirname(oldPath) !== 'patches') {
    throw new Error(`Expected a patch under patches/: ${oldPath}`);
  }
  const newSpec = `${name}@${to}`;
  const newPath = `patches/${name.replace('/', '__')}@${to}.patch`;
  const failure = checkPatch(newSpec, resolve(oldPath));

  const workspaces = JSON.parse(
    run('pnpm', ['list', '--recursive', '--depth=-1', '--json'])
  );
  const manifests = new Map([['package.json', root]]);
  for (const { path } of workspaces) {
    if (resolve(path) !== process.cwd()) {
      const file = join(path, 'package.json');
      manifests.set(file, readJson(file));
    }
  }
  let isDirect = false;
  for (const [file, manifest] of manifests) {
    let changed = false;
    for (const section of sections) {
      const dependencies = manifest[section];
      if ([from, `^${from}`, `~${from}`].includes(dependencies?.[name])) {
        dependencies[name] = to;
        changed = true;
        isDirect = true;
      }
    }
    if (changed && file !== 'package.json') writeJson(file, manifest);
  }
  advancePolicy(root, entry.spec, to, newPath, isDirect);
  writeJson('package.json', root);
  renameSync(oldPath, newPath);

  if (failure) return { failure };

  // Never run lifecycle scripts from freshly downloaded packages in this job.
  const flags = ['--ignore-scripts', '--ignore-pnpmfile'];
  run(
    'pnpm',
    ['install', '--lockfile-only', '--no-frozen-lockfile', ...flags],
    {
      stdio: 'inherit',
    }
  );
  run('pnpm', ['install', '--frozen-lockfile', ...flags], { stdio: 'inherit' });
  if (process.env.PATCH_VERIFY_SCRIPT === 'true') {
    run('node', ['scripts/lib/verify-patched-dependencies.mjs'], {
      stdio: 'inherit',
    });
  }
  return { failure: '' };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [mode, name, from, to] = process.argv.slice(2);
  if (mode === 'discover') {
    console.log(JSON.stringify(await discover()));
  } else if (mode === 'prepare') {
    const result = prepare(name, from, to);
    writeJson(
      join(process.env.RUNNER_TEMP, 'patched-dependency-result.json'),
      result
    );
  } else {
    throw new Error(
      'Usage: patched-dependency-update.mjs discover | prepare NAME FROM TO'
    );
  }
}
