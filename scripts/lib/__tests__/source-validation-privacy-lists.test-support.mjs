import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';

const PRIVACY_LIST_STEPS = [
  'Mint shared-bot Ops fallback token',
  'Checkout private privacy lists (Origin-first)',
];

// Fork PRs get no app secrets, so the private word lists load only on
// same-repo PRs; the privacy lint itself still runs on every non-reused edit.
// Returns true when the step was one of these and its gate checked out.
export function assertPrivacyListAdmissionStep(job, step, gate) {
  if (job !== 'security' || !PRIVACY_LIST_STEPS.includes(step.name))
    return false;
  assert.equal(step.if, `${gate} && !github.event.pull_request.head.repo.fork`);
  for (const reuse of ['true', 'false'])
    for (const fork of [true, false]) {
      const actual = runInNewContext(step.if, {
        steps: { reuse: { outputs: { reuse } } },
        github: { event: { pull_request: { head: { repo: { fork } } } } },
      });
      assert.equal(
        actual,
        reuse !== 'true' && !fork,
        `${step.name}: reuse=${reuse}, fork=${fork}`
      );
    }
  return true;
}
