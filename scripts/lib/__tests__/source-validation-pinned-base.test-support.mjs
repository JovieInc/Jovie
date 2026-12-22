import assert from 'node:assert/strict';
import {
  BASE_PROOF,
  DISK_READ_GUARD,
  FETCH_HEAD,
  GUARD_ROLE,
  MQ_PARITY_TOOLS,
  PREPARE_MERGED,
  SOURCE_CONTRACT_ROLE,
} from './source-validation-migration-constants.test-support.mjs';

/** @typedef {import('./source-validation-migration-constants.test-support.mjs').Workflow} Workflow */
const RESOLVE_BASE = String.raw`set -euo pipefail
fail() { echo "::error title=Source base unresolved::$*" >&2; exit 1; }
[[ "$SOURCE_HEAD_SHA" =~ ^[0-9a-f]{40}$ && "$SOURCE_HEAD_SHA" != 0000000000000000000000000000000000000000 ]] || fail 'an exact source head is required'
[[ "$PR_NUMBER" =~ ^[1-9][0-9]*$ ]] || fail 'a pull request number is required'
[[ -n "$SOURCE_REPOSITORY_URL" ]] || fail 'the source repository is required'
base_ref="refs/heads/$TARGET_BASE_REF"
head_ref="refs/pull/$PR_NUMBER/head"
git check-ref-format "$base_ref" || fail 'the target branch is invalid'
# GitHub can advertise refs/pull/N/head seconds after the push event.
# Re-read both refs together until the exact head appears; a replaced
# head never appears and fails at the deadline.
deadline=$((SECONDS + ${'${'}HEAD_REF_WAIT_SECONDS:-0}))
while :; do
  refs="$(git ls-remote --exit-code --refs -- "$SOURCE_REPOSITORY_URL" "$base_ref" "$head_ref")" || fail 'the live source/base refs are unavailable'
  awk -v base="$base_ref" -v head="$head_ref" 'NF != 2 || ($2 != base && $2 != head) { exit 1 }' <<<"$refs" || fail 'the ref advertisement is malformed'
  base_sha="$(awk -v ref="$base_ref" '$2 == ref { print $1 }' <<<"$refs")"
  live_head="$(awk -v ref="$head_ref" '$2 == ref { print $1 }' <<<"$refs")"
  [[ "$base_sha" =~ ^[0-9a-f]{40}$ && "$base_sha" != 0000000000000000000000000000000000000000 ]] || fail 'the live base is missing or ambiguous'
  [[ "$live_head" != "$SOURCE_HEAD_SHA" ]] || break
  (( SECONDS < deadline )) || fail "the live PR head no longer matches this run (advertised: ${'${'}live_head:-none})"
  echo "PR head ref advertises ${'${'}live_head:-none}, not $SOURCE_HEAD_SHA; reading again."
  sleep 2
done
printf 'sha=%s\n' "$base_sha" >> "$GITHUB_OUTPUT"
echo "Resolved source validation base $base_sha for exact head $SOURCE_HEAD_SHA."
`;

/** The resolver before JOV-17862, accepted only from a main that still has it. */
const READ_ONCE_RESOLVE_BASE = String.raw`set -euo pipefail
fail() { echo "::error title=Source base unresolved::$*" >&2; exit 1; }
[[ "$SOURCE_HEAD_SHA" =~ ^[0-9a-f]{40}$ && "$SOURCE_HEAD_SHA" != 0000000000000000000000000000000000000000 ]] || fail 'an exact source head is required'
[[ "$PR_NUMBER" =~ ^[1-9][0-9]*$ ]] || fail 'a pull request number is required'
[[ -n "$SOURCE_REPOSITORY_URL" ]] || fail 'the source repository is required'
base_ref="refs/heads/$TARGET_BASE_REF"
head_ref="refs/pull/$PR_NUMBER/head"
git check-ref-format "$base_ref" || fail 'the target branch is invalid'
refs="$(git ls-remote --exit-code --refs -- "$SOURCE_REPOSITORY_URL" "$base_ref" "$head_ref")" || fail 'the live source/base refs are unavailable'
awk -v base="$base_ref" -v head="$head_ref" 'NF != 2 || ($2 != base && $2 != head) { exit 1 }' <<<"$refs" || fail 'the ref advertisement is malformed'
base_sha="$(awk -v ref="$base_ref" '$2 == ref { print $1 }' <<<"$refs")"
live_head="$(awk -v ref="$head_ref" '$2 == ref { print $1 }' <<<"$refs")"
[[ "$base_sha" =~ ^[0-9a-f]{40}$ && "$base_sha" != 0000000000000000000000000000000000000000 ]] || fail 'the live base is missing or ambiguous'
[[ "$live_head" == "$SOURCE_HEAD_SHA" ]] || fail 'the live PR head no longer matches this run'
printf 'sha=%s\n' "$base_sha" >> "$GITHUB_OUTPUT"
echo "Resolved source validation base $base_sha for exact head $SOURCE_HEAD_SHA."
`;

/** One immutable live base is an owned migration; require its full resolver
 * and every binding before comparing the old job objects below.
 * @param {Workflow} workflow
 * @param {{ requireHeadRefWait?: boolean }} [options]
 */
export function normalizePinnedBase(workflow, options = {}) {
  const source = workflow.jobs['source-base'];
  if (!source) return;
  const waits =
    options.requireHeadRefWait === true ||
    source.steps[0].run !== READ_ONCE_RESOLVE_BASE;
  assert.deepEqual(
    {
      ...source,
      steps: source.steps.map(step => ({ ...step, run: 'RESOLVE_BASE' })),
    },
    {
      name: 'Resolve source validation base',
      'runs-on': 'ubuntu-24.04',
      'timeout-minutes': 2,
      permissions: { contents: 'read' },
      outputs: { sha: '${{ steps.resolve.outputs.sha }}' },
      steps: [
        {
          name: 'Resolve live base for the exact source head',
          id: 'resolve',
          'timeout-minutes': 1,
          shell: 'bash',
          env: {
            SOURCE_REPOSITORY_URL:
              '${{ github.server_url }}/${{ github.repository }}.git',
            SOURCE_HEAD_SHA: '${{ github.event.pull_request.head.sha }}',
            TARGET_BASE_REF: '${{ github.base_ref }}',
            PR_NUMBER: '${{ github.event.pull_request.number }}',
            ...(waits ? { HEAD_REF_WAIT_SECONDS: '40' } : {}),
            GIT_TERMINAL_PROMPT: '0',
          },
          run: 'RESOLVE_BASE',
        },
      ],
    }
  );
  assert.equal(
    source.steps[0].run,
    waits ? RESOLVE_BASE : READ_ONCE_RESOLVE_BASE
  );
  const ready = workflow.jobs.ready;
  assert.deepEqual(ready.needs, [
    'deterministic',
    'security',
    'migration',
    'coverage',
    'unit',
    'a11y',
    'visual',
    'source-base',
  ]);
  ready.needs = ready.needs.filter(id => id !== 'source-base');
  const readyProof = ready.steps[0];
  assert.equal(
    readyProof.env.SOURCE_BASE_SHA,
    '${{ needs.source-base.outputs.sha }}'
  );
  assert.equal(
    readyProof.run,
    String.raw`set -euo pipefail
test "$RESULTS" = 'success,success,success,success,success,success,success,success'
[[ "$SOURCE_BASE_SHA" =~ ^[0-9a-f]{40}$ && "$SOURCE_BASE_SHA" != 0000000000000000000000000000000000000000 ]] || exit 1
`
  );
  delete readyProof.env.SOURCE_BASE_SHA;
  readyProof.run =
    'test "$RESULTS" = \'success,success,success,success,success,success,success\'';
  const unit = workflow.jobs.unit;
  assert.equal(unit.needs, 'source-base');
  assert.deepEqual(unit.env, {
    SOURCE_REUSE_BASE_SHA: '${{ needs.source-base.outputs.sha }}',
  });
  delete unit.needs;
  delete unit.env;
  for (const step of unit.steps) {
    if (
      step.name === FETCH_HEAD ||
      step.name === 'Fetch Aff tip and base history after restore'
    ) {
      assert.equal(step.env.BASE_SHA, '${{ needs.source-base.outputs.sha }}');
      delete step.env.BASE_SHA;
      assert.equal(
        step.run,
        String.raw`set -euo pipefail
[[ "$BASE_SHA" =~ ^[0-9a-f]{40}$ && "$BASE_SHA" != 0000000000000000000000000000000000000000 ]] || exit 1
test "$(git rev-parse HEAD)" = "$HEAD_SHA"
git fetch --no-tags --unshallow --filter=blob:none origin "+$BASE_SHA:refs/remotes/origin/$BASE_REF" "$HEAD_SHA"
test "$(git rev-parse "origin/$BASE_REF")" = "$BASE_SHA"
`
      );
      step.run =
        'set -euo pipefail\ngit fetch --no-tags --unshallow --filter=blob:none origin "+refs/heads/${BASE_REF}:refs/remotes/origin/${BASE_REF}" "$HEAD_SHA"\n';
    }
    if (
      [
        MQ_PARITY_TOOLS,
        'Select unit-affecting diff',
        PREPARE_MERGED,
        DISK_READ_GUARD,
      ].includes(step.name)
    ) {
      assert.equal(
        step.env.SOURCE_BASE_SHA,
        '${{ needs.source-base.outputs.sha }}'
      );
      if (step.name === PREPARE_MERGED || step.name === DISK_READ_GUARD) {
        step.env.SOURCE_BASE_SHA = '${{ github.event.pull_request.base.sha }}';
      } else {
        delete step.env.SOURCE_BASE_SHA;
      }
    }
    if (step.name === MQ_PARITY_TOOLS) {
      assert.equal(step.run.split('$SOURCE_BASE_SHA').length - 1, 3);
      step.run = step.run.replaceAll('$SOURCE_BASE_SHA', 'origin/$BASE_REF');
    }
    if (step.name === 'Select unit-affecting diff') {
      const pinned =
        '[[ "$SOURCE_BASE_SHA" =~ ^[0-9a-f]{40}$ && "$SOURCE_BASE_SHA" != 0000000000000000000000000000000000000000 ]] || exit 1\n' +
        'git cat-file -e "$SOURCE_BASE_SHA^{commit}"\nbase_sha="$(git merge-base "$SOURCE_BASE_SHA" HEAD)"';
      assert.ok(step.run.includes(pinned));
      step.run = step.run.replace(
        pinned,
        'git fetch --no-tags origin "${{ github.base_ref }}"\nbase_sha="$(git merge-base "origin/${{ github.base_ref }}" HEAD)"'
      );
    }
    if (
      step.name ===
      'Bind merged guard proof to base ${{ needs.source-base.outputs.sha }}'
    ) {
      if (step.if?.includes(GUARD_ROLE)) {
        step.if = step.if.replace(GUARD_ROLE, SOURCE_CONTRACT_ROLE);
      }
      assert.equal(
        step.env.TRUSTED_BASE,
        '${{ needs.source-base.outputs.sha }}'
      );
      assert.equal(
        step.if,
        `${SOURCE_CONTRACT_ROLE} && (steps.reuse.outputs.reuse == 'true' || (steps.source_guard_merge.outputs.prepared == 'true' && steps.source_guard_merge.outputs.trusted_ref == needs.source-base.outputs.sha))`
      );
      step.name = BASE_PROOF;
      step.env.TRUSTED_BASE = '${{ github.event.pull_request.base.sha }}';
      step.if = step.if.replace(
        'needs.source-base.outputs.sha',
        'github.event.pull_request.base.sha'
      );
      const nonzero =
        '[[ "$TRUSTED_BASE" =~ ^[0-9a-f]{40}$ && "$TRUSTED_BASE" != 0000000000000000000000000000000000000000 ]] || exit 1';
      assert.ok(step.run.includes(nonzero));
      step.run = step.run.replace(
        nonzero,
        '[[ "$TRUSTED_BASE" =~ ^[0-9a-f]{40}$ ]]'
      );
    }
  }
  const seen = new Set();
  for (const job of Object.values(workflow.jobs)) {
    for (const step of job.steps ?? []) {
      if (step.id !== 'reuse' || seen.has(step)) continue;
      seen.add(step);
      assert.equal(
        step.env.BASE_SHA,
        "${{ github.job != 'unit' && github.event.pull_request.base.sha || env.SOURCE_REUSE_BASE_SHA }}"
      );
      assert.equal(step.env.REQUIRE_LIVE_BASE, "${{ github.job == 'unit' }}");
      step.env.BASE_SHA = '${{ github.event.pull_request.base.sha }}';
      step.env.REQUIRE_LIVE_BASE =
        "${{ github.job == 'unit' && matrix.role == 'guard-unit' }}";
    }
  }
  delete workflow.jobs['source-base'];
}
