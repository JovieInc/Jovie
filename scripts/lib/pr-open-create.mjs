import { postCreateRecheck } from './pr-wip-gate.mjs';

const REPOSITORY = 'JovieInc/Jovie';

/**
 * `pr-open open`: create the PR once, then recheck its claim. Admission read,
 * then create: two publications can both pass. The PR with the higher number
 * closes itself (pr-admission TLA-ts model). Split out of pr-open.mjs (size-500).
 *
 * @param {object} a parsed pr-open arguments
 * @param {{ branch: string, title: string, bodyFile: string, draft: boolean, labels: string[], priority: string, claim?: object }} pr
 * @param {{ execute: Function, github: Function, log: Function, record: Function }} deps
 */
export function createAndRecheck(a, pr, deps) {
  const made = deps.github(
    a.repo,
    [
      'pr',
      'create',
      '--head',
      pr.branch,
      '--repo',
      REPOSITORY,
      '--base',
      a.base,
      '--title',
      pr.title,
      '--body-file',
      pr.bodyFile,
      ...(pr.draft ? ['--draft'] : []),
      ...pr.labels.flatMap(l => ['--label', l]),
    ],
    { once: true, priority: pr.priority }
  );
  deps.log((made.stdout || made.stderr).trim());
  const recheck = postCreateRecheck(
    { ...a, branch: pr.branch, ...pr.claim },
    made,
    deps
  );
  return { made, recheck };
}
