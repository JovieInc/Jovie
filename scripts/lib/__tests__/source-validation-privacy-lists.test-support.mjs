import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';

const MINT_STEP = 'Mint private privacy-list read token';
const CHECKOUT_STEP = 'Checkout private privacy lists';

// Fork PRs get no app secrets, so the private word lists load only on
// same-repo PRs; the privacy lint itself still runs on every non-reused edit.
// Returns true when the step was one of these and its gate checked out.
export function assertPrivacyListAdmissionStep(job, step, gate) {
  if (job !== 'security') return false;

  if (step.name === MINT_STEP) {
    const mintGate = `${gate} && secrets.CURSOR_ORIGIN_CI_TOKEN == '' && secrets.JOVIE_OPS_READ_PRIVATE_KEY == ''`;
    assert.equal(step.if, mintGate);
    for (const reuse of ['true', 'false']) {
      for (const fork of [true, false]) {
        for (const origin of ['set', '']) {
          for (const opsRead of ['set', '']) {
            const secrets = {
              CURSOR_ORIGIN_CI_TOKEN: origin ? 'x' : '',
              JOVIE_OPS_READ_PRIVATE_KEY: opsRead ? 'x' : '',
            };
            const actual = runInNewContext(step.if, {
              steps: { reuse: { outputs: { reuse } } },
              github: { event: { pull_request: { head: { repo: { fork } } } } },
              secrets,
            });
            const expectMint = reuse !== 'true' && !fork && !origin && !opsRead;
            assert.equal(
              actual,
              expectMint,
              `${step.name}: reuse=${reuse}, fork=${fork}, origin=${Boolean(origin)}, opsRead=${Boolean(opsRead)}`
            );
          }
        }
      }
    }
    return true;
  }

  if (step.name === CHECKOUT_STEP) {
    assert.equal(step.if, gate);
    for (const reuse of ['true', 'false']) {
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
    }
    return true;
  }

  return false;
}
