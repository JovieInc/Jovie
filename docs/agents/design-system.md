# Design-system agent shard

Lean pointer for UI work (pairs with [JOV-16985](https://linear.app/jovie/issue/JOV-16985)
AGENTS split). Full constitution stays in `AGENTS.md` → `DESIGN.md` / `.claude/rules/ui.md`.

## Ship path

1. [Invariants → code](../design-system/INVARIANTS_TO_CODE.md) — Pen optional; gates required.
2. [Generator rules index](../design-system/generator-rules/index.md) — sixteen build-from-start
   patterns (JOV-16948 audit + component governance). Read applicable rules **before** new UI.
3. [Interface rules](../design-system/interface-rules.md) — lint ownership table.
4. [Component inventory](../design-system/component-inventory.md) — canonical owners; refresh
   export snapshot with `pnpm design:component-inventory:snapshot`.

## Verify before PR

- `pnpm design:conformance:gate` · `pnpm component-ship-gate` (touched components)
- `pnpm invariants:check` when shell/IA changes
- Generator parity: `generator-rules-parity` vitest (registry ↔ files ↔ checks)

Summer lane owns audit **code** fixes (e.g. [JOV-16984](https://linear.app/jovie/issue/JOV-16984)
focus ring); this shard does not duplicate their PRs.