# 10 — All-state contrast

**CI:** `computed-contrast` · `noir-ion-workspace-states`  
**Primitive:** semantic text tokens · state stories (empty/loading/error/populated)

## Do this

Ship readable text/icons in every state. Token pairs must pass WCAG AA in
`contrast-pairs.config.json`.

```tsx
<p className="text-secondary-token">Loading releases…</p>
```

## Don't do this

- Muted copy that fails contrast in empty or error states.
- Gray-on-gray placeholders without a token-backed pair.

## CI check

- `apps/web/tests/unit/design-system/computed-contrast.test.ts`
- `apps/web/tests/unit/design-system/noir-ion-workspace-states.test.tsx`