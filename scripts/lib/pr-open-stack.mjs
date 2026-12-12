import { writeFileSync } from 'node:fs';
import { PR_URL_PLACEHOLDER } from '../pr-body-lint.mjs';
import {
  applyStackContractToChild,
  assertStackPublicationAllowed,
  fetchPullRequest,
  linkPullRequestToStack,
} from './pr-stack.mjs';
import { withSessionMarker } from './pr-wip-gate.mjs';

const REPOSITORY = 'JovieInc/Jovie';

/** @param {string} flag @param {() => string} nextValue @param {object} args */
export function applyStackCliFlag(flag, nextValue, args) {
  if (flag === '--stack-on') args.stackOn = Number(nextValue());
  else if (flag === '--stack-integrator') args.stackIntegrator = nextValue();
  else if (flag === '--stack-deadline') args.stackDeadline = nextValue();
  else if (flag === '--force-stack-land') args.forceStackLand = true;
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
  if (a.stackOn && (!Number.isInteger(a.stackOn) || a.stackOn <= 0)) {
    throw new Error('stack: --stack-on requires a positive PR number');
  }
  if (a.stackOn && a.cmd === 'open' && !a.number) {
    const parent = fetchPullRequest(github, repo, a.stackOn);
    if (parent.state !== 'OPEN') {
      throw new Error(`stack: parent PR #${a.stackOn} must be open`);
    }
    a.base = parent.headRefName;
    a.draft = true;
  }
  if (a.base !== 'main' && a.cmd === 'open') a.draft = true;
  assertStackPublicationAllowed({
    base: a.base,
    ready: a.ready,
    forceStackLand: a.forceStackLand,
  });
}

/**
 * @param {import('./pr-stack.mjs').GithubRunner} github
 * @param {string} repo
 * @param {object} a
 * @param {{ body: string, bodyFile: string, url: string }} input
 */
export function finalizeStackChildPr(github, repo, a, { body, bodyFile, url }) {
  if (!a.stackOn || !url) return 0;
  const childNumber = Number(url.match(/\/pull\/(\d+)\s*$/)?.[1]);
  if (!childNumber) throw new Error('stack: unable to parse created PR number');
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
    url,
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
