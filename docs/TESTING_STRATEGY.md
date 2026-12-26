# Testing Strategy for Continuous Deployment

This document outlines the testing strategy to enable safe, frequent deployments to production (multiple times per day) without regressions. Pair it with the actionable guardrails in [`docs/TESTING_GUIDELINES.md`](./TESTING_GUIDELINES.md) for when to choose each test type and how to review them well.

## Testing Pyramid

Following the pyramid approach defined in [`.claude/rules/testing.md`](../.claude/rules/testing.md):

```
        /\
       /E2E\        ← Critical paths only (~10 tests)
      /------\
     / Integ. \     ← API routes, DB interactions (~50 tests)
    /----------\
   /   Unit     \   ← Fast, pure logic (~500+ tests)
  /--------------\
```

### Unit Tests (Foundation)

**Target:** <200ms per test, majority of test suite

**What to test:**
- Pure functions (validators, transformers, utilities)
- Business logic without external dependencies
- Component rendering and interactions
- Error handling paths

**Mocking strategy:**
- Mock: Clerk, Stripe, Statsig, Database, External APIs
- Don't mock: Internal utilities, pure functions

**Example pattern:**
```typescript
import { describe, expect, it, vi } from 'vitest';

// Mock external dependencies
vi.mock('@clerk/nextjs/server', () => ({
  auth: vi.fn(() => ({ userId: 'test-user' })),
}));

describe('YourModule', () => {
  it('handles expected case', () => {
    expect(yourFunction(input)).toBe(expectedOutput);
  });

  it('handles error case gracefully', () => {
    expect(() => yourFunction(badInput)).toThrow(ExpectedError);
  });
});
```

### Integration Tests (Middle Layer)

**Target:** API routes with test database

**What to test:**
- API route handlers with database interactions
- RLS (Row Level Security) policies
- Data consistency and constraints

**Setup pattern:**
```typescript
import { beforeAll, afterAll } from 'vitest';
import { setupTestDatabase, teardownTestDatabase } from '@/tests/setup-db';

beforeAll(async () => {
  await setupTestDatabase();
});

afterAll(async () => {
  await teardownTestDatabase();
});
```

### E2E Tests (Critical Paths)

**Target:** Golden path flows only

**Critical flows to test:**
1. Sign-up → Onboarding → Profile creation
2. Profile editing and publishing
3. Link management (add/edit/delete)
4. Payment flows (checkout, tipping)
5. Public profile viewing

## Ingestion Module Testing

The ingestion system has multiple strategies for extracting data from platforms:

### Tested Strategies
| Strategy | Test File | Coverage |
|----------|-----------|----------|
| Linktree | `tests/lib/ingestion/linktree.test.ts` | URL validation, extraction, fetch |
| Beacons | `tests/lib/ingestion/beacons.test.ts` | URL validation, extraction, fetch |
| Laylo | `tests/lib/ingestion/laylo.test.ts` | Handle extraction, URL validation |
| YouTube | `tests/lib/ingestion/youtube.test.ts` | Channel URL validation, data extraction |
| Base | `tests/lib/ingestion/base.test.ts` | Error handling, shared utilities |
| Jobs | `tests/lib/ingestion/jobs.test.ts` | Job scheduling, backoff logic |
| Processor | `tests/lib/ingestion/processor.test.ts` | Processing pipeline |

### Test Fixture Pattern

For HTML fixture files containing embedded JSON:
```html
<script id="dataId" type="application/json">
{
  "key": "value"
}
</script>
```

The `type="application/json"` attribute is required to prevent linter errors.

## CI/CD Integration

### Fast Checks (Every PR)
- `pnpm typecheck` - TypeScript compilation
- `pnpm lint` - Biome linting

### Combined-head CI (GitHub merge queue)
- All deterministic source checks on the synthetic SHA
- Five affected unit-test shards
- Drizzle migration validation
- One hosted build + layout workspace
- Path-selected hosted Xcode build and test

### Deep CI (hosted manual, scheduled, or event-driven)
- E2E and smoke suites
- Preview, Lighthouse, a11y, and Storybook evidence
- Exhaustive security, model, and long-running suites

PR labels are metadata only and do not trigger a heavy CI lane.

### Path Guards
CI jobs are optimized with path guards to skip unnecessary work:
- DB/schema changes → Run Drizzle checks
- Test changes → Run affected tests
- UI-only changes → Skip DB-related jobs

## Regression Prevention Strategies

### 1. Pre-commit Hooks
- TypeScript type checking
- Linting with auto-fix
- Migration validation
- Commit message format (Conventional Commits)

### 2. Protected Module Testing
High-risk areas require additional test coverage:
- `lib/auth/` - Authentication flows
- `lib/stripe/` - Payment processing
- `lib/db/` - Database operations
- `drizzle/migrations/` - Schema changes

### 3. Flaky Test Management
```bash
# Detect flaky tests
pnpm test:flaky

# Quarantine flaky tests
# Add to tests/quarantine.json
```

Quarantined tests run with retries but don't block CI.

### 4. Test Performance Guard
```bash
pnpm test:guard
```
Catches tests that exceed performance budgets.

## Adding Tests for New Features

### 1. Create test file following naming convention:
```
tests/lib/{module-name}/{feature}.test.ts
tests/unit/{component-name}.test.tsx
tests/integration/{flow-name}.test.ts
```

### 2. Use appropriate fixtures:
```
tests/lib/{module}/fixtures/{platform}/
```

### 3. Follow the describe/it pattern:
```typescript
describe('FeatureName', () => {
  describe('functionName', () => {
    it('handles expected input', () => {});
    it('handles edge case', () => {});
    it('handles error case gracefully', () => {});
  });
});
```

### 4. Run tests locally before pushing:
```bash
# Fast tests
pnpm test:fast

# Full tests
pnpm test

# Specific file
pnpm test -- path/to/test.ts
```

## Coverage Goals

| Area | Target | Current |
|------|--------|---------|
| Unit Tests | 80% | - |
| Integration | Critical paths | - |
| E2E | Golden paths | - |

## Continuous Improvement

1. **Monitor test run times** - Keep unit tests under 200ms each
2. **Review flaky tests weekly** - Fix or quarantine
3. **Add regression tests** - For every bug fix
4. **Maintain fixture files** - Keep them minimal and representative

## Commands Reference

```bash
# Run all unit tests
pnpm test

# Run fast tests (optimized config)
pnpm test:fast

# CI-matching web unit selector (Turbo task test:fast; pnpm test:ci is the alias)
pnpm test:fast
pnpm test:ci

# Run E2E tests
pnpm test:e2e

# Run E2E in UI mode
pnpm test:e2e:ui

# Run smoke tests only
pnpm e2e:smoke

# Profile test performance
pnpm test:profile

# Detect flaky tests
pnpm test:flaky
```

<!-- ci-harness:start -->
## CI Agent Harness

Generated from `.github/ci-harness/manifest.json`. Do not hand-edit this block; run `pnpm ci:harness:docs` after changing the manifest.

### Stage Contract

| Stage | Exact responsibility |
| --- | --- |
| Source PR | Deterministic path + brand classification, risk classification, `ci-fast`, exact-head coverage, unit tests the exact diff can affect (`--changed` against the merge base, aggregated into `PR Ready`), diff secret scan, and `Golden Path Lock`. `Migration Guard`, `Fork PR Gate`, and `PR Size Guard` remain separate required contexts. |
| Native merge queue | Re-run deterministic gates plus exact-head coverage on the exact `merge_group` head, then require only path-selected Web unit/build, shared-contract integration, and model-free semantic evidence. Path-selected Mac/iOS Fast Unit stays in the aggregate as forced skips (hosted macOS pool) and is not required evidence on the queue. |
| Queue-proven main | Reuse the exact successful merge-group `PR Ready` proof and skip duplicate fallback work; `ci-apple-post-queue` reclassifies the push diff and recovers deferred iOS/Mac Fast Unit when selected. |
| Direct/admin main | Fail closed through path/risk/fast/secret/migration plus every product lane selected by the exact push diff; skipped selected lanes and executed unselected lanes are invalid. |
| Production release | One reusable staging/canary/promotion/rollback DAG under one non-cancelling caller lease. |
| Post-deploy | Hosted public, auth, homepage, and explicitly provisioned Lighthouse probes settle into `Production Verified` before notification. |
| Scheduled/manual/event | Exhaustive E2E, Neon, a11y, performance, eval, visual, slop, brand, and repair/report loops. |

### Tiers

| Tier | Purpose | Merge-gate jobs |
| --- | --- | --- |
| Source Fast Gate | Cheap deterministic checks required on each source PR and repeated on the synthetic combined head. | `Path Changes` (both), `ci-fast` (both), `Secret Scan (gitleaks + trufflehog)` (both), `Golden Path Lock` (both), `Visual Snapshot Compare` (merge-group), `Visual Snapshot Compare (homepage)` (merge-group), `Visual Snapshot Compare (marketing DOM)` (merge-group), `Visual Snapshot Compare (marketing routes)` (merge-group), `Migration Guard` (both), `Unit Tests` (merge-group) |
| Structural Contract | Mechanical architecture, workflow, docs, and repo-rule checks. | `CI Risk Classifier` (both) |
| Exact-Head Coverage | Meaningful V8 coverage and a 60% changed-line ratchet on exact source and synthetic combined heads, with no untrusted-code secrets; nightly retains the global risk-surface debt check. | `Exact-head Coverage` (both) |
| Explicit Deep Evidence | Manual, scheduled, or event-driven deep evidence that never starts from or delays ordinary PR Ready. | none |
| Preview Evidence | Hosted manual/event visual, a11y, performance, and preview evidence outside the source-PR event. | none |
| Combined Integration | Affected unit, parallel hosted build-plus-layout, Ovie build, Ovie typecheck, and Storybook surface workspaces, and model-free semantic evals for GitHub's exact merge-group head. Path-selected Xcode/Mac Fast Unit stays listed as merge-group needs but is forced skip on the queue (hosted macOS pool) and recovered on queue-proven main via ci-apple-post-queue. | `Blog Content Qualification` (both), `Build + Layout (combined)` (merge-group), `Ovie Build (combined)` (merge-group), `Ovie Typecheck (combined)` (merge-group), `Storybook Surface Matrix (combined)` (merge-group), `iOS Fast Unit + Coverage (combined)` (merge-group), `Mac Build + Test (combined)` (merge-group), `Cross-Product Integration (combined)` (merge-group), `Promptfoo Evals (deterministic)` (merge-group), `Golden Eval Set (deterministic)` (merge-group), `Lighthouse (dashboard gate)` (merge-group), `Lighthouse (onboarding gate)` (merge-group), `Database Certification (isolated Neon)` (merge-group) |
| Production Release | Each exact successful main CI attempt feeds one fixed production-mutation FIFO from authorization through staging, promotion, centralized rollback, immutable probes, canonical proof, marker, and best-effort notification; one hosted monitor retry is bounded to controller attempt 1. Lineage is forward-only: after authorization a generation that is still an ancestor of main ships even though main advanced, yields only to a generation already queued behind it, and never yields once main has carried unshipped commits past the starvation bound (release-lineage-gate.sh, 90 min). | none |
| Post-deploy Verification | Hosted public, homepage, and Lighthouse probes target the immutable release URL under the controller lease; authenticated exact-build smoke uses one allowlisted Better Auth identity and a fresh protected verification-store OTP before promotion, while public Better Auth/OAuth gates remain blocking. JOV-INV-033 rescans Done-sprint HTML (JOV-6218 pricing truth, JOV-6260 directory hygiene) against that same URL before the `Production Verified` marker. When a controller generation is superseded before those in-lease probes run, a read-only follow-up re-probes the landed canonical production deployment outside the lease. The five-minute continuity guard also reports production-stale (main has carried unshipped commits for 2 h) to the founder Slack path without admitting a provider-recovery task. | none |
| Scheduled Cleanup | Report-first cleanup loops for flakes, coverage drift, harness health, and main-CI repair. | none |

### Merge Gates

Source `PR Ready` may require only `source-pr`/`both` jobs below. Merge-group `PR Ready` may require only `merge-group`/`both` jobs. Informational evidence stays out of both required aggregates.

| Job | Gate stage | Tier | Local remediation command |
| --- | --- | --- | --- |
| `Path Changes` | both | fast-gate | `git diff --name-only origin/main...HEAD` |
| `ci-fast` | both | fast-gate | `pnpm run typecheck && pnpm run biome:check && pnpm component-ship-gate` |
| `Blog Content Qualification` | both | combined-integration | `node scripts/run-affected-tests.mjs --base origin/main` |
| `CI Risk Classifier` | both | structural-contract | `pnpm ci:harness:check` |
| `Secret Scan (gitleaks + trufflehog)` | both | fast-gate | `./scripts/security/scan-secrets.sh ci-pr origin/main` |
| `Golden Path Lock` | both | fast-gate | `node scripts/golden-path-lock.mjs merge-gate` |
| `Visual Snapshot Compare` | merge-group | fast-gate | `node scripts/visual-snapshot-compare.mjs compare` |
| `Visual Snapshot Compare (homepage)` | merge-group | fast-gate | `node scripts/visual-snapshot-compare.mjs compare` |
| `Visual Snapshot Compare (marketing DOM)` | merge-group | fast-gate | `cd apps/web && pnpm exec playwright test tests/product-screenshots/route-dom-certification.spec.ts --config=playwright.config.screenshots.ts --project=screenshots --workers=1 --retries=0 -g 'deliberate-red|certifies every marketing route'` |
| `Visual Snapshot Compare (marketing routes)` | merge-group | fast-gate | `cd apps/web && pnpm exec playwright test tests/product-screenshots/marketing-routes.spec.ts --config=playwright.config.screenshots.ts --project=screenshots --workers=4 --retries=0` |
| `Migration Guard` | both | fast-gate | `cd apps/web && ./scripts/check-migrations.sh && ./scripts/validate-migrations.sh` |
| `Unit Tests` | merge-group | fast-gate | `pnpm --filter=@jovie/web run test:fast` |
| `Exact-head Coverage` | both | exact-head-coverage | `pnpm --filter @jovie/web test:coverage && node scripts/check-changed-test-coverage.mjs --base <base-sha> --head <head-sha>` |
| `Build + Layout (combined)` | merge-group | combined-integration | `pnpm run build:web && pnpm --filter @jovie/web exec playwright test tests/e2e/hud-scroll.spec.ts --config=playwright.config.noauth.ts --project=chromium` |
| `Ovie Build (combined)` | merge-group | combined-integration | `pnpm --filter @jovie/ovie build` |
| `Ovie Typecheck (combined)` | merge-group | combined-integration | `pnpm --filter @jovie/ovie typecheck` |
| `Storybook Surface Matrix (combined)` | merge-group | combined-integration | `pnpm --filter @jovie/web exec playwright test tests/e2e/storybook-elevation.spec.ts tests/e2e/storybook-input.spec.ts --config=playwright.config.storybook.ts --project=chromium` |
| `iOS Fast Unit + Coverage (combined)` | merge-group | combined-integration | `pnpm run ios:lint && bash apps/ios/scripts/run-unit-tests.sh && bash apps/ios/scripts/check_coverage.sh` |
| `Mac Build + Test (combined)` | merge-group | combined-integration | `pnpm run macos:test && pnpm run macos:build && pnpm --filter @jovie/desktop run typecheck && pnpm --filter @jovie/desktop run test` |
| `Cross-Product Integration (combined)` | merge-group | combined-integration | `pnpm --filter @jovie/auth-routing test && pnpm --filter @jovie/action-contracts test && pnpm --filter @jovie/audio-contracts test && pnpm --filter @jovie/release-channel-contracts test && pnpm --filter @jovie/preflight test` |
| `Promptfoo Evals (deterministic)` | merge-group | combined-integration | `pnpm run evals` |
| `Golden Eval Set (deterministic)` | merge-group | combined-integration | `pnpm run evals:golden` |
| `Lighthouse (dashboard gate)` | merge-group | combined-integration | `pnpm --filter=@jovie/web run test:lighthouse:dashboard:pr` |
| `Lighthouse (onboarding gate)` | merge-group | combined-integration | `pnpm --filter=@jovie/web run test:lighthouse:onboarding:pr` |
| `Database Certification (isolated Neon)` | merge-group | combined-integration | `pnpm --filter=@jovie/web run test:truth` |

### Risk Signals and Opt-in Evidence

Sensitive changes are classified deterministically on source PRs. Smoke and preview are routing signals for hosted manual, scheduled, or event-driven evidence; no PR label allocates a heavy source-event lane. The generic `testing`, `deep-ci`, `launch-candidate`, and `deploy-preview` labels have no CI fan-out semantics.

| Surface | Level | Smoke | Preview | Blocks unattended auto-merge |
| --- | --- | --- | --- | --- |
| CI and workflow control plane | high | yes | yes | no |
| Agent control plane | high | yes | no | no |
| Auth and identity | high | yes | yes | no |
| Activation, AI, and background data flows | high | yes | yes | no |
| Billing and money movement | high | yes | yes | no |
| Database and migrations | high | yes | no | no |
| Proxy and middleware | high | yes | yes | no |
| Environment and runtime config | high | yes | yes | no |
| Public UI and profile surfaces | medium | no | yes | no |
<!-- ci-harness:end -->

### Pre-merge exact marketing route capture

`tests/product-screenshots/marketing-routes.spec.ts` (every registered marketing
route, console/HTTP/axe quality checks, no retries) used to run only on main push
in `screenshots.yml`, so failing feature pages merged untested. It now also runs
before merge, unchanged, in two places on builds those lanes already make:

- PRs that change marketing inputs: `PR Visual Review` -> `Capture changed UI
  (desktop + mobile)` -> step `Capture exact marketing routes (marketing-routes.spec.ts)`.
- The merge queue (`run_marketing_dom`): `Visual Snapshot Compare` -> the same
  step name. `PR Ready` requires that job whenever marketing inputs are
  selected, so a failing route is ejected from the queue before it reaches main.

Keep the spec, config and flags identical to `screenshots.yml`'s
`Capture exact marketing routes` step; `.github/scripts/marketing-dom-workflow.test.mjs`
fails if they drift.

### Adopting intentional visual changes

`Visual Snapshot Compare` is fail-closed (JOV-5459/JOV-5960): a PR that
intentionally changes a snapshotted surface, such as the homepage, fails until
its committed baselines match. Don't loosen thresholds. Adopt CI's own render instead:

1. Let the compare fail once. The `Design Match / Homepage snapshot carried`
   job renders the same spec on the pull request (the merge-queue compare
   would otherwise eject the PR on every attempt), uploads the public
   `homepage-visual-<run>-<attempt>` artifact with Playwright's `-actual.png`
   renders (Linux Chromium, mock keys only), and comments the next steps on
   the PR.
2. Run `node scripts/visual-baseline-adopt.mjs <run-id> [--attempt <n>]` in the
   PR worktree. It copies each render over the one committed baseline with the
   same name, and reports unknown or ambiguous names instead of guessing.
3. Review the image diff and commit the updated baselines in the same PR.

Record the homepage approval in a private Linear issue. In the public receipt,
set `approvalRecord` to the issue and record date, for example
`JOV-18182, approval recorded 2026-11-14`. Keep conversation identifiers and
links private. Preserve the approver, ISO time, exact answer and reviewed source
digest. The baseline workflow includes the pointer in its commit message.

**Homepage pictures skip steps 2 and 3**, because the adopt tool refuses them.
They need Tim's approval recorded in
`docs/design-system/approvals/homepage-visual-approval.json`
(`node scripts/homepage-baseline-approval.mjs digest` and `verify`), then a
`visual-regression.yml` run on the PR branch with
`approved_homepage_baselines=true`, which commits the new pictures there.

The adopt tool refuses Pen stills (`docs/pen-stills/`) and the baselines of any
route that has Pen stills in `docs/design-system/pen-bindings.json`. Routes
with `enforce: true` are judged by the `Design Match / Pen Diff` pull request check (not required yet) against the
committed Pen still; other routes are diffed and reported without failing (`pnpm design:pen-diff`; thresholds in `scripts/invariants/pen-diff.config.json`).

The scheduled `visual-regression.yml` refresh remains the only
`--update-snapshots` path for drift on main.
