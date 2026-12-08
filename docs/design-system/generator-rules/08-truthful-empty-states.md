# 08 — Truthful empty states

**CI:** `component-family-ratchet` (empty) · `app-screen-registry`  
**Primitive:** `@jovie/ui` / `component.empty-state` · `EmptyState` molecule

## Do this

Say honestly that data is empty; offer one real next action. No fake rows or
placeholder entities.

```tsx
<EmptyState
  title="No tasks yet"
  action={<Button onClick={onCreate}>Create task</Button>}
/>
```

## Don't do this

- Demo data in production empty routes.
- A new `*EmptyState.tsx` fork — compose the molecule.

## CI check

- `apps/web/tests/unit/design-system/component-family-ratchet.test.ts`
- `apps/web/tests/unit/design-system/app-screen-registry.test.ts`