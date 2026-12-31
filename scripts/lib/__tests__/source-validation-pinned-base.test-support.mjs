import assert from 'node:assert/strict';
import { load } from 'js-yaml';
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
# Read both refs together, at most five times, until the exact head
# appears; a replaced head never appears and fails on the last read.
for delay in 2 4 8 12 0; do
  refs="$(git ls-remote --exit-code --refs -- "$SOURCE_REPOSITORY_URL" "$base_ref" "$head_ref")" || fail 'the live source/base refs are unavailable'
  awk -v base="$base_ref" -v head="$head_ref" 'NF != 2 || ($2 != base && $2 != head) { exit 1 }' <<<"$refs" || fail 'the ref advertisement is malformed'
  base_sha="$(awk -v ref="$base_ref" '$2 == ref { print $1 }' <<<"$refs")"
  live_head="$(awk -v ref="$head_ref" '$2 == ref { print $1 }' <<<"$refs")"
  [[ "$base_sha" =~ ^[0-9a-f]{40}$ && "$base_sha" != 0000000000000000000000000000000000000000 ]] || fail 'the live base is missing or ambiguous'
  [[ "$live_head" != "$SOURCE_HEAD_SHA" ]] || break
  (( delay > 0 )) || fail "the live PR head no longer matches this run (advertised: ${'${'}live_head:-none})"
  echo "PR head ref advertises ${'${'}live_head:-none}, not $SOURCE_HEAD_SHA; reading again."
  sleep "$delay"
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

export const READY_GATE = `set -euo pipefail
[[ "$SOURCE_BASE_SHA" =~ ^[0-9a-f]{40}$ && "$SOURCE_BASE_SHA" != 0000000000000000000000000000000000000000 ]] || exit 1
if [[ "\${VERDICT:-}" == success || "\${VERDICT:-}" == failure ]]; then
  test "$RESOLVED" = success
  test "\${RESULTS/success/skipped}" = 'skipped,skipped,skipped,skipped,skipped,skipped,skipped,skipped'
  if [[ "$VERDICT" == success ]]; then exit 0; fi
  exit 1
fi
test "$RESULTS" = 'success,success,success,success,success,success,success,success'
`;

/** origin/main before metadata replay could recover a prior red verdict. */
export const LEGACY_READY_GATE = `set -euo pipefail
[[ "$SOURCE_BASE_SHA" =~ ^[0-9a-f]{40}$ && "$SOURCE_BASE_SHA" != 0000000000000000000000000000000000000000 ]] || exit 1
if [[ "\${VERDICT:-}" == success || "\${VERDICT:-}" == failure ]]; then
  test "$RESOLVED" = success
  test "$VERDICT" = success
  test "\${RESULTS/success/skipped}" = 'skipped,skipped,skipped,skipped,skipped,skipped,skipped,skipped'
  exit 0
fi
test "$RESULTS" = 'success,success,success,success,success,success,success,success'
`;

// Compare the full worker contracts across the rollout. Only the exact
// trusted lookup and fail-closed fan-out condition may differ from main.
/** @param {Workflow} workflow */
function normalizeMetadata(workflow) {
  const source = workflow.jobs['source-base'];
  if (!source.outputs?.verdict) return;
  assert.equal(source.permissions?.actions, 'read');
  delete source.permissions.actions;
  assert.equal(source.outputs.verdict, '${{ steps.metadata.outputs.verdict }}');
  assert.equal(source.outputs.inputs, '${{ steps.metadata.outputs.inputs }}');
  delete source.outputs.verdict;
  delete source.outputs.inputs;
  assert.deepEqual(
    source.steps.splice(1),
    load(`      - name: Load trusted metadata policy
        uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          ref: \${{ github.event.pull_request.base.sha }}
          persist-credentials: false
          sparse-checkout-cone-mode: false
          # sparse-closure: .nvmrc packages/api-client
          sparse-checkout: |
            .github/actions/prime-node-toolcache
            .nvmrc
            packages/api-client
            scripts/ci/source-validation-metadata-reuse.mjs
      - name: Prime Node toolcache (no GitHub API manifest call)
        uses: ./.github/actions/prime-node-toolcache
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version-file: .nvmrc
      - name: Check prior PR Ready verdict
        id: metadata
        if: hashFiles('scripts/ci/source-validation-metadata-reuse.mjs') != ''
        env:
          LIVE_BASE: \${{ steps.resolve.outputs.sha }}
          GH_TOKEN: \${{ github.token }}
        run: node scripts/ci/source-validation-metadata-reuse.mjs
`)
  );
  const ready = workflow.jobs.ready;
  const proof = ready.steps[0];
  assert.equal(proof.env.VERDICT, '${{ needs.source-base.outputs.verdict }}');
  assert.equal(proof.env.RESOLVED, '${{ needs.source-base.result }}');
  delete proof.env.VERDICT;
  delete proof.env.RESOLVED;
  if (proof.run === LEGACY_READY_GATE) proof.run = READY_GATE;
  assert.equal(proof.run, READY_GATE);
  proof.run = String.raw`set -euo pipefail
test "$RESULTS" = 'success,success,success,success,success,success,success,success'
[[ "$SOURCE_BASE_SHA" =~ ^[0-9a-f]{40}$ && "$SOURCE_BASE_SHA" != 0000000000000000000000000000000000000000 ]] || exit 1
`;
  assert.deepEqual(
    ready.steps.splice(1, 1),
    load(`      - name: Source inputs \${{ needs.source-base.outputs.inputs }}
        if: always()
        run: echo "Recorded source validation inputs"
`)
  );
  for (const id of [
    'deterministic',
    'security',
    'coverage',
    'migration',
    'unit',
    'a11y',
    'visual',
  ]) {
    const job = workflow.jobs[id];
    assert.equal(job.needs, 'source-base');
    if (id !== 'unit') delete job.needs;
    assert.equal(
      job.if,
      "needs.source-base.outputs.verdict != 'success' && needs.source-base.outputs.verdict != 'failure'"
    );
    delete job.if;
    // Restore the previous label+edit predicate for the baseline comparison.
    for (const step of job.steps?.slice(0, 4) ?? []) {
      if (
        step.if?.includes("github.event.action == 'edited'") ||
        !step.if?.includes("github.event.action == 'labeled'")
      )
        continue;
      step.if = step.if.replace(
        "github.event.action == 'labeled'",
        "(github.event.action == 'edited' && !github.event.changes.base) || github.event.action == 'labeled'"
      );
    }
  }
}

/** One immutable live base is an owned migration; require its full resolver
 * and every binding before comparing the old job objects below.
 * @param {Workflow} workflow
 * @param {{ requireHeadRefRetry?: boolean }} [options]
 */
export function normalizePinnedBase(workflow, options = {}) {
  const source = workflow.jobs['source-base'];
  if (!source) return;
  // Compare against the pre-guard workflow only after proving the exact
  // state predicate and preserving always() for failed open-PR dependencies.
  if (source.if !== undefined) {
    assert.equal(
      source.if,
      "${{ github.event.pull_request.state != 'closed' && github.event.pull_request.merged != true }}"
    );
    assert.equal(
      workflow.jobs.ready.if,
      "${{ always() && github.event.pull_request.state != 'closed' && github.event.pull_request.merged != true }}"
    );
    delete source.if;
    workflow.jobs.ready.if = '${{ always() }}';
  }
  normalizeMetadata(workflow);
  const retries =
    options.requireHeadRefRetry === true ||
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
            GIT_TERMINAL_PROMPT: '0',
          },
          run: 'RESOLVE_BASE',
        },
      ],
    }
  );
  assert.equal(
    source.steps[0].run,
    retries ? RESOLVE_BASE : READ_ONCE_RESOLVE_BASE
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
