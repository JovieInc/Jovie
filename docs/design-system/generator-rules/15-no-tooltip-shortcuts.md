# 15 — No keyboard shortcuts in tooltips

**CI:** `design:tooltip-copy:check` · `TooltipShortcut` tests  
**Primitive:** `packages/copy/tooltip-copy-audit` · command palette for chords

## Do this

Keep tooltip copy short (label + one sentence). Document shortcuts in the
command palette or onboarding — not in hover tooltips.

```tsx
<Tooltip label="Bold">…</Tooltip>
```

## Don't do this

- `⌘K`, `Ctrl+S`, or chord glyphs inside tooltip body copy.
- `TooltipShortcut` for discoverability (reserved for rare dev specimens).

## CI check

- `apps/web/tests/unit/design-system/tooltip-copy.test.ts`
- `packages/ui/atoms/tooltip-shortcut.test.tsx`