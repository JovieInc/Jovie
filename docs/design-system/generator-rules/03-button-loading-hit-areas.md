# 03 — Button loading and hit areas

**CI:** `touch-target-ratchet` · `@jovie/ui` `Button` loading contract  
**Primitive:** `@jovie/ui` `Button` (`isLoading`, `stateLabels`) · 44px hit container

## Do this

Use `Button` loading props and preserve minimum hit area (44px touch / 40px dense)
via shared size classes or `before:` hit expansion.

```tsx
<Button isLoading={pending} stateLabels={{ loading: 'Saving' }}>
  Save
</Button>
```

## Don't do this

- Swap label to a spinner without `aria-busy` / loading contract.
- Ship sub-44px interactive targets without an invisible hit container.

## CI check

- `apps/web/tests/unit/design-system/touch-target-ratchet.test.ts`
- `packages/ui/atoms/button.test.tsx`