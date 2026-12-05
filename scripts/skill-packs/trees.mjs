// Read and write skill pack trees for freshness.mjs: upstream via plain git
// (ls-remote and shallow fetch, no REST API budget), our copy from disk.
// Upstream content is data: it is read and compared, never executed.

import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { spawnSync } from '../lib/child-process.mjs';

export const SHA = /^[a-f0-9]{40}$/;

function git(args, options = {}) {
  const result = spawnSync('git', args, { encoding: 'buffer', ...options });
  if (result.status !== 0) {
    const stderr = result.stderr ? result.stderr.toString().trim() : '';
    throw new Error(`git ${args.join(' ')} failed: ${stderr}`);
  }
  return result.stdout;
}

/** Newest default-branch commit of a public GitHub repo, via git ls-remote. */
export function resolveUpstreamHead(source) {
  const out = git(['ls-remote', `https://github.com/${source}.git`, 'HEAD'], {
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
  const out = git(['ls-remote', '--tags', `https://github.com/${source}.git`], {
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
  return new Map([...tree].filter(([rel]) => keep(rel)));
}

/**
 * Read `path` of `source` at each commit into memory: rel -> {mode, data}.
 * One shallow fetch per commit into a scratch repo; nothing is checked out.
 */
export function readUpstreamTrees(source, shas, path, scratch, paths = {}) {
  const repo = join(scratch, source.replace('/', '__'));
  if (!existsSync(repo)) {
    mkdirSync(repo, { recursive: true });
    git(['init', '-q', repo]);
  }
  const trees = {};
  for (const sha of new Set(shas)) {
    git(
      [
        '-C',
        repo,
        'fetch',
        '-q',
        '--depth',
        '1',
        `https://github.com/${source}.git`,
        sha,
      ],
      {
        timeout: 300_000,
      }
    );
    trees[sha] = readGitTree(repo, sha, paths[sha] ?? path);
    trees[sha].candidates = () => skillDirsIn(repo, sha);
  }
  return trees;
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
  const files = new Map();
  for (const line of listing.split('\0').filter(Boolean)) {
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
