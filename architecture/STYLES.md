# Styles Architecture Guide

## Tailwind CSS v4 + Design Tokens

Jovie uses Tailwind CSS v4 with a custom design token system for consistent styling across the application.

## 🚫 CRITICAL: Tailwind Configuration Protection

**Never modify the working Tailwind configuration. Changes can break styling entirely.**

### Protected Files (DO NOT MODIFY):
- `postcss.config.mjs` - PostCSS configuration
- `tailwind.config.ts` - Tailwind configuration
- `app/globals.css` - Global styles and tokens (first section)

### Verification
Run `pnpm tailwind:check` to verify configuration integrity.

## Where the styling rules live

This file used to restate tokens, colors, focus rings, buttons, cards, inputs,
spacing and motion. Those copies predated System B and contradicted the
shipped code (an old purple accent, square inputs, a focus ring on the input
instead of its container), so they are removed. Use the one home for each:

- Design contract and precedence: [`DESIGN.md`](../DESIGN.md).
- Color, type, spacing, radius, shadows, motion and component sizes:
  [`docs/design-system/DETAILS.md`](../docs/design-system/DETAILS.md); color
  hexes in `apps/web/design/ziawi-color-sot.json`.
- Agent UI rules: [`.claude/rules/ui.md`](../.claude/rules/ui.md).
- Token governance (where to add a token, import order):
  [`docs/DESIGN_TOKENS.md`](../docs/DESIGN_TOKENS.md).
- Focus ring: the global recipe in `apps/web/styles/design-system.css`;
  composite controls draw it on the container (`CompositeField`).

The one-home rule is enforced by `scripts/anti-slop/design-rule-homes.mjs`.
