import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function git(cwd, args) {
  return execFileSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8',
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_NO_LAZY_FETCH: '1' },
  });
}

/**
 * A real blobless clone. `git ls-tree -l` prints BAD for missing blobs, which
 * is not a size. The full worktree is only for the API-size stub.
 */
// Newer git prints BAD for a size it cannot fetch; git 2.43 refuses the whole
// listing. Either way the checkout cannot see the size.
function sizesAreUnreadable(cwd, tree) {
  try {
    return git(cwd, ['ls-tree', '-r', '-l', '-z', tree]).includes('BAD');
  } catch (error) {
    return /could not fetch/.test(String(error?.stderr ?? error));
  }
}

export function bloblessCheckout() {
  const root = mkdtempSync(join(tmpdir(), 'byte-budget-blobless-'));
  const src = join(root, 'src.git');
  const work = join(root, 'work');
  const dst = join(root, 'dst');
  execFileSync('git', ['init', '-q', '-b', 'main', '--bare', src]);
  execFileSync('git', ['-C', src, 'config', 'uploadpack.allowFilter', 'true']);
  execFileSync('git', ['clone', '-q', src, work]);
  git(work, ['config', 'user.email', 'budget@example.invalid']);
  git(work, ['config', 'user.name', 'Budget']);
  writeFileSync(join(work, 'keep.txt'), 'base');
  git(work, ['add', 'keep.txt']);
  git(work, ['-c', 'core.hooksPath=/dev/null', 'commit', '-q', '-m', 'base']);
  const baseSha = git(work, ['rev-parse', 'HEAD']).trim();
  git(work, ['checkout', '-q', '-b', 'pr']);
  writeFileSync(join(work, 'add.txt'), 'hello');
  git(work, ['add', 'add.txt']);
  git(work, ['-c', 'core.hooksPath=/dev/null', 'commit', '-q', '-m', 'add']);
  const headSha = git(work, ['rev-parse', 'HEAD']).trim();
  git(work, [
    'push',
    '-q',
    'origin',
    'HEAD:refs/heads/pr',
    `${baseSha}:refs/heads/main`,
  ]);
  execFileSync('git', [
    'clone',
    '-q',
    '--filter=blob:none',
    '--no-checkout',
    `file://${src}`,
    dst,
  ]);
  git(dst, [
    'fetch',
    '-q',
    '--filter=blob:none',
    'origin',
    'refs/heads/pr:refs/heads/pr',
  ]);
  const merged = git(dst, [
    'merge-tree',
    '--write-tree',
    '--no-messages',
    '-X',
    'find-renames=100%',
    `--merge-base=${baseSha}`,
    baseSha,
    headSha,
  ])
    .trim()
    .split('\n')[0];
  return {
    root,
    cwd: dst,
    work,
    baseSha,
    headSha,
    bloblessSizesAreBad: sizesAreUnreadable(dst, merged),
    git: args => git(work, args),
  };
}

export function localGithub(git, baseSha, headSha) {
  const treeFor = sha => {
    const treeSha = git(['rev-parse', `${sha}^{tree}`]).trim();
    const listing = git(['ls-tree', '-r', '-t', '-l', '-z', treeSha]);
    const tree = listing
      .split('\0')
      .filter(Boolean)
      .map(record => {
        const match =
          /^(\d{6}) (blob|tree|commit) ([0-9a-f]{40}) +(-|\d+)\t(.+)$/s.exec(
            record
          );
        const [, mode, type, sha, size, path] = match;
        return {
          mode,
          path,
          sha,
          type,
          ...(size === '-' ? {} : { size: Number(size) }),
        };
      });
    return { treeSha, payload: { sha: treeSha, truncated: false, tree } };
  };
  return {
    github: {
      rest: {
        repos: {
          compareCommitsWithBasehead: async () => ({
            data: { merge_base_commit: { sha: baseSha } },
          }),
        },
        git: {
          getCommit: async ({ commit_sha: sha }) => ({
            data: { sha, tree: { sha: treeFor(sha).treeSha } },
          }),
          getTree: async ({ tree_sha: sha }) => ({
            data: [baseSha, headSha]
              .map(commit => treeFor(commit))
              .find(tree => tree.treeSha === sha).payload,
          }),
        },
      },
    },
    owner: 'JovieInc',
    repo: 'Jovie',
  };
}
