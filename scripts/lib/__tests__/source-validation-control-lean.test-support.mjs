import assert from 'node:assert/strict';
import { FETCH_HEAD } from './source-validation-migration-constants.test-support.mjs';

/** @typedef {import('./source-validation-migration-constants.test-support.mjs').Step} Step */
/** @typedef {{ steps: Step[] }} SourceJob */

export const CONTROL_POST_RESTORE_FETCH =
  'Fetch control tip and base history after restore';

const TIP_FILTER =
  "${{ matrix.lane != 'control-contracts' && 'blob:none' || '' }}";
const CONTROL_FETCH_IF = "matrix.lane != 'control-contracts'";

/** @param {import('./source-validation-migration-constants.test-support.mjs').Job} job */
export function normalizeReceiptOnlySetup(job) {
  const key = 'SOURCE_PROOF_ONLY_LANE';
  if (!Object.hasOwn(job.env ?? {}, key)) return;
  assert.equal(
    job.env[key],
    "${{ matrix.lane == 'test-types' || matrix.lane == 'stories-scripts' || matrix.lane == 'lint' || matrix.lane == 'cli' }}"
  );
  delete job.env[key];
  if (!Object.keys(job.env).length) delete job.env;
  const index = job.steps.findIndex(step => step.id === 'reuse');
  assert.ok(index >= 0);
  const [checkout, history, setup] = job.steps.slice(index + 1);
  assert.match(checkout.uses, /^actions\/checkout@/);
  assert.equal(history.name, FETCH_HEAD);
  assert.equal(setup.uses, './.github/actions/setup-node-pnpm');
  const gate =
    "(env.SOURCE_PROOF_ONLY_LANE != 'true' || steps.reuse.outputs.reuse != 'true')";
  assert.equal(checkout.if, gate);
  assert.equal(history.if, `${CONTROL_FETCH_IF} && ${gate}`);
  assert.equal(setup.if, `matrix.lane != 'workflows' && ${gate}`);
  delete checkout.if;
  history.if = CONTROL_FETCH_IF;
  setup.if = "matrix.lane != 'workflows'";
}

/** CI-106: control post-restore pins event base.sha (Aff tip-pack pattern). */
export const CONTROL_POST_RESTORE_BASE_SHA_RUN =
  'set -euo pipefail\n[[ "$BASE_SHA" =~ ^[0-9a-f]{40}$ && "$BASE_SHA" != 0000000000000000000000000000000000000000 ]] || exit 1\ntest "$(git rev-parse HEAD)" = "$HEAD_SHA"\ngit fetch --no-tags --unshallow --filter=blob:none origin "+$BASE_SHA:refs/remotes/origin/$BASE_REF" "$HEAD_SHA"\ntest "$(git rev-parse "origin/$BASE_REF")" = "$BASE_SHA"\n';
/** Pre-CI-106 / non-control tip-fetch unshallow body. */
export const CONTROL_POST_RESTORE_TIP_RUN =
  'set -euo pipefail\ngit fetch --no-tags --unshallow --filter=blob:none origin "+refs/heads/${BASE_REF}:refs/remotes/origin/${BASE_REF}" "$HEAD_SHA"\n';

/**
 * CI-100 / CI-102 / CI-106: strip control lean forms so live + legacySixLanes
 * clones deepequal. residual-lanes hard-requires the live shapes.
 * Accepts CI-106 BASE_SHA pin or legacy tip-fetch post-restore bodies so
 * origin/main baselines still normalize.
 * @param {SourceJob} source
 * @param {{ requireControlBaseShaPin?: boolean }} [opts]
 */
export function normalizeControlLeanSetup(source, opts = {}) {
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
    if (post[0].run === CONTROL_POST_RESTORE_BASE_SHA_RUN) {
      assert.equal(
        post[0].env?.BASE_SHA,
        '${{ github.event.pull_request.base.sha }}'
      );
    } else if (opts.requireControlBaseShaPin) {
      assert.equal(post[0].run, CONTROL_POST_RESTORE_BASE_SHA_RUN);
    } else {
      assert.equal(post[0].run, CONTROL_POST_RESTORE_TIP_RUN);
    }
    source.steps = source.steps.filter(
      step => step.name !== CONTROL_POST_RESTORE_FETCH
    );
  } else if (opts.requireControlBaseShaPin) {
    assert.fail('missing control post-restore BASE_SHA pin');
  }
}

/**
 * CI-106: consume the live control pin preamble or the legacy tip-fetch
 * preamble from a trimmed deterministic-run line list. Returns the normalized
 * tip-fetch command pair used by original-job deepequal.
 * @param {string[]} lines
 * @param {string[]} lanes
 * @returns {string[]}
 */
export function consumeControlSourceDispatchPreamble(lines, lanes) {
  const laneCase = `all|${lanes.join('|')}) ;;`;
  const unknown =
    '*) echo "::error::Unknown source validation lane: $lane"; exit 1 ;;';
  const selected = 'selected() { [[ "$lane" == all || "$lane" == "$1" ]]; }';
  const dispatchLegacy = [
    'set -euo pipefail',
    'test "$(git rev-parse HEAD)" = "$EXPECTED_HEAD"',
    'git fetch --no-tags origin "${{ github.base_ref }}"',
    'lane="${SOURCE_VALIDATION_LANE:-all}"',
    'unset SOURCE_VALIDATION_LANE',
    'case "$lane" in',
    laneCase,
    unknown,
    'esac',
    selected,
  ];
  const dispatchLive = [
    'set -euo pipefail',
    'test "$(git rev-parse HEAD)" = "$EXPECTED_HEAD"',
    'lane="${SOURCE_VALIDATION_LANE:-all}"',
    'unset SOURCE_VALIDATION_LANE',
    'case "$lane" in',
    laneCase,
    unknown,
    'esac',
    'if [[ "$lane" == control-contracts ]]; then',
    'test "$(git rev-parse "origin/${{ github.base_ref }}")" = "${{ github.event.pull_request.base.sha }}"',
    'else',
    'git fetch --no-tags origin "${{ github.base_ref }}"',
    'fi',
    selected,
  ];
  const dispatch =
    lines[2] === 'lane="${SOURCE_VALIDATION_LANE:-all}"'
      ? dispatchLive
      : dispatchLegacy;
  assert.deepEqual(lines.splice(0, dispatch.length), dispatch);
  return [
    'test "$(git rev-parse HEAD)" = "$EXPECTED_HEAD"',
    'git fetch --no-tags origin "${{ github.base_ref }}"',
  ];
}

/** Model the exact event-base migration on the older workflow. @param {Step} step */
export function normalizeFirstAttemptEventBase(step) {
  if (step.name !== 'Agent first-attempt invariants (advisory)') return step;
  const oldRun = [
    'git fetch --no-tags origin "${{ github.base_ref }}"',
    'base="$(git rev-parse \'origin/${{ github.base_ref }}^{commit}\')"',
    'GITHUB_BASE_SHA="$base" GITHUB_HEAD_SHA="$EXPECTED_HEAD" node --run agent-context:first-attempt',
  ].join('\n');
  const pinnedRun = [
    '# The control checkout already fetched the event base. Keep origin/base',
    '# pinned for the required contract that runs after this advisory step.',
    'node --run agent-context:first-attempt',
  ].join('\n');
  return { ...step, run: step.run?.replace(oldRun, pinnedRun) };
}
