/**
 * Close older shipping-SLO snapshot PRs after this run has a replacement,
 * or when main already has the snapshot. Match the producer account and the
 * exact bot/shipping-slo-snapshot-<run>-<attempt> head. A close deferred
 * only for write spacing is retried once after that interval. Any other
 * failed close is logged and left open, and never fails the snapshot run.
 * Branches are left in place.
 *
 * api-budget: github-search 1/hr - one snapshot list per daily shipping-slo run
 * api-budget: github-app-graphql 100/hr - one view per listed older snapshot, list capped at 100
 * api-budget: github-app-core 200/hr - one comment and one close per older snapshot, list capped at 100
 *
 * Commits from this step use the git identity below. GitHub attributes that
 * email to github-actions[bot], so the commit check is the name and email,
 * not that login. The pull request itself is opened by jovie-bot.
 */
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export const PRODUCER_NAME = 'jovie-bot[bot]';
export const PRODUCER_EMAIL =
  '41898282+github-actions[bot]@users.noreply.github.com';
const HEAD_RE = /^bot\/shipping-slo-snapshot-(\d+)-(\d+)$/;
const PARK_RE = /<!--\s*jovie-auto-ready:\s*park\s*-->/i;

function arg(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

export function normalizeLogin(login) {
  return String(login ?? '')
    .replace(/^app\//, '')
    .replace(/\[bot\]$/, '');
}

export function isProducerLogin(login) {
  return normalizeLogin(login) === normalizeLogin(PRODUCER_NAME);
}

export function isProducerCommit(author) {
  if (!author || typeof author !== 'object') return false;
  if (author.name === PRODUCER_NAME && author.email === PRODUCER_EMAIL)
    return true;
  return isProducerLogin(author.login);
}

const WRITE_SPACING = /write-spacing/;
const SPACING_UNTIL = /until (\d{4}-\d{2}-\d{2}T[\d:.]+Z)/;

function spacingWaitMs(result) {
  const until = SPACING_UNTIL.exec(result?.stderr ?? '')?.[1];
  const target = until ? Date.parse(until) : Number.NaN;
  const wait = Number.isFinite(target) ? target - Date.now() + 50 : 1000;
  return Math.min(1200, Math.max(0, wait));
}

function snapshotGh(args) {
  const run = () =>
    spawnSync(
      process.execPath,
      [
        'packages/api-client/cli.ts',
        'gh',
        '--priority',
        'report',
        '--once',
        '--',
        ...args,
      ],
      { encoding: 'utf8' }
    );
  const first = run();
  if (!first || first.status === 0 || !WRITE_SPACING.test(first.stderr ?? ''))
    return first;
  Atomics.wait(
    new Int32Array(new SharedArrayBuffer(4)),
    0,
    0,
    spacingWaitMs(first)
  );
  return run();
}

function log(line) {
  process.stderr.write(`snapshot-retire: ${line}\n`);
}

function held(detail) {
  const labels = Array.isArray(detail?.labels) ? detail.labels : [];
  if (
    labels.some(label => {
      const name = String(label?.name ?? label ?? '').toLowerCase();
      return name === 'hold' || name === 'park';
    })
  )
    return true;
  return PARK_RE.test(String(detail?.body ?? ''));
}

function producerCommits(detail) {
  const commits = Array.isArray(detail?.commits) ? detail.commits : [];
  if (commits.length === 0) return false;
  return commits.every(commit => {
    const authors = Array.isArray(commit?.authors)
      ? commit.authors
      : [commit?.author].filter(Boolean);
    return authors.length > 0 && authors.every(isProducerCommit);
  });
}

function commentFor(replacementUrl, run) {
  if (replacementUrl) {
    return `Superseded by ${replacementUrl} from shipping-slo run ${run}.`;
  }
  return `main already has this shipping-SLO snapshot from run ${run}.`;
}

/**
 * @param {{
 *   run?: string | number,
 *   repo?: string,
 *   replacementUrl?: string,
 *   gh?: (args: string[]) => import('node:child_process').SpawnSyncReturns<string>,
 * }} [input]
 */
export function retireReplacedSnapshots({
  run,
  repo,
  replacementUrl = '',
  gh = snapshotGh,
} = {}) {
  const current = Number(run);
  if (!repo || !Number.isSafeInteger(current) || current <= 0) {
    log('missing run or repository; leaving snapshot PRs open.');
    return 0;
  }
  const listed = gh([
    'pr',
    'list',
    '--repo',
    repo,
    '--state',
    'open',
    '--search',
    'head:bot/shipping-slo-snapshot',
    '--limit',
    '100',
    '--json',
    'number,author,headRefName',
  ]);
  if (!listed || listed.status !== 0) {
    log('could not list open snapshot PRs; leaving them open.');
    return 0;
  }
  let rows;
  try {
    rows = JSON.parse(listed.stdout || '[]');
  } catch {
    log('could not read the snapshot PR list; leaving them open.');
    return 0;
  }
  if (!Array.isArray(rows)) {
    log('snapshot PR list was not a list; leaving them open.');
    return 0;
  }
  const comment = commentFor(String(replacementUrl || '').trim(), current);
  for (const row of rows) {
    const head = String(row?.headRefName ?? '');
    const match = HEAD_RE.exec(head);
    const number = Number(row?.number);
    if (!match || !Number.isSafeInteger(number)) continue;
    if (!isProducerLogin(row?.author?.login)) continue;
    if (Number(match[1]) >= current) continue;
    const viewed = gh([
      'pr',
      'view',
      String(number),
      '--repo',
      repo,
      '--json',
      'commits,labels,body,author,headRefName',
    ]);
    if (!viewed || viewed.status !== 0) {
      log(`could not read #${number}; leaving it open.`);
      continue;
    }
    let detail;
    try {
      detail = JSON.parse(viewed.stdout || '{}');
    } catch {
      log(`could not read #${number}; leaving it open.`);
      continue;
    }
    if (String(detail?.headRefName ?? head) !== head) continue;
    if (!isProducerLogin(detail?.author?.login ?? row?.author?.login)) continue;
    if (held(detail)) {
      log(`skipping #${number}: hold or park marker.`);
      continue;
    }
    if (!producerCommits(detail)) {
      log(`skipping #${number}: a commit was not made by the producer.`);
      continue;
    }
    const closed = gh([
      'pr',
      'close',
      String(number),
      '--repo',
      repo,
      '--comment',
      comment,
    ]);
    if (!closed || closed.status !== 0) {
      log(`could not close #${number}; leaving it open.`);
      continue;
    }
    log(`closed #${number}.`);
  }
  return 0;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  process.exitCode = retireReplacedSnapshots({
    run: arg('--run'),
    repo: arg('--repo'),
    replacementUrl: arg('--replacement-url'),
  });
}
