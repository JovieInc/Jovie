# 16 — Component governance

**CI:** `component-governance-ratchet` · `component-family-ratchet`  
**Inventory:** [`component-inventory.md`](../component-inventory.md) ·
`pnpm design:component-inventory:snapshot` · `packages/ui/index.ts`

Before a **new component file** or **new variant key** in `packages/ui` or shared
`apps/web/components` atoms/molecules:

## Do this

1. **Search inventory** — `docs/design-system/component-inventory.md` and
   `component-inventory.generated.json` (from snapshot script).
2. **Justify in the PR** why no existing primitive fits (compose vs extend).
3. **Architect** tokens, `asChild`, file location, and variants; add a short design
   note at `docs/design-system/component-notes/<name>.md` **or** a
   `## Component governance` section in the PR body (name, owner family,
   variants, states).

```tsx
// Prefer extend:
<Button variant="tertiary" size="md">…</Button>
```

## Don't do this

- New `*Button.tsx` / `*EmptyState.tsx` forks in feature folders.
- New CVA variant keys without baseline update + design note.

## CI check

- `apps/web/tests/unit/design-system/component-governance-ratchet.test.ts`
- `apps/web/tests/unit/design-system/component-family-ratchet.test.ts`