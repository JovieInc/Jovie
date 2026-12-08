# 04 — No inserted content (unexpected layout shift)

**CI:** `layout-stability-policy` · component certificate `layout-stability`  
**Primitive:** reserved geometry, skeletons, overlays — see `DESIGN.md` Layout Shift Prevention

## Do this

Reserve space for async content; use skeletons or fixed min-height in the same
layout slot. Disclosure-driven height changes stay inside the interaction boundary.

```tsx
<div className="min-h-24">{isLoading ? <Skeleton /> : <List items={items} />}</div>
```

## Don't do this

- Mount banners, toasts, or lists above existing content without reserved space.
- Toggle `null` → heavy panel without a stable shell slot.

## CI check

`apps/web/tests/unit/design-system/layout-stability-policy.test.ts`