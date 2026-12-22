import { execFileSync } from 'node:child_process';

export function hideBlobSizes() {
  return (cmd, args, opts) => {
    if (args.includes('fetch')) return '';
    const out = execFileSync(cmd, args, opts);
    if (!args.includes('ls-tree')) return out;
    return String(out).replace(/ +\d+\t/g, ' -\t');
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
