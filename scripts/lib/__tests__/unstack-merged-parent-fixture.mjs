import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync, spawnSync } from '../child-process.mjs';

export const repoRoot = resolve(import.meta.dirname, '../../..');
export const script = resolve(repoRoot, 'scripts/unstack-merged-parent.sh');

// Synthetic repositories must not inherit host signing, hooks, or Git routing.
// Repository-local hooks remain active for the behavioral controls below.
export const fixtureEnv = {
  ...Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))
  ),
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
};

const dirs = [];
const seedDirs = [];
/** @type {Map<string, { remote: string, parentTip: string, childSha: string, grandSha: string }>} */
const seeds = new Map();
let policyArchive = null;

export function cleanupUnstackFixtureCases() {
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true });
}

export function cleanupUnstackFixtureSeeds() {
  seeds.clear();
  for (const dir of seedDirs.splice(0))
    rmSync(dir, { recursive: true, force: true });
}

export function git(cwd, ...args) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: {
      ...fixtureEnv,
      GIT_AUTHOR_NAME: 't',
      GIT_AUTHOR_EMAIL: 't@example.com',
      GIT_COMMITTER_NAME: 't',
      GIT_COMMITTER_EMAIL: 't@example.com',
    },
  }).trim();
}

function commitFile(cwd, file, content, message) {
  writeFileSync(join(cwd, file), content);
  git(cwd, 'add', file);
  git(cwd, 'commit', '-q', '-m', message);
  return git(cwd, 'rev-parse', 'HEAD');
}

function topologyKey({
  childConflicts = false,
  policyCheckout = false,
  commentOverride = false,
} = {}) {
  return [
    childConflicts ? '1' : '0',
    policyCheckout ? '1' : '0',
    commentOverride ? '1' : '0',
  ].join('');
}

function getPolicyArchive() {
  if (policyArchive) return policyArchive;
  policyArchive = execFileSync(
    'git',
    [
      'archive',
      'HEAD',
      'scripts/lanes',
      'scripts/apiclient',
      'packages/api-client/providers.json',
      'scripts/lib/gh-retry.sh',
      'scripts/lib/upsert-pr-comment.sh',
    ],
    { cwd: repoRoot, maxBuffer: 8 * 1024 * 1024 }
  );
  return policyArchive;
}

/**
 * main: base -> squash(parent) -> unrelated
 * parent (PR 10, merged): base -> P1 -> P2
 * child (PR 11): P2 -> C1           (stacked on parent)
 * grandchild (PR 12): C1 -> G1      (stacked on child)
 *
 * Non-policy topologies are built once and cloned per test. Policy/comment
 * overrides embed absolute marker paths, so those stay per-test builds.
 */
function buildSeedInto(
  dir,
  {
    childConflicts = false,
    policyCheckout = false,
    commentOverride = false,
  } = {}
) {
  const remote = join(dir, 'remote.git');
  const work = join(dir, 'work');
  git(dir, 'init', '-q', '--bare', '-b', 'main', remote);
  git(dir, 'clone', '-q', remote, work);
  git(work, 'checkout', '-q', '-b', 'main');
  if (policyCheckout) {
    execFileSync('tar', ['-x', '-C', work], { input: getPolicyArchive() });
    writeFileSync(
      join(work, 'scripts/unstack-merged-parent.sh'),
      readFileSync(script)
    );
    git(work, 'add', 'scripts', 'packages');
  }
  commitFile(work, 'base.txt', 'base\n', 'base');
  git(work, 'push', '-q', 'origin', 'main');

  git(work, 'checkout', '-q', '-b', 'parent');
  commitFile(work, 'parent.txt', 'p1\n', 'P1');
  const parentTip = commitFile(work, 'parent.txt', 'p1\np2\n', 'P2');
  git(work, 'checkout', '-q', '-b', 'child');
  const childFile = childConflicts ? 'parent.txt' : 'child.txt';
  let childSha = commitFile(work, childFile, 'child\n', 'C1');
  if (policyCheckout) {
    childSha = commitFile(
      work,
      'scripts/lanes/pr_events.py',
      `from pathlib import Path\nPath(${JSON.stringify(join(dir, 'child-policy-executed'))}).write_text('unsafe')\nraise RuntimeError('child policy executed')\n`,
      'child policy override'
    );
  }
  if (commentOverride) {
    childSha = commitFile(
      work,
      'scripts/lib/upsert-pr-comment.sh',
      `#!/usr/bin/env bash\nprintf unsafe > '${join(dir, 'child-comment-executed')}'\n`,
      'child comment override'
    );
  }
  git(work, 'checkout', '-q', '-b', 'grandchild');
  const grandSha = commitFile(work, 'grand.txt', 'g\n', 'G1');

  git(work, 'checkout', '-q', 'main');
  if (childConflicts) {
    // main later rewrites the same line the child touched.
    commitFile(work, 'parent.txt', 'p1\np2\n', 'squash parent');
    commitFile(work, 'parent.txt', 'rewritten on main\n', 'main edit');
  } else {
    commitFile(work, 'parent.txt', 'p1\np2\n', 'squash parent');
    commitFile(work, 'other.txt', 'x\n', 'unrelated');
  }
  git(
    work,
    'push',
    '-q',
    'origin',
    'main',
    'parent',
    'child',
    'grandchild',
    `${parentTip}:refs/pull/10/head`
  );
  return {
    remote,
    work,
    parentTip,
    childSha,
    grandSha,
  };
}

function buildSeed(opts = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'unstack-seed-'));
  seedDirs.push(dir);
  const built = buildSeedInto(dir, opts);
  rmSync(built.work, { recursive: true, force: true });
  return {
    remote: built.remote,
    parentTip: built.parentTip,
    childSha: built.childSha,
    grandSha: built.grandSha,
  };
}

function ensureSeed(opts) {
  // Policy/comment overrides embed absolute marker paths for the fixture dir.
  // Those must stay per-test so the "unsafe path did not run" assertions bind
  // to this case's directory rather than a shared seed.
  if (opts.policyCheckout || opts.commentOverride) return null;
  const key = topologyKey(opts);
  const cached = seeds.get(key);
  if (cached) return cached;
  const seed = buildSeed(opts);
  seeds.set(key, seed);
  return seed;
}

function materializeRemote(opts) {
  const seed = ensureSeed(opts);
  const dir = mkdtempSync(join(tmpdir(), 'unstack-'));
  dirs.push(dir);
  if (seed) {
    const remote = join(dir, 'remote.git');
    const work = join(dir, 'work');
    // Transport cloning preserves every ref without traversing a live object store.
    git(dir, 'clone', '-q', '--mirror', '--no-local', seed.remote, remote);
    git(dir, 'clone', '-q', remote, work);
    return {
      dir,
      remote,
      work,
      parentTip: seed.parentTip,
      childSha: seed.childSha,
      grandSha: seed.grandSha,
    };
  }
  return { dir, ...buildSeedInto(dir, opts) };
}

export function fixture({
  childConflicts = false,
  parentMerged = true,
  parentBase = 'main',
  activeClaim = '',
  policyCheckout = false,
  commentOverride = false,
} = {}) {
  const { dir, remote, work, parentTip, childSha, grandSha } =
    materializeRemote({
      childConflicts,
      policyCheckout,
      commentOverride,
    });
  const prs = {
    11: {
      number: 11,
      state: 'OPEN',
      isDraft: true,
      isCrossRepository: false,
      headRefName: 'child',
      headRefOid: childSha,
      baseRefName: 'parent',
      labels: [],
      comments: activeClaim
        ? [
            {
              body: `🤖 lane claim kind=${activeClaim} sha=${childSha} host=gem at=${new Date().toISOString()}`,
              user: { login: 'jovie-bot[bot]', type: 'Bot' },
            },
          ]
        : [],
    },
    12: {
      number: 12,
      state: 'OPEN',
      isDraft: true,
      isCrossRepository: false,
      headRefName: 'grandchild',
      headRefOid: grandSha,
      baseRefName: 'child',
      labels: [],
    },
  };
  const closedByHead = parentMerged
    ? {
        parent: [
          {
            number: 10,
            merged_at: '2026-10-01T00:00:00Z',
            base: { ref: parentBase },
            head: { sha: parentTip },
          },
        ],
      }
    : { parent: [{ number: 10, merged_at: null, head: { sha: parentTip } }] };
  writeFileSync(join(dir, 'prs.json'), JSON.stringify(prs));
  writeFileSync(join(dir, 'closed.json'), JSON.stringify(closedByHead));
  writeFileSync(
    join(dir, 'gh'),
    `#!/usr/bin/env bash
set -euo pipefail
D="${dir}"
echo "$*" >> "$D/calls.log"
args=("$@")
jq_expr=""
for ((i=0; i<\${#args[@]}; i++)); do
  if [[ "\${args[$i]}" == "--jq" ]]; then jq_expr="\${args[$((i+1))]}"; fi
done
emit() { if [[ -n "$jq_expr" ]]; then jq -r "$jq_expr"; else cat; fi; }
if [[ "$1 $2" == "pr view" ]]; then
  if [[ -f "$D/state-fault" ]]; then cat "$D/state-fault"; exit 0; fi
  jq -c --arg n "$3" '.[$n]' "$D/prs.json" | emit
elif [[ "$1 $2" == "pr list" ]]; then
  base=""
  for ((i=0; i<\${#args[@]}; i++)); do
    if [[ "\${args[$i]}" == "--base" ]]; then base="\${args[$((i+1))]}"; fi
  done
  jq -c --arg b "$base" '[.[] | select(.baseRefName == $b)]' "$D/prs.json" | emit
elif [[ "$1" == "api" && "$2" == *"pulls?state=closed"* ]]; then
  head="\${2#*head=}"; head="\${head#*:}"; head="\${head%%&*}"
  jq -c --arg h "$head" '.[$h] // []' "$D/closed.json" | emit
elif [[ "$1" == "api" && "$*" == *"/comments"* ]]; then
  if [[ -f "$D/claim-fault" ]]; then exit "$(cat "$D/claim-fault")"; fi
  number=""
  for arg in "$@"; do
    if [[ "$arg" == *"/issues/"*"/comments"* ]]; then number="\${arg#*/issues/}"; number="\${number%%/*}"; fi
    if [[ "$arg" == -i || "$arg" == --include ]]; then printf 'HTTP/2 200\\ncontent-type: application/json\\n\\n'; fi
  done
  jq -c --arg n "$number" '.[$n].comments // []' "$D/prs.json" | emit
fi
`
  );
  chmodSync(join(dir, 'gh'), 0o755);
  return {
    dir,
    remote,
    work,
    parentTip,
    childSha,
    grandSha,
    script: policyCheckout
      ? join(work, 'scripts/unstack-merged-parent.sh')
      : script,
  };
}

export function run(fx, env = {}) {
  return spawnSync('bash', [fx.script], {
    cwd: fx.work,
    encoding: 'utf8',
    env: {
      ...fixtureEnv,
      PATH: `${fx.dir}:${process.env.PATH}`,
      REPO: 'JovieInc/Jovie',
      CHILD_PR: '11',
      GH_RETRY_ATTEMPTS: '1',
      GH_TOKEN: 'unstack-fixture-token',
      GITHUB_TOKEN: '',
      LANES_STATE: join(fx.dir, 'state'),
      JOVIE_API_STATE_DIR: join(fx.dir, 'state'),
      GIT_AUTHOR_NAME: 't',
      GIT_AUTHOR_EMAIL: 't@example.com',
      GIT_COMMITTER_NAME: 't',
      GIT_COMMITTER_EMAIL: 't@example.com',
      ...env,
    },
  });
}

export function remoteLog(fx, range) {
  return git(fx.remote, 'log', '--format=%s', range)
    .split('\n')
    .filter(Boolean);
}

export function afterRebase(fx, body) {
  const hook = join(fx.work, '.git/hooks/post-rewrite');
  writeFileSync(
    hook,
    `#!/usr/bin/env bash\nset -euo pipefail\n[[ "$1" == rebase ]] || exit 0\n${body}\n`
  );
  chmodSync(hook, 0o755);
}

export function changePrAfterRebase(fx, expression) {
  afterRebase(
    fx,
    `jq '${expression}' '${fx.dir}/prs.json' > '${fx.dir}/next.json'\nmv '${fx.dir}/next.json' '${fx.dir}/prs.json'`
  );
}
