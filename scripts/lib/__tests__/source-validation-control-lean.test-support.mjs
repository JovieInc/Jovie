import assert from 'node:assert/strict';
import { FETCH_HEAD } from './source-validation-migration-constants.test-support.mjs';

/** @typedef {import('./source-validation-migration-constants.test-support.mjs').Step} Step */
/** @typedef {{ steps: Step[] }} SourceJob */

export const CONTROL_POST_RESTORE_FETCH =
  'Fetch control tip and base history after restore';

const TIP_FILTER =
  "${{ matrix.lane != 'control-contracts' && 'blob:none' || '' }}";
const CONTROL_FETCH_IF = "matrix.lane != 'control-contracts'";
const UNSHALLOW_RUN =
  'set -euo pipefail\ngit fetch --no-tags --unshallow --filter=blob:none origin "+refs/heads/${BASE_REF}:refs/remotes/origin/${BASE_REF}" "$HEAD_SHA"\n';

/**
 * CI-100 / CI-102: strip control lean forms so live + legacySixLanes clones
 * deepequal. residual-lanes hard-requires the live shapes.
 * @param {SourceJob} source
 */
export function normalizeControlLeanSetup(source) {
  const leanSetup = source.steps.filter(
    step => step.uses === './.github/actions/setup-node-pnpm'
  );
  if (leanSetup[0]?.with) {
    assert.equal(
      leanSetup[0].with.save_package_cache,
      "${{ matrix.lane == 'control-contracts' && 'false' || 'true' }}"
    );
    assert.equal(
      leanSetup[0].with.skip_browser_download,
      "${{ matrix.lane == 'control-contracts' && 'true' || 'false' }}"
    );
    delete leanSetup[0].with;
  }
  const tipCheckout = source.steps.find(
    step =>
      typeof step.uses === 'string' &&
      step.uses.startsWith('actions/checkout@') &&
      step.with?.ref === '${{ github.event.pull_request.head.sha }}'
  );
  if (tipCheckout?.with?.filter === TIP_FILTER) {
    tipCheckout.with.filter = 'blob:none';
  }
  const tipFetch = source.steps.find(step => step.name === FETCH_HEAD);
  if (tipFetch?.if === CONTROL_FETCH_IF) delete tipFetch.if;
  const post = source.steps.filter(
    step => step.name === CONTROL_POST_RESTORE_FETCH
  );
  if (post.length) {
    assert.equal(post.length, 1);
    // Live workflow uses control-contracts; legacySixLanes rewrites to control.
    assert.match(
      String(post[0].if),
      /^matrix\.lane == 'control(?:-contracts)?'$/
    );
    assert.equal(post[0].run, UNSHALLOW_RUN);
    source.steps = source.steps.filter(
      step => step.name !== CONTROL_POST_RESTORE_FETCH
    );
  }
}
