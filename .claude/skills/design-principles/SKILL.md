---
name: design-principles
description: Use when choosing UI or product design tradeoffs; judgment only — deterministic design checks enforce tokens, layout, and certification elsewhere.
---

# design-principles

Judgment only. Tokens, spacing, motion, imagery pipelines, and certification gates are enforced elsewhere — do not restate them here.

## When to load

- Choosing between layouts, density, motion, or copy tone on a surface.
- Deciding whether a change is “good enough” vs needs another art-direction pass.
- Weighing founder taste against a metric, deadline, or support burden.

## Authority (mechanics live here)

| Need | Read |
| --- | --- |
| Operating model + router | [design-system](../design-system/SKILL.md) |
| Written contract | `DESIGN.md`, `.claude/rules/ui.md`, `scripts/design-authority-guard.mjs` |
| Taste sheet | `docs/design-system/TASTE.md` |
| After UI edits | `pnpm eyes:check` (advisory receipt in the PR) |

## How to decide

1. **Default alive** — ship the defensible version that matches Noir Ion and the approved design system. Taste does not block shipping; escalate new direction to Tim async with renders, not in the critical path.
2. **One surface, one owner** — prefer extending shared components and tokens over one-off CSS. If the right component does not exist, add it in `packages/ui` with a certificate story, not inline in a page.
3. **States are part of the design** — loading, empty, error, offline, and reduced motion are user-visible design, not polish. If you cannot describe the recovery path, the design is incomplete.
4. **Evidence over assertion** — for contentious visuals, use Storybook states, signed-out fixtures (`pnpm agent:screens`), or staging captures; do not argue from memory.
5. **Pen is optional** — code is the ship target; Pen parity applies where bindings are locked (`pnpm design:pen-refs --require-lock`).

## Escalate to Tim when

- The change alters founder-locked positioning, pricing presentation, or brand voice.
- You need a new palette, type scale, or marketing imagery policy (not a token tweak within system).

## Output

State the user job, the option you chose, what you rejected, and which deterministic checks you ran or expect CI to run. Link guards added when a review found a repeatable defect.