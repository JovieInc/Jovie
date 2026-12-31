/**
 * Cheap static scans (measured 0.5-10s each on 2026-10-25, ~30s together) that
 * the structural lane runs in merge groups. They also run on every PR, merged
 * with base, by the 'merged-with-base-invariants' source guard, so a PR that is
 * green alone but trips a scan once combined fails before enqueue. A new bare
 * pnpm/node scan added to the structural lane must be listed here or in
 * STRUCTURAL_STATIC_SCAN_EXEMPT (scripts/lib/__tests__/ci-structural-inventory.test.mjs).
 */
export const PR_CHEAP_SCAN_COMMANDS = Object.freeze([
  'pnpm next:proxy-guard',
  'pnpm tailwind:check',
  'pnpm --filter=@jovie/web run lint:no-native-dialogs',
  'pnpm --filter=@jovie/web run lint:seo',
  'pnpm --filter=@jovie/web run lint:contrast-ratchet',
  'pnpm design:shared-ui-visual-arbitrary:check',
  'pnpm design:overlay-layers:check',
  'pnpm design:no-dead-ends:check',
  'pnpm component-ship-gate',
  'pnpm screen-registration-gate',
  'pnpm ci:harness:check',
  'pnpm ci:incident-contract:validate',
  'pnpm ci:branching-guard:validate',
  'pnpm ci:merge-queue:check',
  'pnpm ci:typecheck-gate-guard',
  'pnpm doc:freshness:check',
  'node .github/scripts/quarantine-ledger.mjs validate',
  'node scripts/factory-ratchet-registry-check.mjs --check',
  'node scripts/factory-heartbeat-sla-check.mjs --check',
]);
