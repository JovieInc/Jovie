# 13 — Typographic ellipsis

**CI:** `lint-ui-feel` / `straightPunctuation`  
**Primitive:** `…` (U+2026) in copy; `type-punctuation` in interface rules

## Do this

End truncated or pending labels with a single ellipsis character.

```tsx
<span>Loading…</span>
```

## Don't do this

- Three ASCII periods `...` in user-visible strings.

## CI check

`apps/web/scripts/lint-ui-feel.test.mjs` (`straightPunctuation`)