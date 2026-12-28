import assert from 'node:assert/strict';

// Pin both additions, including the path filter and failure behavior. The
// retained-jobs comparison still checks every existing step in full.
/** @param {import('./source-validation-migration-constants.test-support.mjs').Step[]} steps */
export function requireSignupProof(steps) {
  const setup = steps.findIndex(
    step => step.name === 'Setup Playwright (Chromium)'
  );
  assert.ok(setup >= 0);
  const chromium = steps[setup];
  const selector = {
    name: 'Detect signup, billing and auth changes',
    if: "matrix.lane == 'components'",
    id: 'signup',
    shell: 'bash',
    env: { BASE_SHA: '${{ needs.source-base.outputs.sha }}' },
    run: 'set -euo pipefail\nbase="$(git merge-base "$BASE_SHA" HEAD)"\n# Resolve once before running browser tests. Keep the comparison\n# commit for every browser selector before setting up Playwright.\necho "base=$base" >> "$GITHUB_OUTPUT"\nchanged="$(git diff --no-renames --name-only "$base" HEAD)"\nif grep -qE \'^(apps/web|packages|scripts)/.*([Ss]ign-?[Uu]p|[Ss]ign-?[Ii]n|[Oo]nboarding|[Hh]omepage|[Aa]uth([^a-z]|entication|orization|$)|[Bb]illing|[Cc]heckout|[Ss]tripe|[Pp]ayment|[Cc]laim|[Ww]aitlist|golden-path|spotify-profile-identity|/start/)\' <<< "$changed"; then\n  # A branch older than this walk has no files to run. The merge\n  # queue tests it with main. Deleting the walk still fails.\n  ratchet=apps/web/tests/e2e/signup/ratchet.mjs\n  if [ ! -e "$ratchet" ] && ! git cat-file -e "$base:$ratchet" 2>/dev/null; then\n    echo "::notice::This branch is older than $ratchet; nothing to check here."\n  else\n    echo \'walk=true\' >> "$GITHUB_OUTPUT"\n    node apps/web/tests/e2e/signup/ratchet.mjs "$base"\n  fi\nfi\n',
  };
  const browser = {
    name: 'Exercise signup on desktop, phone and Instagram',
    if: "matrix.lane == 'components' && steps.signup.outputs.walk == 'true'",
    'working-directory': 'apps/web',
    run: 'pnpm exec vitest run --config tests/e2e/signup/vitest.config.mts\nnode ../../.github/scripts/guard-playwright-artifacts.mjs --run -- timeout 120s pnpm exec playwright test --config tests/e2e/signup/playwright.config.ts\n',
  };
  // Older branches lack the walk: older-branch-step.contract.test.mjs.
  const existing = steps.findIndex(step => step.id === 'signup');
  if (existing >= 0) {
    steps[existing] = selector;
    return;
  }
  steps.splice(
    setup,
    1,
    selector,
    {
      ...chromium,
      with: {
        ...chromium.with,
        webkit:
          "${{ steps.signup.outputs.walk == 'true' && 'true' || 'false' }}",
      },
    },
    browser
  );
  const pack = steps.find(step => step.name === 'Verify the UI reference pack');
  assert.ok(pack?.env && pack.run);
  assert.equal(pack.env.BASE_SHA, '${{ github.event.pull_request.base.sha }}');
  pack.env = { ...pack.env, BASE_SHA: '${{ steps.signup.outputs.base }}' };
  pack.run = pack.run.replace(' || git fetch --no-tags origin "$BASE_SHA"', '');
  for (const name of [
    'Verify pending artist dashboard in Chromium',
    'Verify onboarding recovery browser behavior',
  ]) {
    const step = steps.find(candidate => candidate.name === name);
    assert.ok(step?.env && step.run);
    const { BASE_BRANCH, ...env } = step.env;
    assert.equal(BASE_BRANCH, '${{ github.base_ref }}');
    step.env = { ...env, BASE_SHA: '${{ steps.signup.outputs.base }}' };
    step.run = step.run
      .replace('"origin/$BASE_BRANCH...HEAD"', '"$BASE_SHA" HEAD')
      .replace('base_sha="$(git merge-base "origin/$BASE_BRANCH" HEAD)"\n', '')
      .replace('"$base_sha" HEAD', '"$BASE_SHA" HEAD');
  }
}
