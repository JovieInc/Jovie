import { runGithub } from './pr-publication.mjs';

export const REPOSITORY = 'JovieInc/Jovie';
export const STACK_MAX_DEPTH = 4;
export const STACK_HEADING = '## Native stack contract (JOV-INV-020)';
export const STACK_INTEGRATOR_RE =
  /<!--\s*stack-integrator\s*:\s*@?([A-Za-z0-9][A-Za-z0-9-]{0,38})\s*-->/i;
export const STACK_DEADLINE_RE = /<!--\s*stack-deadline\s*:\s*([^\s<]+)\s*-->/i;
export const STACK_PARENT_RE =
  /\b(?:immediate\s+parent|parent\s+pr)\s*:?\s*#(\d{1,9})\b/i;
export const GIT_OID = /^[0-9a-f]{40}$/i;

/** @typedef {(cwd: string, args: string[], options?: object) => {status: number|null, stdout: string, stderr: string}} GithubRunner */

/** @param {GithubRunner} github @param {string} cwd @param {number} number */
export function fetchPullRequest(github, cwd, number) {
  const result = github(cwd, [
    'pr',
    'view',
    String(number),
    '--repo',
    REPOSITORY,
    '--json',
    'number,title,body,state,isDraft,baseRefName,headRefName,headRefOid,url,isCrossRepository,createdAt',
  ]);
  if (result.status !== 0) {
    throw new Error(
      `stack: unable to read PR #${number}: ${(result.stderr || result.stdout).trim()}`
    );
  }
  const pr = JSON.parse(result.stdout);
  if (pr.number !== number)
    throw new Error('stack: GitHub returned a different PR');
  return pr;
}

/** @param {string} body */
export function hasNativeStackContract(body = '') {
  return body.includes(STACK_HEADING);
}

/**
 * @param {{
 *   linearLane?: string,
 *   rootPr: number,
 *   rootSha: string,
 *   parentPr: number,
 *   parentSha: string,
 *   layer: number,
 *   maxDepth?: number,
 *   integrator?: string,
 *   deadlineIso?: string,
 *   includeRootMarkers?: boolean,
 * }} input
 */
export function renderNativeStackBlock({
  linearLane,
  rootPr,
  rootSha,
  parentPr,
  parentSha,
  layer,
  maxDepth = STACK_MAX_DEPTH,
  integrator,
  deadlineIso,
  includeRootMarkers = false,
}) {
  const lines = [STACK_HEADING];
  if (linearLane) lines.push(`- Linear lane: ${linearLane}`);
  lines.push(`- Root: #${rootPr} at ${rootSha.toLowerCase()}`);
  lines.push(`- Immediate parent: #${parentPr} at ${parentSha.toLowerCase()}`);
  lines.push(`- Layer: ${layer}/${maxDepth}`);
  if (includeRootMarkers) {
    if (integrator) lines.push(`<!-- stack-integrator: ${integrator} -->`);
    if (deadlineIso) lines.push(`<!-- stack-deadline: ${deadlineIso} -->`);
  }
  return lines.join('\n');
}

/** @param {string} body @param {string} block */
export function upsertNativeStackBlock(body, block) {
  const trimmed = body.trimEnd();
  const start = trimmed.indexOf(STACK_HEADING);
  if (start < 0) return `${trimmed}\n\n${block}\n`;
  const after = trimmed.slice(start + STACK_HEADING.length);
  const next = after.search(/\n##\s+/);
  const prefix = trimmed.slice(0, start).trimEnd();
  const suffix = next >= 0 ? after.slice(next) : '';
  return `${prefix ? `${prefix}\n\n` : ''}${block}${suffix ? `\n${suffix.trimStart()}` : '\n'}`;
}

/** @param {string} text */
export function linearLaneFromText(text = '') {
  return text.match(/\bJOV-\d+\b/i)?.[0]?.toUpperCase();
}

/**
 * Walk parent branches until `main`. Returns ordered chain bottom → top.
 * @param {GithubRunner} github
 * @param {string} cwd
 * @param {{ number: number, baseRefName: string, headRefName: string, headRefOid?: string }} start
 */
export function walkStackChain(github, cwd, start) {
  const byHead = new Map();
  const chain = [start];
  let current = start;
  while (current.baseRefName && current.baseRefName !== 'main') {
    const parent = fetchPullRequestByHead(github, cwd, current.baseRefName);
    if (
      !parent ||
      parent.headRefName !== current.baseRefName ||
      byHead.has(parent.headRefName)
    )
      throw new Error('stack: missing, ambiguous or cyclic parent chain');
    byHead.set(parent.headRefName, parent);
    chain.unshift(parent);
    current = parent;
    if (chain.length > STACK_MAX_DEPTH) break;
  }
  return chain;
}

/**
 * Over REST: the CLI list needs GraphQL, which cloud agent sessions lack.
 * @param {GithubRunner} github @param {string} cwd @param {string} headRef
 */
function fetchPullRequestByHead(github, cwd, headRef) {
  const [owner] = REPOSITORY.split('/');
  const result = github(cwd, [
    'api',
    `repos/${REPOSITORY}/pulls?state=open&per_page=2&head=${owner}:${encodeURIComponent(headRef)}`,
    '--jq',
    '[.[] | {number, title, body: (.body // ""), state: (.state | ascii_upcase), isDraft: .draft, baseRefName: .base.ref, headRefName: .head.ref, headRefOid: .head.sha, isCrossRepository: (.head.repo.full_name != .base.repo.full_name), createdAt: .created_at, authorLogin: .user.login}]',
  ]);
  if (result.status !== 0) return null;
  const rows = JSON.parse(result.stdout).filter(row => !row.isCrossRepository);
  return rows.length === 1 ? rows[0] : null;
}

/** @param {ReturnType<typeof walkStackChain>} chain */
export function stackDepth(chain) {
  return chain.length;
}

/**
 * The markers a root still needs, or '' when it carries both. The integrator
 * is the root's author and the deadline is the latest the policy allows, so
 * the first layer opens like any other pull request.
 */
export function defaultRootMarkers(root) {
  const body = root.body ?? '';
  const login = String(root.authorLogin ?? '').replace(/\[bot\]$/, '');
  const lines = [];
  if (!STACK_INTEGRATOR_RE.test(body) && login)
    lines.push(`<!-- stack-integrator: ${login} -->`);
  if (!STACK_DEADLINE_RE.test(body))
    lines.push(
      `<!-- stack-deadline: ${new Date(Date.parse(root.createdAt) + 7 * 86400000).toISOString()} -->`
    );
  return lines.join('\n');
}

export function validStackRoot(root) {
  const body = root.body ?? '';
  const deadlines = [...body.matchAll(new RegExp(STACK_DEADLINE_RE, 'gi'))];
  const deadline = Date.parse(deadlines[0]?.[1]);
  return (
    root.baseRefName === 'main' &&
    body.match(new RegExp(STACK_INTEGRATOR_RE, 'gi'))?.length === 1 &&
    deadlines.length === 1 &&
    deadline > Date.now() &&
    deadline <= Date.parse(root.createdAt) + 7 * 86400000
  );
}

/**
 * @param {{ base: string, ready?: boolean, forceStackLand?: boolean, draft?: boolean }} flags
 */
export function assertStackPublicationAllowed({ base, ready }) {
  if (base !== 'main' && ready) {
    throw new Error(
      'stack: child PRs with a non-main base must stay draft until the parent lands and the child is restacked onto main; omit --ready'
    );
  }
}

/**
 * @param {{
 *   github: GithubRunner,
 *   cwd: string,
 *   parentNumber: number,
 *   childNumber: number,
 *   childBody: string,
 *   integrator?: string,
 *   deadlineIso?: string,
 * }} input
 */
export function applyStackContractToChild({
  github,
  cwd,
  parentNumber,
  childNumber,
  childBody,
  integrator,
  deadlineIso,
}) {
  const parent = fetchPullRequest(github, cwd, parentNumber);
  const child = fetchPullRequest(github, cwd, childNumber);
  const chain = walkStackChain(github, cwd, child);
  const root = chain[0];
  const layer = chain.length;
  if (layer > STACK_MAX_DEPTH) {
    throw new Error(
      `stack: depth ${layer} exceeds JOV-INV-020 maximum ${STACK_MAX_DEPTH}`
    );
  }
  const rootSha = root.headRefOid;
  const parentSha = parent.headRefOid;
  if (!rootSha || !parentSha) {
    throw new Error('stack: parent chain is missing head SHAs');
  }
  const linearLane =
    linearLaneFromText(`${child.title}\n${childBody}`) ||
    linearLaneFromText(`${parent.title}\n${parent.body}`);
  const block = renderNativeStackBlock({
    linearLane,
    rootPr: root.number,
    rootSha,
    parentPr: parent.number,
    parentSha,
    layer,
    integrator: root.number === child.number ? integrator : undefined,
    deadlineIso: root.number === child.number ? deadlineIso : undefined,
    includeRootMarkers: root.number === child.number,
  });
  return upsertNativeStackBlock(childBody, block);
}

/** @param {(command: string, args: string[], options?: object) => ReturnType<GithubRunner>} execute */
export function gitRebaseUpdateRefs(
  execute,
  { onto, upstream, branch, forceWithLease, cwd }
) {
  if (
    !GIT_OID.test(upstream) ||
    (forceWithLease && !GIT_OID.test(forceWithLease)) ||
    !branch ||
    branch === 'main' ||
    branch.startsWith('-') ||
    !onto ||
    onto.startsWith('-')
  )
    throw new Error('stack: expected a child branch and exact commit SHAs');
  const args = ['rebase', '--update-refs', '--onto', onto, upstream, branch];
  const result = execute('git', args, { cwd, encoding: 'utf8' });
  if (result.status !== 0) {
    execute('git', ['rebase', '--abort'], { cwd, encoding: 'utf8' });
    throw new Error(
      `stack: rebase failed: ${(result.stderr || result.stdout).trim()}`
    );
  }
  if (forceWithLease) {
    const push = execute(
      'git',
      [
        'push',
        `--force-with-lease=refs/heads/${branch}:${forceWithLease}`,
        'origin',
        branch,
      ],
      { cwd, encoding: 'utf8', stdio: 'inherit' }
    );
    if (push.status !== 0)
      throw new Error('stack: force-with-lease push failed');
  }
  const head = execute('git', ['rev-parse', branch], { cwd, encoding: 'utf8' });
  return head.stdout.trim();
}

/** The GitHub stack a pull request belongs to, or null. */
export function readStackNumber(github, cwd, prNumber) {
  const result = github(cwd, [
    'api',
    `repos/${REPOSITORY}/pulls/${prNumber}`,
    '--jq',
    '.stack.number // ""',
  ]);
  if (result.status !== 0)
    throw new Error(`stack: unable to read the stack of #${prNumber}`);
  return Number(result.stdout.trim()) || null;
}

/**
 * Link a chain (bottom first) as one GitHub stack. GitHub then runs every
 * check for each layer as if it targeted main, so the layers are tested at the
 * same time instead of one landing apart (JOV-17568).
 * @param {GithubRunner} github @param {string} cwd @param {number[]} chain
 */
export function linkStack(github, cwd, chain) {
  const child = /** @type {number} */ (chain.at(-1));
  if (readStackNumber(github, cwd, child)) return;
  let stackNumber = null;
  let linked = 0;
  for (let i = chain.length - 2; i >= 0 && !stackNumber; i -= 1) {
    stackNumber = readStackNumber(github, cwd, chain[i]);
    linked = i + 1;
  }
  const numbers = stackNumber ? chain.slice(linked) : chain;
  const result = github(cwd, [
    'api',
    '--method',
    'POST',
    `repos/${REPOSITORY}/stacks${stackNumber ? `/${stackNumber}/add` : ''}`,
    ...numbers.flatMap(number => ['-F', `pull_requests[]=${number}`]),
  ]);
  if (result.status !== 0)
    throw new Error(
      `stack: link failed: ${(result.stderr || result.stdout).trim()}`
    );
}

/**
 * api-budget: github-user-graphql 150/hr - ten publications with up to fifteen PR reads and edits each.
 * api-budget: github-user-core 60/hr - ten publications with four stack reads, one link and one root edit each.
 */
export const defaultGithub = runGithub;
