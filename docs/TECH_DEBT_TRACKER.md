# Tech Debt Tracker

> **Last Updated:** 2026-02-02
> **Maintainers:** All AI agents and developers

This document tracks technical debt in the Jovie codebase. AI agents **must** update this file when they address or discover tech debt items.

---

## How to Use This Document

### For AI Agents

When you **fix** a tech debt item:
1. Move the item from "Open Issues" to "Resolved Issues"
2. Add the date, PR/commit reference, and brief description
3. Update the metrics table

When you **discover** new tech debt:
1. Add the item to the appropriate "Open Issues" section
2. Include file path, line number (if applicable), and description
3. Assign a priority (P0-P3)

When you **introduce deliberate debt** in shared code (`apps/web/lib/`, `scripts/`, `packages/`, shared UI primitives), also apply the `tech-debt` GitHub label and PR body lines `tech-debt-linear: JOV-####` and `tech-debt-payoff: YYYY-MM-DD` (enforced by `scripts/deliberate-tech-debt-gate.mjs`; see `.claude/rules/engineering-standard.md`).

### Priority Definitions

| Priority | Definition | SLA |
|----------|------------|-----|
| **P0** | Critical - Blocks production or causes data loss | This sprint |
| **P1** | High - Significant code quality or security concern | Next 2 sprints |
| **P2** | Medium - Should be addressed but not urgent | Backlog |
| **P3** | Low - Nice to have improvements | As time permits |

---

## Metrics Dashboard

| Metric | Count | Target | Last Updated |
|--------|-------|--------|--------------|
| `@ts-nocheck` files | **0** | 0 | 2026-01-14 |
| `@ts-ignore` in production | ~15 | <5 | 2026-01-14 |
| Deprecated files | ~40 → ~36 (4 removed, 4 imports migrated) | 0 | 2026-01-30 |
| TODO comments | 6 | 0 | 2026-01-14 |
| Empty catch blocks | **1** | 0 | 2026-02-02 |

---

## Resolved Issues

### 2026-02-02

| Item | Priority | Resolution | Reference |
|------|----------|------------|-----------|
| Drizzle ORM type mismatches in API routes | P1 | Files refactored; no type suppressions remain. pnpm override pins `drizzle-orm` to `0.45.1` ensuring monorepo consistency | `claude/fix-drizzle-errors-TejEH` |

### 2026-01-14

| Item | Priority | Resolution | Reference |
|------|----------|------------|-----------|
| Excessive return statements in shared web utilities | P2 | Consolidated guard clauses to satisfy S1142 | fix/batch-47-multiple-returns |

### 2026-01-08

| Item | Priority | Resolution | Reference |
|------|----------|------------|-----------|
| Dead waitlist `rejected` status checks in `apps/web/lib/auth/gate.ts` | P1 | Removed unreachable waitlist logic and aligned status types | chore/remove-rejected-status |

### 2026-01-05

| Item | Priority | Resolution | Reference |
|------|----------|------------|-----------|
| Oversized `apps/web/tests/unit/api/dashboard/social-links.test.ts` | P3 | Replaced with concise contract tests (~140 lines) to remove redundant mocks | feat/test-optimize-1-2 |

### 2026-01-03

| Item | Priority | Resolution | Reference |
|------|----------|------------|-----------|
| `@ts-nocheck` in `app/api/dashboard/profile/route.ts` | P0 | Removed file-level suppression; route refactored to eliminate type errors without suppressions | `claude/audit-tech-debt-dQNmv` |

### 2026-01-04

| Item | Priority | Resolution | Reference |
|------|----------|------------|-----------|
| Oversized `apps/web/tests/unit/useFormState.test.tsx` (2,116 lines) | P3 | Rebuilt focused 150-line suite covering core hook behaviors and removed bloat | `feat/test-optimize-1-1` |

---

## Open Issues

### P0 - Critical

_No critical issues currently open._

### P1 - High (Empty Catch Block)

| File | Line(s) | Description |
|------|---------|-------------|
| `app/app/(shell)/dashboard/DashboardLayoutClient.tsx` | 248-250 | Silent catch for localStorage errors; should use `logger.warn()` |

**Recommended Fix:** Add `import { logger } from '@/lib/utils/logger'` and log the error with `logger.warn()`.

### P1 - High (Console Statements in Production)

| File | Line(s) | Description |
|------|---------|-------------|
| `app/[username]/page.tsx` | 124, 362 | `console.error` in public profile page |
| `lib/admin/overview.ts` | 77, 137, 178, 200, 336, 429, 487, 519 | Multiple console calls in admin |
| `lib/errors/ingest.ts` | 277, 286 | Error logging in ingest system |
| `lib/auth/gate.ts` | 309-312 | Missing email guard logging |
| `proxy.ts` | 372 | API request logging |
| `components/home/ArtistSearch.tsx` | 25 | Search error logging |
| `components/home/HeroExampleProfiles.tsx` | 70 | Hero profile error logging |

**Recommended Fix:** Replace with Sentry logging per AGENTS.md Section 15.

### P2 - Medium (Deprecated Files)

Files marked `@deprecated` that should be migrated:

| File | Replacement | Consumers |
|------|-------------|-----------|
| `lib/db/queries.ts` | `@/lib/services/profile` | TBD |
| `lib/db/schema.ts` | `@/lib/db/schema/` directory | TBD |
| `lib/utils/rate-limit.ts` | `@/lib/rate-limit` | TBD |
| `lib/analytics/tracking-rate-limit.ts` | `@/lib/rate-limit` | TBD |
| `lib/validation/schemas/dashboard.ts` | New validation location | TBD |
| `lib/stripe/customer-sync.ts` | Refactored module | TBD |
| `lib/ingestion/processor.ts` | Direct imports deprecated | TBD |
| `components/atoms/ArtistAvatar.tsx` | Use `Avatar` directly | TBD |
| `components/organisms/Sidebar.tsx` | See component docs | TBD |
| `lib/hooks/useNotifications.ts` (useNotificationToast) | `useNotifications` | TBD |

### P2 - Medium (TODO Comments)

| File | Line | Comment |
|------|------|---------|
| `tests/e2e/synthetic-golden-path.spec.ts` | 3 | TODO: Use Clerk testing token |
| `components/admin/ActivityTable.tsx` | 12 | TODO: extend activity feed |
| `lib/audit/ingest.ts` | 195 | TODO: When database table is available |
| `lib/audit/ingest.ts` | 198 | TODO: When external audit service is available |
| `app/api/monitoring/performance/route.ts` | 38 | TODO: Integrate with analytics service |
| `components/admin/ReliabilityCard.tsx` | 5 | TODO: extend reliability metrics |

### P2 - Medium (React Hooks Exhaustive Deps)

**Status: Reviewed 2026-01-30** - All dashboard suppressions have been reviewed and documented with explanatory comments. All suppressions are valid:
- Stable TanStack Query mutate functions
- Stable context setters (useState, useContext)
- Intentional dependency subsets for controlled effect triggers
- Cleanup-only effects that run once on unmount

### P3 - Low (TypeScript `any` in Production)

| File | Line | Description |
|------|------|-------------|
| `lib/env-server.ts` | 316 | Process type casting |
| `lib/stripe/customer-sync/types.ts` | 234 | Dynamic field mapping |

### P3 - Low (Large Test Files)

Consider splitting for maintainability:

| File | Lines |
|------|-------|
| `tests/unit/useFormState.test.tsx` | 2,116 |
| `tests/unit/lib/stripe/webhooks/handlers/payment-handler.test.ts` | 982 |

### P3 - Low (Stale Documentation)

**Status: Archived 2026-01-30** - 19 stale planning docs moved to `docs/archive/`:
- `PERFORMANCE_ISSUES_REPORT.md`, `PROGRESSIVE_ONBOARDING.md`, `SHADECN_UI_REFACTOR_TASKS.md`
- `PLAN-releases-page.md`, `COMPONENT_REFACTORING.md`, `FEATURED_ARTISTS_IMAGE_IMPROVEMENTS.md`
- `ARTIST_CAROUSEL.md`, `ARTIST_PROFILE_ENHANCEMENTS.md`, `ARTIST_PROFILE_UPDATES.md`
- `ARTIST_IMAGE_MAINTENANCE.md`, `AUTH_MIGRATION_SUMMARY.md`, `DASHBOARD_LAYOUT_PATTERNS.md`
- `DROPDOWN_MIGRATION_SUMMARY.md`, `HOMEPAGE_PERFORMANCE_TASKS.md`, `PERFORMANCE_ENHANCEMENTS.md`
- `PERFORMANCE_ISSUES_AUDIT.md`, `SEO_ENHANCEMENTS.md`, `TEST_PERFORMANCE_OPTIMIZATION.md`
- `PLAN-clerk-elements-migration.md`

---

## Change Log

| Date | Author | Change |
|------|--------|--------|
| 2026-02-02 | Claude | Corrected outdated entries: marked Drizzle P1 issues as resolved (files refactored, no suppressions remain); fixed incorrect empty catch location (was `app/layout.tsx:171`, actual is `DashboardLayoutClient.tsx:248`); updated metrics |
| 2026-01-30 | Claude | Reviewed exhaustive-deps suppressions; archived 19 stale docs; deleted 4 deprecated files with no consumers; migrated 4 imports from deprecated paths |
| 2026-01-03 | Claude | Initial tracker created from tech debt audit |
| 2026-01-03 | Claude | Resolved P0: `@ts-nocheck` and empty catch block |
| 2026-01-08 | Codex | Logged removal of dead waitlist status checks |

---

_This document is maintained by AI agents per instructions in `AGENTS.md` Section 17._
