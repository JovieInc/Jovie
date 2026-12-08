# 14 — No native `title` tooltips

**CI:** `native-title-tooltip-ratchet` (shrink-only)  
**Primitive:** `@jovie/ui` `Tooltip` / `SimpleTooltip`

## Do this

Use the design-system tooltip primitive for supplemental copy; expose primary
text in the visible label.

```tsx
<Tooltip label="Last synced 2h ago">
  <button type="button" aria-label="Sync status">…</button>
</Tooltip>
```

## Don't do this

- `title="..."` on buttons, links, or icons for hover hints.

## CI check

`apps/web/tests/unit/design-system/native-title-tooltip-ratchet.test.ts`