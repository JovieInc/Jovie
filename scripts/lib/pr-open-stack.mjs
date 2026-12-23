import { writeFileSync } from 'node:fs';
import { PR_URL_PLACEHOLDER } from '../pr-body-lint.mjs';
import { pullNumberFromCreatedLink } from './pr-publication.mjs';
import {
  applyStackContractToChild,
  assertStackPublicationAllowed,
  fetchPullRequest,
  linkPullRequestToStack,
  STACK_DEADLINE_RE,
  STACK_HEADING,
  STACK_INTEGRATOR_RE,
  STACK_MAX_DEPTH,
  validStackRoot,
  walkStackChain,
} from './pr-stack.mjs';
import { withSessionMarker } from './pr-wip-gate.mjs';

const REPOSITORY = 'JovieInc/Jovie';

/** @param {string} flag @param {() => string} nextValue @param {object} args */
export function applyStackCliFlag(flag, nextValue, args) {
  if (flag === '--stack-on') args.stackOn = Number(nextValue());
  else if (flag === '--stack-integrator') args.stackIntegrator = nextValue();
  else if (flag === '--stack-deadline') args.stackDeadline = nextValue();
  else return false;
  return true;
}

/** @param {import('./pr-stack.mjs').GithubRunner} github @param {string} repo @param {object} a @param {string} headSha */
export function guardOpenPublication(github, repo, a, headSha) {
  prepareStackPublication(github, repo, a);
  if (a.expectedHead && headSha !== a.expectedHead) {
    throw new Error(
      'publication-head: checkout does not match --expected-head'
    );
  }
}

/** @param {import('./pr-stack.mjs').GithubRunner} github @param {string} repo @param {object} a */
function prepareStackPublication(github, repo, a) {
  if (
    a.stackOn !== undefined &&
    (!Number.isSafeInteger(a.stackOn) || a.stackOn <= 0)
  ) {
    throw new Error('stack: --stack-on requires a positive PR number');
  }
  if (a.stackOn && a.cmd === 'open' && !a.number) {
    const parent = fetchPullRequest(github, repo, a.stackOn);
    if (parent.state !== 'OPEN' || parent.isCrossRepository) {
      throw new Error(`stack: parent PR #${a.stackOn} must be open`);
    }
    const chain = walkStackChain(github, repo, parent);
    if (chain.length >= STACK_MAX_DEPTH)
      throw new Error('stack: child exceeds four layers');
    if (!validStackRoot(chain[0]))
      throw new Error(
        'stack: root needs a named integrator and valid deadline'
      );
    a.base = parent.headRefName;
    a.stackParentSha = parent.headRefOid;
    a.draft = true;
  }
  if (a.base !== 'main' && a.cmd === 'open') a.draft = true;
  assertStackPublicationAllowed({
    base: a.base,
    ready: a.ready || a.autoMerge,
  });
}

export function confirmStackParent(github, repo, args) {
  if (!args.stackOn) return;
  const live = fetchPullRequest(github, repo, args.stackOn);
  if (
    live.state !== 'OPEN' ||
    live.isCrossRepository ||
    live.headRefName !== args.base ||
    !live.headRefOid ||
    live.headRefOid !== args.stackParentSha
  ) {
    throw new Error(
      'stack: parent closed, landed or changed during publication; holding child. Recheck the parent before restacking.'
    );
  }
}

export function stackPublicationBody(raw, a, pr) {
  if (a.stackIntegrator !== undefined || a.stackDeadline !== undefined) {
    const login = a.stackIntegrator?.replace(/^@/, '');
    if (
      !/^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/.test(login ?? '') ||
      !/^\d{4}-\d\d-\d\dT\S+$/.test(a.stackDeadline ?? '') ||
      !(Date.parse(a.stackDeadline) > Date.now()) ||
      Date.parse(a.stackDeadline) > Date.now() + 7 * 86400000
    ) {
      throw new Error(
        'stack: provide an integrator and an ISO deadline within seven days'
      );
    }
    if (a.base !== 'main')
      throw new Error('stack: set metadata on the root PR');
    return `${raw.trimEnd()}\n\n<!-- stack-integrator: ${login} -->\n<!-- stack-deadline: ${new Date(a.stackDeadline).toISOString()} -->\n`;
  }
  if (!pr?.body || a.cmd !== 'update') return raw;
  let body = raw;
  const start = pr.body.indexOf(STACK_HEADING);
  if (start >= 0 && !body.includes(STACK_HEADING))
    body += `\n\n${pr.body.slice(start).split(/\n##\s/)[0]}\n`;
  for (const marker of [STACK_INTEGRATOR_RE, STACK_DEADLINE_RE]) {
    const match = pr.body.match(marker);
    if (match && !marker.test(body)) body += `\n${match[0]}\n`;
  }
  return body;
}

/**
 * @param {import('./pr-stack.mjs').GithubRunner} github
 * @param {string} repo
 * @param {object} a
 * @param {{ body: string, bodyFile: string, url: string }} input
 */
export function finalizeStackChildPr(github, repo, a, { body, bodyFile, url }) {
  if (!a.stackOn || !url) return 0;
  const created = pullNumberFromCreatedLink(url);
  const childNumber = Number(created);
  const stackedBody = applyStackContractToChild({
    github,
    cwd: repo,
    parentNumber: a.stackOn,
    childNumber,
    childBody: body.includes(PR_URL_PLACEHOLDER)
      ? body.replaceAll(PR_URL_PLACEHOLDER, url)
      : body,
    integrator: a.stackIntegrator,
    deadlineIso: a.stackDeadline,
  });
  writeFileSync(bodyFile, withSessionMarker(stackedBody));
  const stackedEdit = github(repo, [
    'pr',
    'edit',
    created,
    '--repo',
    REPOSITORY,
    '--body-file',
    bodyFile,
  ]);
  if (stackedEdit.status !== 0) return stackedEdit.status ?? 1;
  linkPullRequestToStack(github, repo, a.stackOn, childNumber);
  return 0;
}

/** @returns exit code; 0 when stack finalization is not needed */
export function maybeFinalizeStackChild(github, repo, a, made, body, bodyFile) {
  if (made.status !== 0 || !a.stackOn) return 0;
  const url = made.stdout.trim().split('\n').pop();
  return url
    ? finalizeStackChildPr(github, repo, a, { body, bodyFile, url })
    : 0;
}
