/**
 * Single manifest of the Source Validation guards that can run before a push.
 *
 * `pnpm preflight:changed` (scripts/preflight-changed.mjs) runs every entry
 * here whose `when` matches a changed path. scripts/lib/__tests__/
 * source-validation-manifest.test.mjs derives every command the `deterministic`
 * job ("Source Validation") runs from the workflow and fails unless each one is
 * either `covers`-ed by a guard below or listed in NOT_LOCAL with a reason, so a
 * guard added to the workflow cannot be forgotten here (PR #24021: five CI
 * rounds, each failing a guard preflight did not run).
 *
 * To add a guard: append it to SOURCE_VALIDATION_GUARDS (fast, static, path
 * scoped) or NOT_LOCAL (heavy, CI-only or covered elsewhere, with the reason).
 */
import { readFileSync } from 'node:fs';
import { selectLocalGuards } from './preflight-local-guards.mjs';

const WORKFLOWS = /^\.github\/(?:workflows|actions)\//;

/**
 * @typedef {object} Guard
 * @property {string} id
 * @property {string} name
 * @property {string} command  `{base}` expands to the base branch name.
 * @property {RegExp} when     changed-path trigger
 * @property {string[]} covers workflow command substrings this guard runs
 * @property {boolean} [heavy] deferred unless --thorough
 * @property {string} [workflow] workflow file the covered commands live in
 *                              (default source-validation.yml)
 * @property {number} [phase]  1 (default) or 2 (after phase 1)
 */

/** @type {readonly Guard[]} */
export const SOURCE_VALIDATION_GUARDS = Object.freeze([
  {
    id: 'ci-test-hermeticity',
    name: 'hermetic script-test inputs (+ guard fixtures)',
    command:
      'node scripts/ci-test-hermeticity.mjs --base "origin/{base}" && node --test scripts/ci-test-hermeticity.test.mjs',
    when: /^(?:scripts\/|\.github\/(?:scripts\/|workflows\/source-validation\.yml$))/,
    covers: ['ci-test-hermeticity.mjs', 'scripts/ci-test-hermeticity.test.mjs'],
  },
  {
    id: 'web-eslint',
    name: 'changed web ESLint (including hook dependencies)',
    command:
      'ESLINT_CHANGED_BASE="origin/{base}" pnpm --filter @jovie/web run lint:eslint:changed',
    when: /^apps\/web\/.+\.tsx?$/,
    covers: ['pnpm --filter @jovie/web run lint:eslint:changed'],
  },
  {
    id: 'desktop-system-b-tokens',
    name: 'desktop System B token parity',
    command: 'pnpm --filter @jovie/desktop run test:system-b-tokens',
    when: /^apps\/(?:web\/(?:styles\/(?:design-system|system-b-app)\.css|lib\/brand\/tokens\.ts)|desktop\/(?:src\/(?:main|system-b-tokens)|scripts\/system-b-tokens\.test)\.ts)$/,
    covers: ['pnpm --filter @jovie/desktop run test:system-b-tokens'],
  },
  {
    id: 'extension',
    name: 'Chrome extension and contract checks',
    command:
      'pnpm --filter @jovie/extension-contracts typecheck && pnpm --filter @jovie/extension typecheck && pnpm --filter @jovie/extension lint && pnpm --filter @jovie/extension build && pnpm --filter @jovie/extension test',
    when: /^(?:apps\/extension|packages\/extension-contracts)\//,
    covers: [
      'pnpm --filter @jovie/extension-contracts typecheck',
      'pnpm --filter @jovie/extension typecheck',
      'pnpm --filter @jovie/extension lint',
      'pnpm --filter @jovie/extension build',
      'pnpm --filter @jovie/extension test',
    ],
  },
  {
    id: 'wf:refs',
    name: 'workflow references',
    command: 'node scripts/verify-workflow-references.mjs',
    when: WORKFLOWS,
    covers: ['scripts/verify-workflow-references.mjs'],
  },
  {
    id: 'wf:budget',
    name: 'workflow expression budget',
    command:
      'node scripts/workflow-expression-budget.mjs --ref HEAD --merge-with origin/{base}',
    when: WORKFLOWS,
    covers: ['scripts/workflow-expression-budget.mjs'],
  },
  {
    id: 'wf:token-scope',
    name: 'workflow token scope (+ test)',
    command:
      'node scripts/workflow-token-scope.mjs && node --test scripts/workflow-token-scope.test.mjs',
    when: /^(?:\.github\/(?:workflows|actions)\/|scripts\/workflow-token-scope)/,
    covers: [
      'scripts/workflow-token-scope.mjs',
      'scripts/workflow-token-scope.test.mjs',
    ],
  },
  {
    id: 'wf:token-budget',
    name: 'workflow github-token budget declaration',
    command: 'node scripts/workflow-token-budget-guard.mjs',
    when: /^(?:\.github\/(?:workflows|actions)\/|scripts\/(?:lib\/)?workflow-token-budget)/,
    covers: ['scripts/workflow-token-budget-guard.mjs'],
    workflow: 'pr-fleet-rules.yml',
  },
  {
    id: 'wf:cascade-filter',
    name: 'workflow_run cascade filters',
    command:
      'node scripts/workflow-run-cascade-guard.mjs && node --test scripts/workflow-run-cascade-guard.test.mjs',
    when: /^(?:\.github\/workflows\/|canon\/workflow-run-filter-allowlist\.json$|scripts\/workflow-run-cascade-guard\.|package\.json$)/,
    covers: ['scripts/workflow-run-cascade-guard.mjs'],
  },
  {
    id: 'wf:control-tests',
    name: 'workflow topology + runner-pin tests',
    command:
      'node --test scripts/ci-workflow-topology.test.mjs scripts/workflow-runner-pin-check.test.mjs',
    when: /^(?:\.github\/|scripts\/(?:ci-workflow-topology|workflow-runner-pin-check))/,
    covers: ['scripts/ci-workflow-topology.test.mjs'],
  },
  {
    // Also enforces runner pins (workflow-runner-pin-check). The DAG itself is
    // derived, never committed (`pnpm ci:topology:print`).
    id: 'wf:topology',
    name: 'workflow topology + runner pins',
    command: 'node scripts/ci-workflow-topology.mjs',
    when: /^(?:\.github\/|scripts\/(?:ci-workflow-topology|workflow-runner-pin-check)|canon\/)/,
    covers: ['scripts/ci-workflow-topology.mjs'],
  },
  {
    id: 'ownership',
    name: 'ownership registry',
    command:
      'node --test scripts/ownership-registry.test.mjs && node scripts/ownership-registry.mjs --report',
    when: /^(?:\.github\/workflows\/|canon\/|scripts\/ownership-registry)/,
    covers: ['pnpm ownership:check'],
  },
  {
    id: 'sources-of-truth',
    name: 'sources-of-truth map',
    command: 'node scripts/sources-of-truth.mjs',
    when: /^(?:canon\/(?:sources-of-truth\.json|SOURCES_OF_TRUTH\.md|PRODUCT\.md$|POSITIONING\.md$)|docs\/PRODUCT_CAPABILITIES\.md$|\.claude\/rules\/source-of-truth\.md|scripts\/(?:lib\/)?sources-of-truth|apps\/web\/lib\/(?:config\/plan-prices|entitlements\/registry|analytics\/data-retention)|ops\/registry\/)/,
    covers: ['scripts/sources-of-truth.mjs'],
  },
  {
    id: 'duplicate-literals',
    name: 'no copied owner values or marketing sections (prices, names, retention, limits, copy)',
    command:
      'node scripts/invariants/duplicate-literals.mjs && node scripts/invariants/offer-claims/check.mjs && node scripts/invariants/validate.mjs',
    when: /^apps\/(?:web|docs)\/(?:app|components|data|content|lib)\/|^scripts\/invariants\/(?:offer-claims\/|duplicate-literals|marketing-duplication|fixtures\/marketing-duplication\/)/,
    covers: ['scripts/invariants/duplicate-literals.mjs'],
  },
  {
    id: 'approval-escalation',
    name: 'approval escalation ladder',
    command: 'node scripts/approval-escalation-check.mjs',
    when: /^(?:canon\/(?:domain-owners|approval-escalation-ledger)\.json|scripts\/(?:approval-escalation|lib\/(?:approval-escalation|capy-frontier-hop|domain-owners|factory-event-store))|docs\/operations\/APPROVAL_ESCALATION_LADDER\.md|package\.json$)/,
    covers: ['scripts/approval-escalation-check.mjs'],
  },
  {
    id: 'lockfile',
    name: 'lockfile specifiers',
    command: 'node scripts/lockfile-specifier-preflight.mjs',
    when: /(?:^|\/)package\.json$|pnpm-lock\.yaml$/,
    covers: ['scripts/lockfile-specifier-preflight.mjs'],
  },
  {
    id: 'release-incident',
    name: 'CI release incident contract',
    command: 'node scripts/ci-release-incident-contract.mjs',
    when: /^(?:\.github\/|scripts\/ci-release)/,
    covers: ['scripts/ci-release-incident-contract.mjs'],
  },
  {
    id: 'a11y-standard',
    name: 'WCAG standard check',
    command: 'node apps/web/scripts/a11y-wcag-standard-check.cjs',
    when: /^(?:apps\/web\/scripts\/a11y|\.github\/)/,
    covers: ['a11y-wcag-standard-check'],
  },
  {
    id: 'ci-harness',
    name: 'CI harness (validate, liveness, generated docs)',
    command: 'pnpm ci:harness:check',
    when: /^(?:\.github\/|scripts\/(?:ci-harness|lib\/policy-gate)|docs\/ci-harness)/,
    covers: ['pnpm ci:harness:check'],
  },
  {
    id: 'component-certificate',
    name: 'component and screen certificate gate',
    command: 'pnpm component-certificate:gate --screens-base origin/{base}',
    when: /^(?:apps\/web\/(?:app|components|hooks|lib)\/|packages\/ui\/|docs\/design-system\/|scripts\/(?:component-|lib\/component-))/,
    covers: ['pnpm component-certificate:gate'],
  },
  {
    id: 'screen-registration',
    name: 'screen registration gate',
    command: 'pnpm screen-registration-gate',
    when: /^(?:apps\/web\/(?:app|components)\/|scripts\/invariants\/screen-)|^apps\/.*\.screen\.json$/,
    covers: ['pnpm screen-registration-gate'],
  },
  {
    id: 'layout-guard-pen',
    name: 'layout-guard pen contracts still rendered',
    command: 'node scripts/layout-guard-pen-contracts.mjs',
    when: /^(?:apps\/web\/(?:app|components|data)\/|scripts\/layout-guard-pen)/,
    covers: ['scripts/layout-guard-pen-contracts.mjs'],
  },
  {
    id: 'signup-ratchet',
    name: 'signup known failures only shrink',
    command:
      'node apps/web/tests/e2e/signup/ratchet.mjs "$(git merge-base origin/{base} HEAD)"',
    when: /^(?:apps\/web|packages|scripts)\/.*(?:sign-?up|sign-?in|onboarding|homepage|auth|billing|checkout|stripe|payment|claim|waitlist|golden-path|spotify-profile-identity|\/start\/)/i,
    covers: ['apps/web/tests/e2e/signup/ratchet.mjs'],
  },
  {
    id: 'signup-machine',
    name: 'signup step machine',
    command:
      'pnpm --filter @jovie/web exec vitest run --config tests/e2e/signup/vitest.config.mts',
    when: /^(?:apps\/web|packages|scripts)\/.*(?:sign-?up|sign-?in|onboarding|homepage|auth|billing|checkout|stripe|payment|claim|waitlist|golden-path|spotify-profile-identity|\/start\/)/i,
    covers: ['tests/e2e/signup/vitest.config.mts'],
  },
  {
    id: 'signup-browser',
    name: 'signup browser walk and artifact guard',
    command:
      'export GITHUB_WORKSPACE="$PWD" && cd apps/web && RUNNER_TEMP="$(mktemp -d)" node ../../.github/scripts/guard-playwright-artifacts.mjs --run -- timeout 120s pnpm exec playwright test --config tests/e2e/signup/playwright.config.ts',
    when: /^(?:apps\/web|packages|scripts)\/.*(?:sign-?up|sign-?in|onboarding|homepage|auth|billing|checkout|stripe|payment|claim|waitlist|golden-path|spotify-profile-identity|\/start\/)/i,
    covers: ['tests/e2e/signup/playwright.config.ts'],
    heavy: true,
  },
  {
    id: 'onboarding-browser',
    name: 'onboarding recovery browser proof',
    command:
      'pnpm --filter @jovie/web exec playwright test --config=playwright.config.storybook.ts tests/e2e/storybook-onboarding-recovery.spec.ts --output=.cache/onboarding-recovery-results --project=chromium --reporter=line',
    when: /^apps\/web\/(?:components\/features\/onboarding\/|tests\/e2e\/storybook-onboarding-recovery\.spec\.ts$)/,
    covers: ['tests/e2e/storybook-onboarding-recovery.spec.ts'],
    heavy: true,
  },
  {
    // Measured >180s on a laptop: CI-grade, run with --thorough.
    id: 'control-affected',
    name: 'control-plane affected tests (script wiring in ci-fast-lanes)',
    command: 'node scripts/run-affected-tests.mjs --control',
    when: /^(?:scripts\/|\.github\/)/,
    covers: ['scripts/run-affected-tests.mjs --control'],
    heavy: true,
  },
]);

/**
 * Workflow commands that preflight:changed does not run through the guard list,
 * each with the reason. `match` is a substring of the normalised command.
 */
export const NOT_LOCAL = Object.freeze([
  { match: 'prime-node-toolcache', reason: 'CI runner toolcache' },
  {
    match: 'anti-slop/docs-first.mjs',
    reason:
      'runs the trusted base copy over the PR commit range; its tests run in the anti-slop suite',
  },
  {
    match: 'dependency-parity-evidence',
    reason: 'writes a CI evidence artifact',
  },
  {
    match: 'changelog-source-guard',
    reason:
      'needs github.token; preflight:changed checks the changelog marker from the PR body',
  },
  {
    match: 'SOURCE_DEPENDENCY_HELPER',
    reason: 'CI merged-source dependency transaction',
  },
  {
    match: 'source-guard-action-snapshot',
    reason: 'CI merged-source transaction',
  },
  {
    match: 'source-generation-preserve',
    reason:
      'same-shard $RUNNER_TEMP generation cache with a reinstall fallback; its regression suite covers capture/restore and every fallback path locally',
  },
  { match: 'node --input-type=module', reason: 'CI merged-source transaction' },
  {
    match: 'agent-context/merge-budget',
    reason:
      'needs the merged tree; agent-context guard covers the size locally',
  },
  {
    match: 'node --run agent-context:check',
    reason: 'covered by the shared, path-scoped agent-context source guard',
  },
  { match: 'agent-context:test', reason: 'coverage-gated unit run, CI only' },
  {
    match: 'node scripts/agent-context/first-attempt-invariants.mjs',
    reason: 'advisory PR event metric; agent-context tests exercise it locally',
  },
  {
    match: 'node scripts/agent-context/connector-first-check.mjs',
    reason:
      'advisory changed-file instruction scan; connector-first-check tests exercise it locally',
  },
  {
    match: 'node scripts/agent-pr-review-gate.mjs',
    reason:
      'advisory PR review metadata gate; agent-pr-review-gate tests exercise it locally',
  },
  {
    match: 'design-frontend-skill-check',
    reason: 'needs the trusted base ref; ships with design changes in CI',
  },
  {
    match: 'brand-name-messages.mjs',
    reason:
      'requires PR title/body and a trusted base commit range; the anti-slop source guard runs repository spelling and V8 regressions locally',
  },
  { match: 'product-lane-classifier', reason: 'classification, not a verdict' },
  {
    match: '$scan_dir/brand-scrub.py',
    reason:
      'CI scans the committed PR diff with the base scrubber; preflight:changed scans changed docs with the working-tree scrubber (scripts/lib/preflight-brand-scrub.mjs).',
  },
  { match: 'run-actionlint', reason: 'actionlint binary is CI-installed' },
  {
    match: 'performance-factory',
    reason: 'performance policy binding, CI only',
  },
  {
    match: 'typecheck',
    reason:
      'preflight:changed typechecks affected packages (tsc:*) unless --no-typecheck',
  },
  {
    match: 'biome:check',
    reason: 'preflight:changed runs biome on changed files',
  },
  { match: 'lint:motion-css', reason: 'covered by the web lint pass in CI' },
  { match: 'component-ship-gate', reason: 'preflight:changed ship-gate check' },
  {
    match: 'mac-header-two-lines-v1',
    reason: 'preflight:changed merge-group-unit-guards (narrowed)',
  },
  {
    match: '@jovie/cli',
    reason: 'CLI publication gate, only on CLI/API path changes; CI',
  },
  {
    match: 'test:bundle-size',
    reason:
      'local preflight already runs the derived step; CI runs it only on the mac-selected types lane',
  },
]);

/** Normalise one shell word-run to a comparable command string. */
const clean = s => s.replace(/\s+/g, ' ').trim();

/**
 * Every command the job runs, flattened: statements split on `&&`/newlines,
 * comments dropped, `pnpm <script>` / `node --run <script>` expanded through
 * package.json unless the manifest already covers the umbrella.
 *
 * @param {string[]} runScripts the `run:` text of each job step
 * @param {Record<string,string>} pkgScripts root package.json scripts
 * @param {(cmd:string)=>boolean} isCovered
 */
export function workflowCommands(runScripts, pkgScripts, isCovered) {
  const out = new Set();
  const visit = (cmd, depth) => {
    const text = cmd
      .split('\n')
      .filter(l => !l.trim().startsWith('#'))
      .join('\n')
      .replace(/\\\n/g, ' ');
    for (const piece of text.split(/\s*&&\s*|\n/)) {
      const atom = clean(piece.replace(/^\(\s*/, ''));
      if (!/^(?:node|pnpm|bash|python3?)\b/.test(atom)) continue;
      if (isCovered(atom)) {
        out.add(atom);
        continue;
      }
      const m = atom.match(/^(?:pnpm(?: run)?|node --run) ([\w:.-]+)$/);
      if (m && pkgScripts[m[1]] && depth < 4)
        visit(pkgScripts[m[1]], depth + 1);
      else out.add(atom);
    }
  };
  for (const run of runScripts) visit(run, 0);
  return [...out];
}

export const coveredBy = atom =>
  SOURCE_VALIDATION_GUARDS.some(g => g.covers.some(c => atom.includes(c))) ||
  NOT_LOCAL.some(n => atom.includes(n.match));

/**
 * Guards for these changed paths: Source Validation's, then the pre-push-only
 * guards for checks PR CI leaves to the merge group (preflight-local-guards).
 * `{base}` in a command expands to the base branch name.
 *
 * Local guards have no `covers` list. The return type keeps that field optional
 * so a caller can read it on a Source Validation guard without a cast.
 *
 * @param {readonly string[]} paths
 * @param {string} [base]
 * @returns {Array<{
 *   id: string,
 *   name: string,
 *   command: string,
 *   when: RegExp | ((p: string) => boolean),
 *   covers?: readonly string[],
 *   heavy?: boolean,
 *   workflow?: string,
 *   phase?: number,
 *   timeoutMs?: number,
 * }>}
 */
export function selectManifestGuards(paths, base = 'main') {
  // Supplemental local guards may refine a CI guard (for example, include
  // uncommitted files in ESLint). Keep one command per ID in manifest order.
  const guards = new Map(
    [
      ...SOURCE_VALIDATION_GUARDS.filter(g => paths.some(p => g.when.test(p))),
      ...selectLocalGuards(paths),
    ].map(g => [g.id, g])
  );
  return [...guards.values()].map(g => ({
    ...g,
    command: g.command.replaceAll('{base}', base),
  }));
}

export function readRunScripts(workflowText, deriveSteps) {
  return deriveSteps(workflowText)
    .map(s => s.run)
    .filter(Boolean);
}

export const readJson = file => JSON.parse(readFileSync(file, 'utf8'));
