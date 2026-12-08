# 01 — Focus ring

**CI:** `undefined-custom-properties` · `no-raw-focus-ring-suppression` · `input-focus-cascade`  
**Linear:** [JOV-16984](https://linear.app/jovie/issue/JOV-16984) (Summer code)  
**Primitive:** `focus-ring-themed`, `focus-visible:ring-focus`, `CompositeField` wrapper

## Do this

Apply the shared Ion focus ring on every interactive target. Tokens:
`--color-focus-ring` / `ring-focus` (never a dangling `--focus-ring` custom property).

```tsx
<button type="button" className="focus-ring-themed rounded-full px-3 py-2">
  Save
</button>
```

## Don't do this

- `focus-visible:ring-0`, `focus-visible:shadow-none`, or `outline-none` on
  buttons/links without a visible replacement.
- Raw `ring-[rgb(var(--focus-ring))]` when the token is undefined in CSS.

## CI check

- `apps/web/tests/unit/design-system/undefined-custom-properties.test.ts`
- `apps/web/eslint-rules/__tests__/no-raw-focus-ring-suppression.test.ts`
- `apps/web/tests/unit/design-system/input-focus-cascade.test.ts`