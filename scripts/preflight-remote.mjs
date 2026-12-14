#!/usr/bin/env node
/**
 * Run `pnpm preflight:changed` on the Gem box instead of this machine.
 *
 *   pnpm preflight:remote [--host gem] [--no-push] [--dry-run] [preflight:changed args...]
 *
 * Laptops only host orchestration and sessions; vitest/tsc execute on Gem. The script:
 *  1. pushes the current branch (or with --no-push requires origin/<branch> == HEAD),
 *  2. acquires a host-wide slot before checkout or dependency installation,
 *  3. creates/reuses a worktree under the host's preflight root from a private
 *     clone, and installs with the repository's pinned Node and shared pnpm store,
 *  4. runs `pnpm preflight:changed` there with the same args (--body-file is shipped inline),
 *  5. streams output back and exits with the same status.
 * Only the pushed commit is checked; uncommitted local edits are warned about, not sent.
 */
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  EVIDENCE_MARKER,
  evidenceMatches,
  parseEvidence,
  SLOTS_BUSY_EXIT,
} from './lib/prepush-offload.mjs';

export const DEFAULT_HOST = 'gem';
// ponytail: 2 slots — Gem hit load 63/16 cores with 4 (2026-10-29); raise when lanes move off Gem.
export const DEFAULT_SLOTS = 2;

/** Filesystem-safe worktree name for a branch. */
export function branchSlug(branch) {
  return branch.replace(/[^A-Za-z0-9._-]+/g, '__').replace(/^\.+/, '_');
}

/** Split our flags from the ones forwarded verbatim to preflight:changed. */
export function parseRemoteArgs(argv, env = {}) {
  const a = {
    host: env.JOVIE_REMOTE_PREFLIGHT_HOST || DEFAULT_HOST,
    slots:
      Number.parseInt(env.JOVIE_REMOTE_PREFLIGHT_SLOTS ?? '', 10) ||
      DEFAULT_SLOTS,
    // 0 = wait for a slot indefinitely (manual runs). The pre-push hook passes a
    // limit so a full Gem hands off to free hosted runners instead of queuing.
    queueMaxSec:
      Number.parseInt(env.JOVIE_REMOTE_PREFLIGHT_QUEUE_MAX_SEC ?? '', 10) || 0,
    push: true,
    bundle: false,
    backend: 'gem',
    dryRun: false,
    repo: process.cwd(),
    bodyFile: undefined,
    forward: [],
  };
  for (let i = 0; i < argv.length; i += 1) {
    const f = argv[i];
    if (f === '--host') a.host = argv[++i];
    else if (f === '--backend') a.backend = argv[++i];
    else if (f === '--queue-max-sec')
      a.queueMaxSec = Number.parseInt(argv[++i], 10) || 0;
    else if (f === '--no-push') a.push = false;
    // ship HEAD as a git bundle (no push, so no recursion into pre-push) and
    // require passing evidence bound to the exact sha + tree
    else if (f === '--bundle') {
      a.bundle = true;
      a.push = false;
    } else if (f === '--dry-run') a.dryRun = true;
    else if (f === '--repo') a.repo = path.resolve(argv[++i]);
    else if (f === '--body-file') a.bodyFile = argv[++i];
    else a.forward.push(f);
    // flags that take a value must forward the value too
    if (['--base', '--pr', '--title'].includes(f)) a.forward.push(argv[++i]);
  }
  return a;
}

const q = s => `'${String(s).replace(/'/g, `'\\''`)}'`;

// Both the upload and checkout must resolve the same host-owned location.
const remoteStorage = `ROOT="$HOME/wt/remote-preflight"
ROOT_CONFIG="$HOME/.config/jovie-lanes/remote-preflight-root"
DEDICATED=0
if [ -e "$ROOT_CONFIG" ] || [ -L "$ROOT_CONFIG" ]; then
  if [ ! -f "$ROOT_CONFIG" ] || [ -L "$ROOT_CONFIG" ] || [ ! -O "$ROOT_CONFIG" ] ||
     [ "$(stat -c %a -- "$ROOT_CONFIG")" != 600 ]; then
    echo "[preflight:remote] invalid host workspace configuration" >&2
    exit ${SLOTS_BUSY_EXIT}
  fi
  ROOT=$(cat -- "$ROOT_CONFIG")
  if ! [[ "$ROOT" =~ ^/[A-Za-z0-9_./-]+$ ]] || [ ! -d "$ROOT" ] || [ ! -O "$ROOT" ] ||
     [ "$(realpath -- "$ROOT")" != "$ROOT" ] || [ "$(stat -c %a -- "$ROOT")" != 700 ] ||
     [ "$(stat -c %d -- "$ROOT")" = "$(stat -c %d -- "$HOME")" ]; then
    echo "[preflight:remote] dedicated workspace volume unavailable" >&2
    exit ${SLOTS_BUSY_EXIT}
  fi
  DEDICATED=1
fi
verify_storage_headroom() {
  [ "$DEDICATED" = 1 ] || return 0
  # Leave room for the default two simultaneous installs above the disk floor.
  if [ "$(stat -c %d -- "$ROOT")" = "$(stat -c %d -- "$HOME")" ] ||
     ! df -Pk -- "$ROOT" | awk 'NR==2 && $2>0 && $4>$2/20+16*1024*1024 {ok=1} END {exit !ok}'; then
    echo "[preflight:remote] dedicated workspace volume below storage reserve" >&2
    exit ${SLOTS_BUSY_EXIT}
  fi
}
verify_storage_headroom`;

export function buildRemoteBundleUpload(sha) {
  return `set -euo pipefail
${remoteStorage}
mkdir -p "$ROOT/.bundles"
temporary=$(mktemp "$ROOT/.bundles/.${sha}.XXXXXXXX")
trap 'rm -f -- "$temporary"' EXIT
cat > "$temporary"
mv -f -- "$temporary" "$ROOT/.bundles/${sha}.bundle"`;
}

/** The bash program streamed to `ssh <host> bash -s`. Pure so tests can inspect it. */
export function buildRemoteScript({
  slug,
  branch,
  sha,
  originUrl,
  slots,
  forward,
  bodyB64,
  bundle = false,
  queueMaxSec = 0,
}) {
  const fwd = forward.map(q).join(' ');
  const configuredCloneUrl = originUrl.replace(
    /^git@github\.com:([\w.-]+\/[\w.-]+)$/,
    'https://github.com/$1'
  );
  return `set -euo pipefail
${remoteStorage}
if [ "$DEDICATED" = 1 ]; then
  if [ -L "$ROOT/.tmp" ]; then
    echo "[preflight:remote] workspace temp directory is a link" >&2
    exit ${SLOTS_BUSY_EXIT}
  fi
  mkdir -m 700 -p "$ROOT/.tmp"
  export TMPDIR="$ROOT/.tmp"
fi
REPO="$ROOT/_repo"
DIR="$ROOT/${slug}"
mkdir -p "$ROOT" "$HOME/.cache/gem-remote-preflight-slots"
t0=$(date +%s)
# 1. host-wide concurrency gate: flock slots, queue instead of fail
slot=""
announced=0
tq=$(date +%s)
while [ -z "$slot" ]; do
  for i in $(seq 0 $((${slots} - 1))); do
    exec 9>"$HOME/.cache/gem-remote-preflight-slots/slot-$i.lock"
    if flock -n 9; then slot=$i; break; fi
  done
  if [ -z "$slot" ]; then
    [ $announced = 1 ] || { echo "[preflight:remote] all ${slots} remote slots busy; queued." >&2; announced=1; }
    if [ ${queueMaxSec} -gt 0 ] && [ $(( $(date +%s) - tq )) -ge ${queueMaxSec} ]; then
      echo "[preflight:remote] all ${slots} remote slots still busy after ${queueMaxSec}s; handing off (exit ${SLOTS_BUSY_EXIT})." >&2
      exit ${SLOTS_BUSY_EXIT}
    fi
    sleep 2
  fi
done
verify_storage_headroom
GEM_CHECKOUT=0
if [ "$(hostname -s)" = gem ]; then
  GEM_CHECKOUT=1
  REPO="$ROOT/.mirror"
  DIR="$ROOT/job-${slug}-$$"
  permit="$HOME/.local/state/jovie-lanes/current/checkout_capacity.py"
  if [ ! -r "$permit" ] || ! python3 "$permit" reserve "$REPO" "$DIR" --pid "$$"; then
    echo '[preflight:remote] Gem checkout capacity unavailable' >&2
    exit ${SLOTS_BUSY_EXIT}
  fi
  finish_gem_preflight() {
    rc=$?
    trap - EXIT
    cd "$ROOT"
    python3 "$permit" retire "$REPO" "$DIR" --pid "$$" || echo '[preflight:remote] Gem checkout held for recovery' >&2
    exit "$rc"
  }
  trap finish_gem_preflight EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM
  trap 'exit 129' HUP
fi
# 2. worktree (serialised: git worktree/branch config races under parallel runs)
exec 8>"$ROOT/.git.lock"; flock 8
${
  bundle
    ? `if [ ! -f "$ROOT/.bundles/${sha}.bundle" ]; then
  echo "[preflight:remote] commit bundle unavailable in this workspace" >&2
  exit ${SLOTS_BUSY_EXIT}
fi`
    : ''
}
if [ "$GEM_CHECKOUT" = 1 ] && [ ! -f "$REPO/HEAD" ]; then
  clone_url=${q(originUrl)}
  if [ "$DEDICATED" = 1 ]; then clone_url=${q(configuredCloneUrl)}; fi
  git clone --quiet --bare --filter=blob:none "$clone_url" "$REPO"
elif [ "$GEM_CHECKOUT" = 0 ] && [ ! -d "$REPO/.git" ]; then
  clone_url=${q(originUrl)}
  # Configured Gem storage is bootstrapped with the host's existing HTTPS Git transport.
  if [ "$DEDICATED" = 1 ]; then clone_url=${q(configuredCloneUrl)}; fi
  git clone --quiet --filter=blob:none "$clone_url" "$REPO"
fi
${
  bundle
    ? `git -C "$REPO" fetch --quiet --no-tags origin '+refs/heads/main:refs/remotes/origin/main'
git -C "$REPO" fetch --quiet --no-tags "$ROOT/.bundles/${sha}.bundle" ${q(`+HEAD:refs/preflight/${slug}`)}`
    : `git -C "$REPO" fetch --quiet --no-tags origin ${q(`+refs/heads/${branch}:refs/remotes/origin/${branch}`)} '+refs/heads/main:refs/remotes/origin/main'`
}
if [ -d "$DIR" ]; then
  git -C "$DIR" checkout --quiet --force --detach ${q(sha)}
else
  git -C "$REPO" worktree add --quiet --detach "$DIR" ${q(sha)}
fi
exec 8>&-
# 3. node from .nvmrc via user-level nvm, then cached install from the shared store
export NVM_DIR="$HOME/.nvm"; set +u; . "$NVM_DIR/nvm.sh"
cd "$DIR"
nvm use --silent >/dev/null 2>&1 || nvm install >/dev/null
set -u
export npm_config_store_dir="$HOME/.cache/remote-preflight/pnpm-store"
if [ "$DEDICATED" = 1 ] && { [ ! -d "$npm_config_store_dir" ] ||
     [ "$(stat -Lc %d -- "$npm_config_store_dir")" != "$(stat -c %d -- "$ROOT")" ]; }; then
  export npm_config_store_dir="$ROOT/.pnpm-store"
fi
stamp="$(sha256sum pnpm-lock.yaml | cut -c1-16)-$(node -v)"
if [ ! -d node_modules ] || [ "$(cat .remote-preflight-stamp 2>/dev/null)" != "$stamp" ]; then
  echo "[preflight:remote] pnpm install ($stamp)" >&2
  pnpm install --frozen-lockfile --prefer-offline --reporter=silent
  if [ "$GEM_CHECKOUT" = 0 ]; then echo "$stamp" > .remote-preflight-stamp; fi
fi
# 4. body file
body_args=()
${bodyB64 ? `mkdir -p "$ROOT/.bodies"; printf %s ${q(bodyB64)} | base64 -d > "$ROOT/.bodies/${slug}.md"; body_args=(--body-file "$ROOT/.bodies/${slug}.md")` : ''}
echo "[preflight:remote] ${slug} @ ${sha.slice(0, 9)} slot $slot setup $(( $(date +%s) - t0 ))s" >&2
set +e
# Fork-storm containment: run inside agent-preflight.slice (TasksMax 512) when installed on the host
# (scripts/capacity/install-agent-slices.sh); otherwise a plain run.
RUN=""; [ -x "$HOME/.local/bin/agent-run" ] && RUN="$HOME/.local/bin/agent-run preflight"
timeout 45m nice -n 10 $RUN pnpm preflight:changed ${fwd} "\${body_args[@]}"
rc=$?
echo "[preflight:remote] exit $rc total $(( $(date +%s) - t0 ))s" >&2
# evidence bound to the exact commit and tree that just ran
tree="$(git rev-parse HEAD^{tree})"
mkdir -p "$HOME/.cache/remote-preflight/evidence"
ev="$(printf '{"sha":"%s","tree":"%s","rc":%s,"host":"%s","at":"%s","totalS":%s}' "$(git rev-parse HEAD)" "$tree" "$rc" "$(hostname)" "$(date -u +%FT%TZ)" "$(( $(date +%s) - t0 ))")"
printf '%s\n' "$ev" > "$HOME/.cache/remote-preflight/evidence/$(git rev-parse HEAD).json"
echo "${EVIDENCE_MARKER} $ev"
exit $rc
`;
}

function git(cwd, args) {
  const r = spawnSync('git', args, {
    maxBuffer: 256 * 1024 * 1024,
    cwd,
    encoding: 'utf8',
  });
  return { ok: r.status === 0, out: (r.stdout || '').trim(), err: r.stderr };
}

export async function main({
  argv = process.argv.slice(2),
  env = process.env,
} = {}) {
  const a = parseRemoteArgs(argv, env);
  const branch = git(a.repo, ['rev-parse', '--abbrev-ref', 'HEAD']).out;
  const sha = git(a.repo, ['rev-parse', 'HEAD']).out;
  if (!branch || branch === 'HEAD' || branch === 'main') {
    console.error('[preflight:remote] needs a feature branch checked out');
    return 2;
  }
  if (git(a.repo, ['status', '--porcelain']).out)
    console.error(
      '[preflight:remote] warning: uncommitted changes are NOT sent; commit them first'
    );
  const originUrl = git(a.repo, ['remote', 'get-url', 'origin']).out;
  const bodyB64 = a.bodyFile
    ? readFileSync(a.bodyFile).toString('base64')
    : undefined;
  if (a.backend === 'actions') {
    const { runActions } = await import('./lib/preflight-actions.mjs');
    return runActions({
      repo: a.repo,
      sha,
      tree: git(a.repo, ['rev-parse', 'HEAD^{tree}']).out,
    });
  }
  const script = buildRemoteScript({
    slug: branchSlug(branch),
    branch,
    sha,
    originUrl,
    slots: a.slots,
    forward: a.forward,
    bodyB64,
    bundle: a.bundle,
    queueMaxSec: a.queueMaxSec,
  });
  if (a.dryRun) {
    console.log(script);
    return 0;
  }
  const tree = git(a.repo, ['rev-parse', 'HEAD^{tree}']).out;
  if (a.bundle) {
    // pre-push runs before the commit reaches origin: ship it as a bundle.
    const mb = git(a.repo, ['merge-base', 'origin/main', 'HEAD']).out;
    const bundlePath = path.join(tmpdir(), `preflight-${sha}.bundle`);
    const b = spawnSync(
      'git',
      ['bundle', 'create', '--quiet', bundlePath, mb ? `${mb}..HEAD` : 'HEAD'],
      { cwd: a.repo, stdio: 'inherit' }
    );
    if (b.status !== 0) return 127;
    const up = spawnSync(
      'ssh',
      [a.host, `bash -c ${q(buildRemoteBundleUpload(sha))}`],
      { input: readFileSync(bundlePath), stdio: ['pipe', 'inherit', 'inherit'] }
    );
    rmSync(bundlePath, { force: true });
    if (up.status !== 0) {
      return up.status === SLOTS_BUSY_EXIT ? SLOTS_BUSY_EXIT : 127;
    }
  } else if (a.push) {
    const p = spawnSync(
      'git',
      ['push', '--quiet', 'origin', `HEAD:refs/heads/${branch}`],
      { cwd: a.repo, stdio: 'inherit' }
    );
    if (p.status !== 0) return p.status ?? 1;
  } else {
    git(a.repo, ['fetch', '--quiet', 'origin', branch]);
    if (git(a.repo, ['rev-parse', `origin/${branch}`]).out !== sha) {
      console.error(`[preflight:remote] origin/${branch} != HEAD; push first`);
      return 2;
    }
  }
  return new Promise(resolve => {
    const child = spawn('ssh', [a.host, 'bash', '-s'], {
      stdio: ['pipe', 'pipe', 'inherit'],
    });
    let out = '';
    child.stdout.on('data', d => {
      process.stdout.write(d);
      out = (out + d.toString()).slice(-200_000);
    });
    child.stdin.end(script);
    child.on('error', () => resolve(127));
    child.on('close', (code, sig) => {
      const rc = code ?? (sig ? 143 : 1);
      // bundle mode: a pass only counts with evidence for this exact sha + tree
      if (
        a.bundle &&
        rc === 0 &&
        !evidenceMatches(parseEvidence(out), { sha, tree })
      ) {
        console.error(
          `[preflight:remote] no passing ${EVIDENCE_MARKER} for ${sha} / ${tree}; treating as failure`
        );
        return resolve(1);
      }
      resolve(rc);
    });
  });
}

if (
  process.argv[1] &&
  realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1])
) {
  process.exitCode = await main();
}
