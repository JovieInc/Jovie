/**
 * Product source guards, spread into SOURCE_GUARDS in scripts/ci-fast-lanes.mjs
 * at the same position they held there. Kept here so ci-fast-lanes.mjs stays
 * under its size ceiling.
 */
export const PRODUCT_SOURCE_GUARDS = Object.freeze([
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
    id: 'artist-launch-contract',
    command:
      'node scripts/artist-launch-contract.mjs --check && node --test --test-isolation=none scripts/artist-launch-contract.test.mjs',
    inputs:
      /^(?:apps\/web\/app\/|apps\/web\/components\/features\/(?:dashboard\/organisms\/|profile\/)|docs\/product\/(?:artist-launch-|generated\/artist-launch-inventory\.json$)|scripts\/artist-launch-|scripts\/ci-fast-lanes\.mjs$|scripts\/lib\/product-source-guards\.mjs$)/u,
    prOnly: false,
  }),
  Object.freeze({
    // JOV-14474: every chat tool and core mutation names an outcome check.
    // apps/web/app/ is an input because touching a gap's entry point fails.
    // No fetch: a --depth=1 fetch re-shallowed CI's unshallowed checkout.
    id: 'outcome-coverage',
    command:
      'node scripts/outcome-coverage.mjs --check && node --test scripts/outcome-coverage.test.mjs && node scripts/golden-path-funnel.mjs --check && node --test scripts/golden-path-funnel.test.mjs',
    inputs:
      /^(?:apps\/web\/app\/|apps\/web\/lib\/chat\/chat-tool-inventory\.ts$|docs\/product\/(?:outcome-coverage\.json$|golden-path-funnel(?:-baseline)?\.json$|generated\/artist-launch-inventory\.json$)|docs\/pen-stills\/golden-path\/(?:manifest|step-scope)\.json$|apps\/web\/lib\/(?:analytics\/signup-funnel|server-analytics-allowlist)\.ts$|scripts\/(?:outcome-coverage|golden-path-funnel)|scripts\/ci-fast-lanes\.mjs$|scripts\/lib\/product-source-guards\.mjs$)/u,
    prOnly: false,
  }),
]);
