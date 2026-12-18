# Ovie Design Guardrails

Ovie is Jovie's company cockpit: web, at `/app/ov` on the shared Jovie/Ovie shell (no native Ovie). Treat Ovie UI work as product/admin UI, not marketing or landing-page work: dense but calm, fast, and stripped of AI-slop decoration.

## Required Routing

Any Ovie UI or UX task must run through the existing make-interfaces-better guardrail:

- Load gstack `/design-review` before marking visual work complete.
- Load `design-taste-frontend` where available and run its audit checklist.
- Read `DESIGN.md` and this file before changing Ovie UI.
- Work in a Jovie worktree. There is no separate Ovie checkout; `JovieInc/ovie` is archived.

## Design Read

Before editing Ovie UI, write this one-line statement in the agent notes and PR:

`Reading this as: <page kind> for <audience>, with a <vibe> language, leaning toward <design system or aesthetic>`

For most Ovie work, the default read should be:

`Reading this as: web ops cockpit for Jovie operators, with a calm dense language, leaning toward Linear-style product UI.`

Set the design dials from that read:

- `DESIGN_VARIANCE`: low to medium. Use known Jovie and macOS patterns before inventing new chrome.
- `MOTION_INTENSITY`: low. Motion should clarify state, never decorate.
- `VISUAL_DENSITY`: medium to high. Ovie should scan quickly without feeling crowded.

## Completion Evidence

Ovie UI PRs cannot be marked complete without visible proof:

- Before/after screenshots for rendered UI changes, or component evidence when a full app capture is not practical.
- A pass/fail checklist covering hierarchy, spacing, typography scale, visual density, interaction states, contrast, macOS-native affordances, and no layout jank.
- Notes for any failed checklist item, with the linked follow-up Linear issue if it is intentionally not fixed in the PR.

## Ovie-Specific Taste Rules

- Use the one shared web shell (`canon/PRODUCT.md`, `docs/design-system/shell-ia.md`): compact controls, clear keyboard paths, stable panels, and familiar status language.
- Preserve the ops-cockpit purpose. The interface should make queue state, agent health, blocked work, and next actions easier to scan.
- Avoid random web patterns: oversized heroes, decorative gradients, promotional sections, feature cards, and landing-page explanation stacks.
- Avoid generic AI-admin styling: too many rounded bordered panels, icon-on-color squares, all-caps labels, excessive badges, and helper text that repeats visible state.
- Layout state changes must not jump. Loading, empty, error, degraded, populated, focused, hover, selected, and disabled states need reserved space or stable containers.
