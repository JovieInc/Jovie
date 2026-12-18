// Read and write skill pack trees for freshness.mjs: upstream via plain git
// (ls-remote and shallow fetch, no REST API budget), our copy from disk.
// Upstream content is data: it is read and compared, never executed.

import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { spawnSync } from '../lib/child-process.mjs';

export const SHA = /^[a-f0-9]{40}$/;
export const SOURCE = /^[a-zA-Z0-9][a-zA-Z0-9-]*\/[a-zA-Z0-9][a-zA-Z0-9._-]*$/;

function upstreamUrl(source) {
  if (!SOURCE.test(source)) throw new Error('invalid GitHub source');
  return `https://github.com/${source}.git`;
}

function git(args, options = {}) {
  const result = spawnSync('git', args, {
    encoding: null,
    timeout: 60_000,
    maxBuffer: 8 * 1024 * 1024,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    ...options,
  });
  if (result.status !== 0) {
    const stderr =
      result.stderr?.toString().trim().slice(0, 1000) ||
      result.error?.message ||
      'unknown git error';
    throw new Error(`git ${args.join(' ')} failed: ${stderr}`);
  }
  return result.stdout;
}

/** Newest default-branch commit of a public GitHub repo, via git ls-remote. */
export function resolveUpstreamHead(source) {
  const out = git(['ls-remote', upstreamUrl(source), 'HEAD'], {
    timeout: 60_000,
  }).toString();
  const sha = out.split(/\s+/)[0];
  if (!SHA.test(sha)) throw new Error(`${source}: no HEAD from ls-remote`);
  return sha;
}

/**
 * Newest stable release tag of a public GitHub repo, via git ls-remote: the
 * highest tag whose name matches `pattern`, compared part by part as numbers,
 * peeled to its commit. Packs whose default branch runs ahead of releases
 * track this instead of HEAD.
 */
export function resolveUpstreamTag(source, pattern) {
  const out = git(['ls-remote', '--tags', upstreamUrl(source)], {
    timeout: 60_000,
  }).toString();
  return newestTag(out, pattern, source);
}

/** Pure part of resolveUpstreamTag, over `git ls-remote --tags` output. */
export function newestTag(listing, pattern, source = 'upstream') {
  const match = new RegExp(pattern);
  const commits = new Map();
  for (const line of listing.split('\n').filter(Boolean)) {
    const [sha, ref] = line.split(/\s+/);
    const name = ref.replace(/^refs\/tags\//, '');
    const peeled = name.endsWith('^{}');
    const tag = peeled ? name.slice(0, -3) : name;
    if (!match.test(tag) || !SHA.test(sha)) continue;
    // An annotated tag lists its own object first and the commit as ^{}.
    if (peeled || !commits.has(tag)) commits.set(tag, sha);
  }
  const parts = tag => tag.match(/\d+/g).map(Number);
  const newest = [...commits.keys()].sort((a, b) => {
    const [x, y] = [parts(a), parts(b)];
    for (let i = 0; i < Math.max(x.length, y.length); i += 1) {
      if ((x[i] ?? 0) !== (y[i] ?? 0)) return (y[i] ?? 0) - (x[i] ?? 0);
    }
    return 0;
  })[0];
  if (!newest) throw new Error(`${source}: no tag matches ${pattern}`);
  return { sha: commits.get(newest), tag: newest };
}

/** `*` and `?` stay inside one path segment; `**` spans segments. */
function globToRegExp(glob) {
  let out = '';
  for (let i = 0; i < glob.length; i += 1) {
    const char = glob[i];
    if (char === '*' && glob[i + 1] === '*') {
      const slash = glob[i + 2] === '/';
      out += slash ? '(?:.*/)?' : '.*';
      i += slash ? 2 : 1;
    } else if (char === '*') out += '[^/]*';
    else if (char === '?') out += '[^/]';
    else out += char.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${out}$`);
}

/**
 * A pack's `scope` narrows which upstream files we track: `include` globs
 * (default everything) minus `exclude` globs. Files outside it are neither
 * merged nor risk-scanned; our copy of them is left alone.
 */
export function inScope(scope) {
  if (!scope) return () => true;
  const include = (scope.include ?? ['**']).map(globToRegExp);
  const exclude = (scope.exclude ?? []).map(globToRegExp);
  return rel =>
    include.some(re => re.test(rel)) && !exclude.some(re => re.test(rel));
}

export function scopeTree(tree, scope) {
  const keep = inScope(scope);
  const scoped = new Map();
  for (const [rel, entry] of tree) {
    if (!keep(rel)) continue;
    const excluded = scope?.excludeSections?.[rel];
    if (
      !Array.isArray(excluded) ||
      !excluded.length ||
      entry.mode !== '100644' ||
      isBinary(entry.data)
    ) {
      scoped.set(rel, entry);
      continue;
    }
    let skipLevel = 0;
    let fence = '';
    const lines = entry.data.toString('utf8').split('\n');
    const retained = lines.filter(line => {
      const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
      if (marker) {
        if (!fence) fence = marker[1];
        else if (marker[1].startsWith(fence) && !marker[2].trim()) fence = '';
        return skipLevel === 0;
      }
      const heading = !fence && /^(#{1,6})[ \t]+\S/.exec(line);
      if (heading) {
        const level = heading[1].length;
        if (skipLevel && level <= skipLevel) skipLevel = 0;
        if (!skipLevel && excluded.includes(line.trimEnd())) skipLevel = level;
      }
      return skipLevel === 0;
    });
    scoped.set(rel, {
      ...entry,
      data: Buffer.from(retained.join('\n')),
    });
  }
  return scoped;
}

/**
 * Read `path` of `source` at each commit into memory: rel -> {mode, data}.
 * One shallow fetch per commit into a scratch repo; nothing is checked out.
 */
export function readUpstreamTrees(source, shas, path, scratch, paths = {}) {
  const trees = {};
  for (const sha of new Set(shas)) {
    const repo = fetchUpstreamCommit(source, sha, scratch);
    trees[sha] = readGitTree(repo, sha, paths[sha] ?? path);
    trees[sha].candidates = () => skillDirsIn(repo, sha);
  }
  return trees;
}

/** Reuse each commit within a run; fetch trees, lazily reading only needed blobs. */
function fetchUpstreamCommit(source, sha, scratch) {
  const url = upstreamUrl(source);
  if (!SHA.test(sha)) throw new Error(`${source}: invalid commit ref`);
  const repo = join(scratch, source.replace('/', '__'));
  if (!existsSync(repo)) {
    mkdirSync(repo, { recursive: true });
    git(['init', '-q', repo]);
    git(['-C', repo, 'remote', 'add', 'origin', url]);
  }
  const have = spawnSync(
    'git',
    ['-C', repo, 'cat-file', '-e', `${sha}^{commit}`],
    {
      timeout: 10_000,
      env: { ...process.env, GIT_NO_LAZY_FETCH: '1', GIT_TERMINAL_PROMPT: '0' },
    }
  );
  if (have.status !== 0) {
    git([
      '-C',
      repo,
      'fetch',
      '-q',
      '--depth=1',
      '--filter=blob:none',
      '--no-tags',
      '--no-auto-maintenance',
      'origin',
      sha,
    ]);
  }
  return repo;
}

/** Discover skill directories and their complete tree hashes without reading blobs. */
export function readSkillCatalog(source, sha, root, scratch) {
  const repo = fetchUpstreamCommit(source, sha, scratch);
  const listing = git([
    '-C',
    repo,
    'ls-tree',
    '-r',
    '-t',
    '-z',
    sha,
    '--',
    root,
  ]);
  return parseSkillCatalog(listing.toString(), root);
}

export function parseSkillCatalog(listing, root) {
  const directories = new Map();
  const skills = [];
  for (const row of listing.split('\0').filter(Boolean)) {
    const tab = row.indexOf('\t');
    const [mode, type, hash] = row.slice(0, tab).split(' ');
    const path = row.slice(tab + 1);
    if (tab < 0 || !SHA.test(hash)) throw new Error('invalid git tree listing');
    if (path !== root && !path.startsWith(`${root}/`)) continue;
    if (type === 'tree') directories.set(path, hash);
    if (path.endsWith('/SKILL.md')) {
      if (type !== 'blob' || !['100644', '100755'].includes(mode))
        throw new Error(`${path}: SKILL.md must be a regular file`);
      skills.push(path.slice(0, -'/SKILL.md'.length));
    }
  }
  return new Map(
    outermostSkillRoots(skills).map(path => {
      const tree = directories.get(path);
      if (!tree) throw new Error(`${path}: missing skill directory tree`);
      return [path, tree];
    })
  );
}

/** Nested SKILL.md copies belong to their parent skill's complete tree hash. */
export function outermostSkillRoots(paths) {
  const unique = [...new Set(paths)];
  return unique
    .sort()
    .filter(
      path =>
        !unique.some(
          parent =>
            parent !== path && (parent === '' || path.startsWith(`${parent}/`))
        )
    );
}

/** Every directory holding a SKILL.md at `sha`, for a moved-path hint. */
function skillDirsIn(repo, sha) {
  return git(['-C', repo, 'ls-tree', '-r', '--name-only', sha])
    .toString()
    .split('\n')
    .filter(name => name.endsWith('/SKILL.md'))
    .map(name => name.slice(0, -'/SKILL.md'.length));
}

function readGitTree(repo, sha, path) {
  const prefix = path ? `${path.replace(/\/$/, '')}/` : '';
  const listing = git([
    '-C',
    repo,
    'ls-tree',
    '-r',
    '-z',
    sha,
    '--',
    ...(path ? [path] : []),
  ]).toString();
  const rows = listing.split('\0').filter(Boolean);
  const objects = rows
    .map(row => row.slice(0, row.indexOf('\t')).split(' '))
    .filter(([, type]) => type === 'blob')
    .map(([, , object]) => object);
  prefetchBlobs(repo, objects);
  const files = new Map();
  for (const line of rows) {
    const [meta, name] = line.split('\t');
    const [mode, type, object] = meta.split(' ');
    if (type !== 'blob') continue; // submodules are not vendored
    if (!name.startsWith(prefix) && prefix) continue;
    const rel = name.slice(prefix.length);
    const data = git(['-C', repo, 'cat-file', 'blob', object]);
    files.set(rel, { mode, data });
  }
  return files;
}

// Partial clones otherwise lazily fetch once per cat-file. Ask for only the
// missing blobs in bounded batches, so a reference pack needs a few fetches.
function prefetchBlobs(repo, objects) {
  if (!objects.length) return;
  const listing = git(['-C', repo, 'cat-file', '--batch-check'], {
    input: `${[...new Set(objects)].join('\n')}\n`,
    env: { ...process.env, GIT_NO_LAZY_FETCH: '1', GIT_TERMINAL_PROMPT: '0' },
  }).toString();
  const missing = listing
    .split('\n')
    .filter(line => line.endsWith(' missing'))
    .map(line => line.split(' ')[0]);
  if (missing.some(object => !SHA.test(object)))
    throw new Error('invalid missing blob ref');
  for (let i = 0; i < missing.length; i += 256) {
    git(
      [
        '-C',
        repo,
        'fetch',
        '-q',
        '--no-tags',
        '--no-auto-maintenance',
        '--no-write-fetch-head',
        'origin',
        '--stdin',
      ],
      {
        input: `${missing.slice(i, i + 256).join('\n')}\n`,
      }
    );
  }
}

/** Our vendored copy: rel -> {mode, data}. */
export function readLocalTree(dir) {
  const files = new Map();
  if (!existsSync(dir)) return files;
  (function walk(absolute) {
    for (const entry of readdirSync(absolute, { withFileTypes: true })) {
      if (entry.name === '.git' || entry.name === 'node_modules') continue;
      const full = join(absolute, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) {
        const executable = (statSync(full).mode & 0o111) !== 0;
        files.set(relative(dir, full).split(sep).join('/'), {
          mode: executable ? '100755' : '100644',
          data: readFileSync(full),
        });
      }
    }
  })(dir);
  return files;
}

export const same = (a, b) =>
  a === b ||
  (a !== undefined && b !== undefined && Buffer.compare(a.data, b.data) === 0);

export function isBinary(buffer) {
  return buffer.subarray(0, 8000).includes(0);
}

function safePathParts(path) {
  if (typeof path !== 'string' || /[\\\x00-\x1f:]/.test(path))
    throw new Error(`unsafe filesystem path: ${path}`);
  const parts = path.split('/');
  if (parts.some(part => ['', '.', '..', '.git'].includes(part.toLowerCase())))
    throw new Error(`unsafe filesystem path: ${path}`);
  return parts;
}

/** Validate every resolver and planned target before the first pack mutation. */
export function prepareTreeWrites(root, localPaths, after) {
  const repository = realpathSync(root);
  const declared = new Set(
    localPaths.map(path => join(repository, ...safePathParts(path)))
  );
  const destinations = new Set();
  for (const path of localPaths) {
    const parts = safePathParts(path);
    let absolute = repository;
    for (const [index, part] of parts.entries()) {
      absolute = join(absolute, part);
      const stat = lstatSync(absolute);
      // Existing resolver aliases may point only at another declared pack root.
      if (index === parts.length - 1 && stat.isSymbolicLink()) {
        if (!declared.has(realpathSync(absolute)))
          throw new Error(`${path}: unsafe resolver alias`);
      } else if (!stat.isDirectory()) {
        throw new Error(`${absolute}: not a directory`);
      }
    }
    destinations.add(realpathSync(absolute));
  }
  const writes = [];
  for (const absolute of destinations) {
    const before = readLocalTree(absolute);
    for (const path of new Set([...before.keys(), ...after.keys()])) {
      const parts = safePathParts(path);
      const file = after.get(path);
      if (file && !['100644', '100755'].includes(file.mode))
        throw new Error(`${path}: not a regular file`);
      let target = absolute;
      for (const [index, part] of parts.entries()) {
        target = join(target, part);
        const leaf = index === parts.length - 1;
        if (!leaf && after.has(parts.slice(0, index + 1).join('/')))
          throw new Error(`${target}: not a directory in planned tree`);
        const stat = lstatSync(target, { throwIfNoEntry: false });
        if (stat && (leaf ? !stat.isFile() : !stat.isDirectory()))
          throw new Error(
            `${target}: not a ${leaf ? 'regular file' : 'directory'}`
          );
      }
    }
    writes.push({ absolute, before });
  }
  return writes;
}

export function writeTree(dir, before, after) {
  for (const rel of before.keys()) {
    if (!after.has(rel)) rmSync(join(dir, rel), { force: true });
  }
  for (const [rel, file] of after) {
    const previous = before.get(rel);
    if (same(previous, file) && previous?.mode === file.mode) continue;
    const target = join(dir, rel);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, file.data);
    chmodSync(target, file.mode === '100755' ? 0o755 : 0o644);
  }
}
