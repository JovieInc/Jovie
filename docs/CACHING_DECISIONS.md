# Caching Decisions

This document describes the caching strategy for the Jovie application. For implementation details, see `lib/cache/`.

## Centralized Cache Module

All caching utilities are centralized in `lib/cache/`:

- **`lib/cache/tags.ts`** - Cache tag constants and helper functions
- **`lib/cache/profile.ts`** - Server-side cache invalidation functions
- **`lib/cache/releases.ts`** - Release mutation invalidation map
- **`lib/cache/index.ts`** - Public exports

### Quick Reference

| Mutation Type | Function to Call | Tags Invalidated |
|--------------|------------------|------------------|
| Profile update | `invalidateProfileCache()` | `profile:<handle>`, `dashboard-data`, `sitemap-catalog` |
| Username change | `invalidateUsernameChange()` | `profile:<handle>` for both handles, `dashboard-data`, `sitemap-catalog` |
| Social links add/update/delete | `invalidateSocialLinksCache()` | `profile:<handle>`, `dashboard-data` |
| Avatar upload | `invalidateAvatarCache()` | `profile:<handle>`, `dashboard-data` |
| Release mutation | `invalidateReleaseCaches()` | `releases:<userId>:<profileId>`, `smartlink-content:<profileId>`, `public-releases:<profileId>`, `profiles-all`, `sitemap-catalog` |

### Usage Example

```ts
import {
  CACHE_TAGS,
  invalidateProfileCache,
  invalidateSocialLinksCache,
  invalidateAvatarCache,
} from '@/lib/cache';

// After profile update
await invalidateProfileCache(usernameNormalized);

// After social links change
await invalidateSocialLinksCache(profileId, usernameNormalized);

// After avatar upload
await invalidateAvatarCache(userId, usernameNormalized);
```

## Public profile routes

**Scope:** `app/[username]/page.tsx`

- The profile loader is a Cache Component (`"use cache"`) so repeat visits stay fast and consistent.
- Tags: `profiles-all` and `profile:<handle>`.
- Cache lifetime uses the `hours` profile to keep profiles snappy while still refreshing in the background.
- Mutations call `updateTag()` and `revalidateTag(..., 'max')` via `invalidateProfileCache()` to keep read-your-write behavior immediate.

### Redis edge cache + stampede protection

**Scope:** `lib/services/profile/queries.ts` (`getProfileWithLinks`)

- Profiles are cached in Redis for 5 minutes (`profile:data:<username>`). A Redis
  read failure falls through to the database — the outage contract is graceful
  degradation to origin, never a silent correctness failure.
- Concurrent cache misses for the same username are coalesced through a
  single-flight in-flight map, so a stampede on a hot or expired profile issues
  one multi-query Neon fetch per instance instead of one per request. The
  `skipCache` option (post-mutation readers) bypasses coalescing to guarantee
  freshness.

## Social links

**Scope:** `app/api/dashboard/social-links/route.ts`

- Social links mutations (PUT/DELETE) trigger `invalidateSocialLinksCache()`.
- Tags: `profile:<handle>` and `dashboard-data`.
- Cache invalidation ensures public profile and dashboard show updated links immediately.

## Avatar uploads

**Scope:** `app/api/images/upload/route.ts`

- Avatar uploads trigger `invalidateAvatarCache()` after successful processing.
- Tags: `profile:<handle>` and `dashboard-data`.
- Cache invalidation ensures profile displays the new avatar across all views.

## Dashboard data

**Scope:** `app/app/dashboard/actions.ts`

- Dashboard essential/shell/core reads are cached per user (`unstable_cache` keyed by user id) under one
  shared `dashboard-data` tag, so any user's mutation evicts every user's entry. Replacing it with a
  per-user tag is tracked as `global-tag-revalidate` debt (scripts/data-architecture-guard.mjs).

## Release projections

**Scope:** authenticated release matrix/entities, public profile releases,
release feeds, smart links, and sitemap release URLs.

- Authenticated entries use one `(userId, profileId)` key family. Mutable
  handles are applied after the cached data read, so a rename cannot fork or
  poison the cache.
- Public page/feed projections use `public-releases:<profileId>` through
  `lib/releases/public-release-loader.ts`.
- Every successful release mutation calls `invalidateReleaseCaches()`; the
  map also invalidates `profiles-all` because the public profile snapshot
  embeds latest-release data and is currently keyed by handle.
- **Ship now:** invalidate the global `profiles-all` family for release writes
  to guarantee freshness without another profile lookup.
- **Re-evaluate when:** the public profile loader accepts an immutable
  profile-ID tag.
- **Then:** replace the global invalidation with that targeted tag while
  retaining the profile-ID public-release and sitemap invalidations.

## Sitemap and share images

- The sitemap caches its public catalog for one hour under `sitemap-catalog`.
  Profile and release mutations invalidate that tag. When the database is
  unavailable, the editorial sitemap remains available and the next request
  can retry the catalog.
- The release Open Graph route uses the smart-link data tags. Publication
  changes expire the per-handle tag immediately. Error responses use
  `no-store`.
- Published playlist and blog story images and release story images retain
  their one-day browser max age and can be served from a shared cache for one
  hour, with a one-day stale-while-revalidate window. Profile story images
  retain their existing policy so a shared cache cannot extend the visibility
  of a profile that has gone private. Proof brief images use `no-store` so
  clients receive the current publication and expiry decision.

## Adding New Cached Data

When adding new cacheable data:

1. **Define tags in `lib/cache/tags.ts`**:
   - Add constant to `CACHE_TAGS` for fixed tags
   - Create helper function for parameterized tags (e.g., `createProfileTag`)

2. **Create invalidation function in `lib/cache/profile.ts`**:
   - Follow the pattern of existing functions
   - Server actions call `updateTag(<record tag>)`; route handlers call `revalidateTag(<record tag>, 'max')`
   - Do not add `revalidatePath()` or family tags (`profiles-all`, `dashboard-data`); policy lives in
     [the data architecture ADR](architecture/data-architecture-adr-2026-10-29.md)

3. **Export from `lib/cache/index.ts`**

4. **Document in this file** with scope, tags, and rationale
