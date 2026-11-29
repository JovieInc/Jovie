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
