# 05 — Real links, not `router.push` for navigation

**CI:** `shell-ia` (JOV-INV-047) · `ovie-ia-registry`  
**Primitive:** `next/link` `Link` · registered shell navigation sources

## Do this

Use `<Link href={...}>` (or the app's typed link helper) for navigable destinations
so users get middle-click, open-in-new-tab, and prefetch.

```tsx
<Link href={APP_ROUTES.RELEASES}>Releases</Link>
```

## Don't do this

- `onClick={() => router.push(href)}` for standard in-app anchors.
- Hand-built `<nav>` rows outside registered shell chrome owners.

## CI check

- `scripts/invariants/shell-ia.test.mjs`
- `apps/web/tests/unit/design-system/ovie-ia-registry.test.ts`