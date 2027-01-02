import assert from 'node:assert/strict';

/** @typedef {import('./source-validation-migration-constants.test-support.mjs').Workflow} Workflow */
const LABEL_EVENT =
  "${{ github.event.action == 'labeled' || github.event.action == 'unlabeled' }}";

/** The only step a unit row runs before its checkout: no token, no API call. */
export const UNIT_HANDOFF = {
  name: 'Reuse the proof source-base found if main has not moved',
  id: 'reuse',
  if: LABEL_EVENT,
  shell: 'bash',
  env: {
    BASE_REF: '${{ github.base_ref }}',
    PROOF_REUSE: '${{ needs.source-base.outputs.reuse }}',
    PROOF_RUN: '${{ needs.source-base.outputs.proof_run }}',
    SOURCE_REPOSITORY_URL:
      '${{ github.server_url }}/${{ github.repository }}.git',
    GIT_TERMINAL_PROMPT: '0',
  },
  run: String.raw`set -uo pipefail
reuse=false
if [[ "$PROOF_REUSE" == true && "$PROOF_RUN" =~ ^[1-9][0-9]*$ && "$SOURCE_REUSE_BASE_SHA" =~ ^[0-9a-f]{40}$ ]]; then
  live_base="$(git ls-remote --exit-code "$SOURCE_REPOSITORY_URL" "refs/heads/$BASE_REF" | cut -f1)" || live_base=''
  if [[ "$live_base" == "$SOURCE_REUSE_BASE_SHA" ]]; then
    reuse=true
    echo "::notice::Metadata-only edit reuses Source Validation run $PROOF_RUN for base $SOURCE_REUSE_BASE_SHA."
  else
    echo "::notice::Base $BASE_REF advanced or was unreadable; this row runs again."
  fi
fi
printf 'reuse=%s\nproof_run=%s\n' "$reuse" "$PROOF_RUN" >> "$GITHUB_OUTPUT"
`,
};

const BIND = {
  name: 'Bind the unit proof lookup to the resolved base',
  if: LABEL_EVENT,
  env: { LIVE_BASE: '${{ steps.resolve.outputs.sha }}' },
  run: 'echo "SOURCE_REUSE_BASE_SHA=$LIVE_BASE" >> "$GITHUB_ENV"',
};

/** JOV-16231 moved the unit rows' proof lookup into source-base, which hands
 * every row one answer. Prove both ends, then put the lookup back in unit so
 * the original-jobs comparison still covers the whole lookup.
 * @template {Workflow} T
 * @param {T} workflow
 * @returns {T}
 */
export function normalizeProofHandoff(workflow) {
  const { unit, 'source-base': source } = workflow.jobs;
  const bind = source?.steps.findIndex(step => step.name === BIND.name) ?? -1;
  if (bind < 0) return workflow;
  const moved = source.steps.splice(bind);
  assert.deepEqual(moved.shift(), BIND);
  assert.equal(source.outputs?.reuse, '${{ steps.reuse.outputs.reuse }}');
  assert.equal(
    source.outputs?.proof_run,
    '${{ steps.reuse.outputs.proof_run }}'
  );
  delete source.outputs.reuse;
  delete source.outputs.proof_run;
  assert.equal(moved.length, 4);
  assert.deepEqual(moved, workflow.jobs.deterministic.steps.slice(0, 4));
  assert.deepEqual(unit.steps[0], UNIT_HANDOFF);
  unit.steps.splice(0, 1, ...moved);

  const lookups = new Set(
    Object.values(workflow.jobs)
      .flatMap(job => job.steps ?? [])
      .filter(step => step.id === 'reuse')
  );
  for (const { env } of lookups) {
    assert.equal(
      env?.BASE_SHA,
      "${{ github.job != 'source-base' && github.event.pull_request.base.sha || env.SOURCE_REUSE_BASE_SHA }}"
    );
    assert.equal(env.REQUIRE_LIVE_BASE, "${{ github.job == 'source-base' }}");
    env.BASE_SHA =
      "${{ github.job != 'unit' && github.event.pull_request.base.sha || env.SOURCE_REUSE_BASE_SHA }}";
    env.REQUIRE_LIVE_BASE = "${{ github.job == 'unit' }}";
  }
  return workflow;
}
