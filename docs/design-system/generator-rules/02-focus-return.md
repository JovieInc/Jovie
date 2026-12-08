# 02 — Focus return after dismiss

**CI:** `modal-focus-boundary`  
**Primitive:** `useModalFocusBoundary` / Radix `onCloseAutoFocus` + `modal-focus-boundary.ts`

## Do this

When a modal, menu, sheet, or popover closes, return focus to the element that
opened it (or the prior `document.activeElement`), unless the user moved focus.

```tsx
<DropdownMenuContent onCloseAutoFocus={e => restoreFocus(e)}>
```

## Don't do this

- Leave focus on `document.body` after dismiss.
- Steal focus to an unrelated control on close.

## CI check

`apps/web/lib/a11y/modal-focus-boundary.test.tsx`