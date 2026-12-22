import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';

const PRIVACY_LIST_STEPS = [
  'Mint private privacy-list read token',
  'Checkout private privacy lists',
];

// Fork PRs and Dependabot-triggered runs get no app secrets, so the private
// word lists load only on same-repo, non-Dependabot runs; the privacy lint
// itself still runs on every non-reused edit.
// Returns true when the step was one of these and its gate checked out.
export function assertPrivacyListAdmissionStep(job, step, gate) {
  if (job !== 'security' || !PRIVACY_LIST_STEPS.includes(step.name))
    return false;
  assert.equal(
    step.if,
    `${gate} && !github.event.pull_request.head.repo.fork && github.actor != 'dependabot[bot]'`
  );
  for (const reuse of ['true', 'false'])
    for (const fork of [true, false])
      for (const actor of ['dependabot[bot]', 'jovie-ci-lane[bot]']) {
        const actual = runInNewContext(step.if, {
          steps: { reuse: { outputs: { reuse } } },
          github: {
            actor,
            event: { pull_request: { head: { repo: { fork } } } },
          },
        });
        assert.equal(
          actual,
          reuse !== 'true' && !fork && actor !== 'dependabot[bot]',
          `${step.name}: reuse=${reuse}, fork=${fork}, actor=${actor}`
        );
      }
  return true;
}
