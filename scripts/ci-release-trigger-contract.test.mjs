import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import test from 'node:test';
import { classifyProductLanes } from './lib/product-lane-classifier.mjs';

const workflow = readFileSync('.github/workflows/ci.yml', 'utf8');
const sourceValidationWorkflow = readFileSync(
  '.github/workflows/source-validation.yml',
  'utf8'
);
const triggerBlock = workflow.slice(0, workflow.indexOf('\npermissions:'));
const sourceValidationTriggerBlock = sourceValidationWorkflow.slice(
  0,
  sourceValidationWorkflow.indexOf('\npermissions:')
);

function jobBlock(jobId) {
  const start = workflow.indexOf(`\n  ${jobId}:\n`);
  assert.notEqual(start, -1, `missing workflow job ${jobId}`);
  const nextJob = workflow.slice(start + 1).search(/\n  [a-zA-Z0-9_-]+:\n/);
  const end = nextJob === -1 ? workflow.length : start + 1 + nextJob;
  return workflow.slice(start, end);
}

const structuralSelectorPath = '.github/scripts/select-ci-structural-lane.sh';
const structuralSelector = readFileSync(structuralSelectorPath, 'utf8');
const ciPathChangesBlock = jobBlock('ci-path-changes');
const ciFastTypecheckBlock = jobBlock('ci-fast-typecheck');
const ciFastRemainingBlock = jobBlock('ci-fast-remaining-shards');
const ciFastAggregateBlock = jobBlock('ci-fast');

test('CI prevention verifier runs for every source PR and exact merge-group head', () => {
  // Bounded topology (JOV-5940): source-PR validation lives in
  // source-validation.yml; ci.yml owns merge_group/push/dispatch heads.
  assert.match(sourceValidationTriggerBlock, /^on:\n  pull_request:\n/m);
  assert.doesNotMatch(triggerBlock, /^  pull_request:/m);
  assert.match(
    triggerBlock,
    /^  merge_group:\n    types: \[checks_requested\]$/m
  );
  assert.doesNotMatch(triggerBlock, /^    paths(?:-ignore)?:/m);
  assert.doesNotMatch(sourceValidationTriggerBlock, /^    paths(?:-ignore)?:/m);
  assert.match(
    sourceValidationWorkflow,
    /node scripts\/ci-release-incident-contract\.mjs/
  );
  for (const ciFastChildBlock of [ciFastTypecheckBlock, ciFastRemainingBlock]) {
    assert.match(
      ciFastChildBlock,
      /name: Validate CI\/release incident prevention contract/
    );
    assert.match(ciFastChildBlock, /github\.event_name != 'merge_group'/);
  }
  assert.match(
    ciFastTypecheckBlock,
    /run: node scripts\/ci-release-incident-contract\.mjs/
  );
  assert.match(ciFastRemainingBlock, /run: pnpm ci:incident-contract:validate/);
  // The producer owns classification. A missing decision must leave the
  // structural proof live on every consumer.
  assert.match(
    ciPathChangesBlock,
    /id: structural[\s\S]+run: bash \.github\/scripts\/select-ci-structural-lane\.sh/
  );
  assert.match(
    ciPathChangesBlock,
    /skip_structural: \$\{\{ steps\.structural\.outputs\.skip \|\| 'false' \}\}/
  );
  assert.match(
    ciPathChangesBlock,
    /STRUCTURAL_DOCS_ONLY: \$\{\{ steps\.detect\.outputs\.docs_only \}\}/
  );
  assert.match(
    ciPathChangesBlock,
    /STRUCTURAL_DIFF_BASE_SHA: \$\{\{ steps\.detect\.outputs\.path_diff_base_sha \}\}/
  );
  assert.match(
    ciFastRemainingBlock,
    /needs\.ci-path-changes\.outputs\.skip_structural != 'true'/
  );
  assert.match(
    structuralSelector,
    /if \[\[ "\$\{GITHUB_EVENT_NAME\}" == "pull_request" \]\]; then/
  );
  assert.match(
    structuralSelector,
    /elif \[\[ "\$\{GITHUB_EVENT_NAME\}" == "merge_group" && "\$\{STRUCTURAL_DOCS_ONLY:-\}" == "true" \]\]; then/
  );
  assert.match(
    structuralSelector,
    /else\n  echo "skip=false" >> "\$GITHUB_OUTPUT"\n  exit 0\nfi/
  );
  assert.match(
    ciFastAggregateBlock,
    /needs:\s*\[\s*ci-path-changes,\s*ci-merge-group-admission,\s*ci-fast-typecheck,\s*ci-fast-remaining,\s*ci-fast-remaining-shards,\s*ci-fast-actionlint,\s*ci-profile-admission-browser,\s*ci-profile-viewport-sweep,\s*ci-fast-structural-python,\s*ci-fast-structural-web,\s*ci-fast-structural-lanes,\s*\]/s
  );
  assert.match(
    ciFastAggregateBlock,
    /TYPECHECK_RESULT: \$\{\{ needs\.ci-fast-typecheck\.result \}\}/
  );
  assert.match(
    ciFastAggregateBlock,
    /REMAINING_RESULT: \$\{\{ needs\.ci-fast-remaining\.result \}\}/
  );
  assert.match(
    ciFastAggregateBlock,
    /REMAINING_SHARDS_RESULT: \$\{\{ needs\.ci-fast-remaining-shards\.result \}\}/
  );
  assert.match(
    ciFastAggregateBlock,
    /if \[\[ "\$GITHUB_EVENT_NAME" == "merge_group" \]\]; then\n\s+REMAINING_RESULT="\$REMAINING_SHARDS_RESULT"\n\s+fi\n\s+if \[\[/
  );
  assert.match(
    ciFastAggregateBlock,
    /PROFILE_BROWSER_RESULT: \$\{\{ needs\.ci-profile-admission-browser\.result \}\}/
  );
  assert.match(
    ciFastAggregateBlock,
    /PROFILE_VIEWPORT_SWEEP_RESULT: \$\{\{ needs\.ci-profile-viewport-sweep\.result \}\}/
  );
  assert.match(
    ciFastAggregateBlock,
    /\[\[ "\$TYPECHECK_RESULT" != "success" \|\| "\$REMAINING_RESULT" != "success" \|\| "\$ACTIONLINT_RESULT" != "success" \|\| "\$PROFILE_BROWSER_RESULT" != "success" \|\| "\$PROFILE_VIEWPORT_SWEEP_RESULT" != "success" \|\| "\$STRUCTURAL_PYTHON_RESULT" != "success" \|\| "\$STRUCTURAL_WEB_RESULT" != "success" \|\| "\$STRUCTURAL_LANES_RESULT" != "success" \]\]/
  );
  assert.match(ciFastAggregateBlock, /exit 1/);
  assert.doesNotMatch(
    ciFastAggregateBlock,
    /name: Validate CI\/release incident prevention contract|ci-release-incident-contract/
  );
});

test('desktop bundle budgets block Mac-selected merge groups on Linux', () => {
  assert.match(
    ciPathChangesBlock,
    /run_desktop_bundle_budget: \$\{\{ steps\.detect\.outputs\.run_macos \|\| 'false' \}\}/
  );
  assert.match(ciFastRemainingBlock, /runs-on: ubuntu-24\.04/);
  assert.match(
    ciFastRemainingBlock,
    /name: Fetch base-branch history[\s\S]*name: Check desktop bundle budget before merge\n\s+if: \$\{\{ github\.event_name == 'merge_group' && matrix\.shard == 2 && needs\.ci-path-changes\.outputs\.run_desktop_bundle_budget == 'true' \}\}\n\s+run: pnpm --filter @jovie\/desktop run test:bundle-size/
  );
});

test('each web token source alone gates merge on desktop System B parity', () => {
  for (const path of [
    'apps/web/styles/design-system.css',
    'apps/web/styles/system-b-app.css',
    'apps/web/lib/brand/tokens.ts',
  ]) {
    assert.ok(classifyProductLanes([path]).selectedLanes.includes('mac'), path);
  }
  assert.match(
    ciFastRemainingBlock,
    /name: Check desktop System B tokens before merge\n\s+if: \$\{\{ github\.event_name == 'merge_group' && matrix\.shard == 2 && needs\.ci-path-changes\.outputs\.run_desktop_bundle_budget == 'true' \}\}\n\s+run: pnpm --filter @jovie\/desktop run test:system-b-tokens\n/
  );
});

// jovie#29602 changed the desktop shell and the web files the desktop bundle
// reads. The check must run for that set, and must not run for a web-only edit.
const DESKTOP_BUNDLE_PR_29602 = [
  'apps/desktop/scripts/desktop-shell-contract.test.mjs',
  'apps/desktop/src/main.ts',
  'apps/web/.storybook/story-catalog.ts',
  'apps/web/app/desktop-auth/DesktopAuthClient.test.tsx',
  'apps/web/app/desktop-auth/DesktopAuthClient.tsx',
  'apps/web/app/desktop-auth/DesktopAuthCodeForm.tsx',
  'apps/web/app/desktop-auth/DesktopAuthPhoneStep.cert.json',
  'apps/web/app/desktop-auth/DesktopAuthPhoneStep.stories.tsx',
  'apps/web/app/desktop-auth/DesktopAuthPhoneStep.test.tsx',
  'apps/web/app/desktop-auth/DesktopAuthPhoneStep.tsx',
  'apps/web/app/desktop-auth/DesktopAuthSharedView.tsx',
  'apps/web/app/desktop-auth/MacCinematicSurface.test.tsx',
  'apps/web/app/desktop-auth/MacCinematicSurface.tsx',
  'apps/web/lib/utils/qr-code.ts',
  'apps/web/tests/e2e/desktop-auth-layout.spec.ts',
  'apps/web/tests/unit/app/desktop-auth-page.test.tsx',
  'apps/web/tests/unit/storybook/next-themes-resolution.test.tsx',
  'docs/macos/desktop-auth.md',
];

test('desktop bundle budget runs on a mac-selected source PR and not on a web-only change', () => {
  assert.match(
    sourceValidationWorkflow,
    /id: product-lanes[\s\S]*--github-output "\$lane_dir\/github-output\.txt"[\s\S]*grep -q '\^run_macos=' "\$lane_dir\/github-output\.txt"[\s\S]*name: Check desktop bundle budget\n\s+if: matrix\.lane == 'types' && steps\.product-lanes\.outputs\.run_macos == 'true'\n\s+run: pnpm --filter @jovie\/desktop run test:bundle-size/
  );
  assert.doesNotMatch(
    sourceValidationWorkflow,
    /name: Check desktop bundle budget\n\s+if:.*merge_group/
  );
  const classifier = readFileSync(
    'scripts/lib/product-lane-classifier.mjs',
    'utf8'
  );
  assert.match(classifier, /`run_macos=\$\{selected\.has\('mac'\)\}`/);
  assert.ok(
    classifyProductLanes(DESKTOP_BUNDLE_PR_29602).selectedLanes.includes('mac')
  );
  const webOnly = classifyProductLanes(['apps/web/app/about/page.tsx']);
  assert.deepEqual(webOnly.selectedLanes, ['web']);
});

test('CI path filters use the actual proxy rather than nonexistent middleware', () => {
  const selectorPath = '.github/scripts/detect-ci-path-changes.sh';
  const selector = readFileSync(selectorPath, 'utf8');
  assert.ok(ciPathChangesBlock.includes(`run: bash ${selectorPath}`));
  assert.doesNotMatch(workflow, /middleware\\?\.ts/);
  assert.doesNotMatch(selector, /middleware\\?\.ts/);
  assert.match(selector, /BUILD_PATTERN=.*apps\/web\/proxy\\\.ts/);
});

// GitHub refuses a workflow file over 512,000 bytes: the merge group then gets
// no CI run at all (only a parse failure), so the queue head stalls silently.
test('every workflow file stays under the 512,000-byte limit', () => {
  for (const name of readdirSync('.github/workflows')) {
    if (!/\.ya?ml$/.test(name)) continue;
    const size = statSync(`.github/workflows/${name}`).size;
    assert.ok(
      size < 512_000,
      `${name} is ${size} bytes; move inline scripts to .github/scripts`
    );
  }
});
