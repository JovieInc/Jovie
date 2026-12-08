# 12 — Sentence case (copy authority)

**CI:** `no-uppercase-ratchet` (ASR-022)  
**Primitive:** `DESIGN.md` Text Casing · `docs/writing/SURFACE_COVERAGE.md`

## Do this

Write UI strings in sentence case (first word capitalized; proper nouns exempt).

```tsx
<DialogTitle>Connect Spotify</DialogTitle>
```

## Don't do this

- `uppercase` / `text-transform: uppercase` on labels, badges, or eyebrows.
- Title Case every word in body copy.

## CI check

`apps/web/tests/unit/design-system/no-uppercase-ratchet.test.ts`