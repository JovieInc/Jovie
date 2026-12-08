# 11 — Retire `text-3xs`

**CI:** `text-3xs-retire-ratchet` (shrink-only)  
**Primitive:** `text-xs` / caption tokens from the type scale

## Do this

Use the supported caption size (`text-xs`, `font-caption`) for secondary labels.

```tsx
<span className="text-xs text-tertiary-token">Updated</span>
```

## Don't do this

- Add new `text-3xs` utilities in `apps/web` or `packages/ui`.

## CI check

`apps/web/tests/unit/design-system/text-3xs-retire-ratchet.test.ts`