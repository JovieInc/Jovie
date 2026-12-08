# 07 — Count consistency

**CI:** `canonical-nav-metric-ratchet` · `shrink-only-count-ratchet`  
**Primitive:** `ContentMetricRow` / `MeasuredValue` · tabular-nums on counts

## Do this

Show the same count with the same label everywhere for one entity (sidebar badge,
toolbar, rail). Use canonical metric components.

```tsx
<ContentMetricStat label="Tasks" value={count} />
```

## Don't do this

- Different numbers for the same collection on one screen.
- Bare `n/a` or em dash placeholders — use `MeasuredValue` states.

## CI check

- `apps/web/tests/unit/design-system/canonical-nav-metric-ratchet.test.ts`
- `apps/web/tests/unit/design-system/shrink-only-count-ratchet.test.ts`