import assert from 'node:assert/strict';

const STEP = 'Require fleet-rule evidence';
const OWN_ORCH_STEP = 'Require owned orchestration growth evidence';

// 2026-12-08 (D2): PR Ready used to substitute an empty run list when the
// evidence lookup itself failed, which read as "missing" and hid the cause
// (#28392: a completed passing run for the head existed). A failed lookup now
// exits 75 with the real cause. Everything else in the step must stay
// byte-identical to base, so the original-jobs contract still guards it.
const BASE_FAILED_LOOKUP = `if [ "$rc" -ne 0 ]; then
  runs='{"workflow_runs":[]}'
fi
`;
const GUARDED_FAILED_LOOKUP =
  /\n# A failed lookup is not an empty answer\.[\s\S]*?\nfi\n/;

// TIM-248: a deferral is not a verdict, so the step now holds for one inside the
// job instead of exiting 75 on the head's first attempt. That rewrites the read,
// so the step can no longer be compared to base line by line; these assertions
// pin the contract the block carried and prove the rewrite is still fail-closed,
// then the step is compared against base's own body.
const WAIT_ENV = ['EVIDENCE_POLL_SECONDS', 'EVIDENCE_WAIT_SECONDS'];
const WAIT_SHAPED = /EVIDENCE_WAIT_SECONDS/;
const RUNS_URL =
  /repos\/\$REPOSITORY\/actions\/workflows\/fleet-rules-evidence\.yml\/runs\?branch=\$ref_q&event=pull_request_target&per_page=20/;
const COMMITS_URL =
  /repos\/\$REPOSITORY\/pulls\/\$PR_NUMBER\/commits\?per_page=100/;
const PICK_PROGRAM =
  /jq -r [^\n]*?'(\[\.workflow_runs\[][\s\S]*?)' <<<"\$runs"/;

/**
 * The wait may not become a way to pass, a way to fail differently, or a way to
 * read something else.
 * @param {{ run?: string, env?: Record<string, string> }} step
 * @param {{ run?: string, env?: Record<string, string> }} base
 */
function assertDeferralWaitContract(step, base) {
  const run = String(step.run);
  const baseRun = String(base.run);
  // Bounded by wall clock, and it pauses instead of spinning.
  assert.match(
    run,
    /max_attempts=\$\(\( EVIDENCE_WAIT_SECONDS \/ EVIDENCE_POLL_SECONDS \+ 1 \)\)/,
    'the wait must be bounded by EVIDENCE_WAIT_SECONDS / EVIDENCE_POLL_SECONDS'
  );
  assert.match(run, /for attempt in \$\(seq 1 "\$max_attempts"\); do/);
  assert.match(
    run,
    /sleep "\$EVIDENCE_POLL_SECONDS"/,
    'the wait must pause between reads of the run list'
  );
  // A real verdict still decides, in both directions.
  assert.match(
    run,
    /completed\/success\)[^\n]*exit 0/,
    'a completed passing verdict must still pass'
  );
  assert.match(
    run,
    /completed\/failure\)[^\n]*exit 1/,
    'a completed failing verdict must still fail the check'
  );
  // A spent window fails closed with the deferral the red classifier reads.
  assert.match(
    run,
    /::error::\$\{deferred\}[^\n]*\n\s*exit 75/,
    'an expired wait must exit 75, never pass'
  );
  assert.match(
    run,
    /Fleet rule evidence is \$\{status:-missing\} \(github-quota-deferred or not yet complete\)/,
    'the deferral text fix_red_classes.py classifies must survive the wait'
  );
  // A failed lookup is still a cause, never an empty list.
  assert.match(run, /"\$rc" -eq 75/);
  assert.match(run, /# A failed lookup is not an empty answer\./);
  assert.doesNotMatch(run, /runs='\{"workflow_runs":\[\]\}'/);
  // The read and the pick are base's, unchanged.
  const pick = run.match(PICK_PROGRAM)?.[1];
  assert.ok(pick, 'the evidence pick must stay inline in the step');
  const basePick = baseRun.match(PICK_PROGRAM)?.[1];
  if (basePick)
    assert.equal(pick, basePick, 'the evidence pick must not change');
  for (const pattern of [RUNS_URL, COMMITS_URL]) {
    const found = run.match(pattern)?.[0];
    assert.ok(found, `base read ${pattern} must survive the wait`);
    const before = baseRun.match(pattern)?.[0];
    if (before)
      assert.equal(found, before, `base read ${pattern} must not change`);
  }
  // The only environment the wait may add. A fixture comparing the tree with a
  // clone of itself already carries both knobs and has nothing to normalize.
  if (WAIT_SHAPED.test(baseRun)) {
    for (const key of WAIT_ENV)
      assert.ok(key in (step.env ?? {}), `the wait needs ${key}`);
  } else {
    const keys = new Set([
      ...Object.keys(step.env ?? {}),
      ...Object.keys(base.env ?? {}),
    ]);
    const changed = [...keys].filter(
      key => step.env?.[key] !== base.env?.[key]
    );
    assert.deepEqual(
      changed.sort(),
      WAIT_ENV,
      'only the wait knobs may differ from base'
    );
  }
}

/**
 * PR Ready gained a second evidence step for the owned-orchestration freeze.
 * @param {{ steps: Array<{ name?: string, with?: Record<string, string> }> }} actual
 * @returns {{ steps: Array<{ name?: string, with?: Record<string, string> }> }}
 */
export function normalizeOwnedOrchestrationEvidenceReady(actual) {
  return {
    ...actual,
    steps: actual.steps
      .filter(item => item.name !== OWN_ORCH_STEP)
      .map(
        /** @param {{ name?: string, with?: Record<string, string> }} item */
        item => {
          const sparse = item.with?.['sparse-checkout'];
          if (
            typeof sparse !== 'string' ||
            !sparse.includes('owned-orchestration-growth-evidence')
          ) {
            return item;
          }
          const lines = sparse
            .split('\n')
            .filter(
              line =>
                line.trim() &&
                !line.includes('owned-orchestration-growth-evidence.yml')
            );
          return {
            ...item,
            with: { ...item.with, 'sparse-checkout': `${lines.join('\n')}\n` },
          };
        }
      ),
  };
}

/**
 * @template {{ name?: string, run?: string, env?: Record<string, string> }} S
 * @template {{ steps: S[] }} J
 * @param {J} actual
 * @param {{ steps: S[] }} baseline
 * @returns {J}
 */
export function normalizeFleetEvidenceLookupFailure(actual, baseline) {
  const step = actual.steps.find(item => item.name === STEP);
  const base = baseline.steps.find(item => item.name === STEP);
  assert.ok(step && base, STEP);
  if (WAIT_SHAPED.test(String(step.run))) {
    assertDeferralWaitContract(step, base);
    return {
      ...actual,
      steps: actual.steps.map(item =>
        item === step ? { ...item, env: base.env, run: base.run } : item
      ),
    };
  }
  const guarded = String(step.run).match(GUARDED_FAILED_LOOKUP)?.[0];
  assert.ok(guarded, 'the failed lookup must not be invented as an empty list');
  // Fixtures compare the current tree with a clone of itself; the guarded block
  // is then on both sides and there is nothing to normalize back to base.
  if (String(base.run).includes('# A failed lookup is not an empty answer'))
    return actual;
  const rebuilt = String(step.run).replace(guarded, `\n${BASE_FAILED_LOOKUP}`);
  assert.equal(
    rebuilt,
    base.run,
    'only the failed-lookup block may differ from base'
  );
  return {
    ...actual,
    steps: actual.steps.map(item =>
      item === step ? { ...item, run: base.run } : item
    ),
  };
}
