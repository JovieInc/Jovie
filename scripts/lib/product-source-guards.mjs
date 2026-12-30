import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const escapeRegExp = value => value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');

/**
 * The formal-models guard runs when a model or any app source a model mirrors
 * changes (scripts/formal/models/baseline.json "models".<file>.sources), so a
 * code change that drifts from its model is checked in the same PR.
 */
export function formalModelInputs(
  baselineText = readFileSync(
    new URL('../formal/models/baseline.json', import.meta.url),
    'utf8'
  )
) {
  const models = JSON.parse(baselineText).models ?? {};
  const sources = Object.values(models).flatMap(entry => entry.sources ?? []);
  const alternatives = [
    'scripts\\/formal\\/',
    'scripts\\/lib\\/product-source-guards\\.mjs$',
    ...sources.map(path =>
      path.endsWith('/') ? escapeRegExp(path) : `${escapeRegExp(path)}$`
    ),
  ];
  return new RegExp(`^(?:${alternatives.join('|')})`, 'u');
}

const shellQuote = value => `'${String(value).replaceAll("'", "'\\''")}'`;

/**
 * Product source guards, spread into SOURCE_GUARDS in scripts/ci-fast-lanes.mjs
 * after native-design-system. Kept here so ci-fast-lanes.mjs stays under its
 * size ceiling.
 */
export const PRODUCT_SOURCE_GUARDS = Object.freeze([
  Object.freeze({
    id: 'golden-path-local-auth',
    command:
      'pnpm --filter @jovie/web exec vitest run --retry=0 tests/unit/e2e/golden-path-local-auth.test.ts',
    inputs:
      /^apps\/web\/(?:lib\/(?:auth|synthetic|signup|onboarding)\/|app\/(?:\(auth\)\/|(?:[^/]+\/)*(?:auth|signup|sign-up|signin|sign-in|onboarding|start|\(onboarding\))\/)|tests\/unit\/e2e\/golden-path-local-auth\.test\.ts$)/u,
    prOnly: true,
  }),
  Object.freeze({
    id: 'agent-context',
    command: `node ${shellQuote(fileURLToPath(new URL('../agent-context/check.mjs', import.meta.url)))}`,
    inputs:
      /^(?:(?:AGENTS|CLAUDE|GEMINI|DESIGN)\.md$|\.mcp\.json$|\.cursor\/(?:mcp\.json$|rules\/[^/]+\.mdc?$)|\.claude\/|canon\/|docs\/(?:agents\/|agent-context\/|design-system\/DETAILS\.md$)|scripts\/agent-context\/|package\.json$)/u,
    prOnly: true,
  }),
  Object.freeze({
    id: 'feature-map',
    command:
      'node scripts/feature-map/check.mjs && node --test scripts/feature-map/check.test.mjs scripts/context-pack/generate.test.mjs',
    inputs:
      /^(?:apps\/web\/(?:app|components|lib|tests)\/|docs\/agent-context\/(?:feature-map|features\.md)|scripts\/feature-map\/)/u,
    prOnly: false,
  }),
  Object.freeze({
    id: 'launch-core-flag-ratchet',
    command: 'node scripts/company-guards/launch-core-flag-check.mjs --ratchet',
    inputs:
      /^(?:apps\/web\/|scripts\/(?:company-guards\/launch-core-flag-check|lib\/product-source-guards)\.mjs$)/u,
    prOnly: true,
  }),
  Object.freeze({
    // Release-flag lifecycle (JOV-17470, canon/RELEASE_LOOP.md Flags): every flag in
    // code has a ledger entry; a release flag without owner, expiry or hold class
    // fails; legacy only shrinks; live release flags run their tests on and off.
    // Unit tests run in script-contracts (SCRIPT_CONTRACT_VITEST_TESTS).
    id: 'release-flags',
    command: `node ${shellQuote(fileURLToPath(new URL('../release-flags-check.mjs', import.meta.url)))} && node ${shellQuote(fileURLToPath(new URL('../release-flags-check.mjs', import.meta.url)))} --both-paths`,
    inputs:
      /^(?:apps\/web\/|canon\/release-flags\.json$|scripts\/(?:release-flags-check|lib\/release-flags|lib\/__tests__\/release-flags\.test|lib\/product-source-guards)\.mjs$)/u,
    prOnly: true,
  }),
  Object.freeze({
    // Door registration (JOV-17792): a new route, nav item or command needs a
    // door-registry entry (it ships hidden until certified); the availability
    // baseline only shrinks; launch/core routes can never be registered.
    id: 'door-registration',
    command:
      'node scripts/company-guards/door-registration-check.mjs && pnpm --filter @jovie/web exec vitest run --retry=0 tests/unit/ci/door-registration-check.test.ts',
    inputs:
      /^(?:apps\/web\/(?:app\/(?:.+\/)?page\.[cm]?[jt]sx?$|data\/availability\/|lib\/availability\/|lib\/app-shell\/sidebar-ia\.ts$|lib\/commands\/registry\.ts$|components\/features\/dashboard\/dashboard-nav\/config\.ts$|tests\/unit\/ci\/door-registration-check\.test\.ts$)|scripts\/(?:company-guards\/door-registration-check|lib\/product-source-guards)\.mjs$)/u,
    prOnly: true,
  }),
  Object.freeze({
    id: 'shared-shell-client-imports',
    command:
      'node apps/web/scripts/shared-shell-client-imports.mjs && pnpm --filter @jovie/web exec vitest run --config=vitest.config.fast.mts scripts/shared-shell-client-imports.test.mjs',
    // Runtime source and module resolution can change the page import graph.
    // Test-only and inventory edits cannot.
    inputs:
      /^(?:apps\/web\/(?:tsconfig\.json|scripts\/shared-shell-client-imports\.test\.mjs|(?!.*\.(?:test|spec)\.[cm]?[jt]sx?$).+\.[cm]?[jt]sx?)|scripts\/lib\/product-source-guards\.mjs)$/u,
    prOnly: false,
  }),
  Object.freeze({
    // Product spec contract: every spec meets the bar for its status before
    // engineering takes it (docs/product/specs/README.md).
    id: 'product-spec-contract',
    command:
      'node scripts/product/spec-check.mjs && node --test scripts/product/spec-check.test.mjs',
    inputs:
      /^(?:docs\/product\/specs\/|scripts\/product\/spec-check|\.claude\/skills\/product-design-loop\/|scripts\/ci-fast-lanes\.mjs$|scripts\/lib\/product-source-guards\.mjs$)/u,
    prOnly: false,
  }),
  Object.freeze({
    id: 'golden-path-commissioning-transition',
    command: `node ${shellQuote(fileURLToPath(new URL('../golden-path-commissioning.mjs', import.meta.url)))} check`,
    inputs:
      /^(?:\.github\/ci-harness\/golden-path-commissioning\.json|scripts\/(?:golden-path-commissioning|lib\/golden-path-commissioning|lib\/product-source-guards|ci-fast-lanes)\.mjs)$/u,
    prOnly: false,
  }),
  Object.freeze({
    // TLA-ts models of Jovie's stateful flows, checked against
    // scripts/formal/models/baseline.json: only a new violation (or stale debt
    // or a dead probe) fails. --changed runs only the models whose file or
    // mirrored sources the PR touches. The models read only their own files,
    // so a merge group cannot change the result: PRs only.
    id: 'formal-models',
    command:
      'cd scripts && node formal/run-models.mjs --changed && node --test formal/run-models.test.mjs',
    inputs: formalModelInputs(),
    prOnly: true,
  }),
]);
