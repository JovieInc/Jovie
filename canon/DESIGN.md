# Jovie Design Canon

Status: Canon
Inherits: [`OPERATING_SYSTEM.md`](./OPERATING_SYSTEM.md)
Last updated: 2026-10-29

Design exists to increase customer throughput: make the next correct action obvious, trustworthy, and valuable.

---

## Design Goal

Reduce friction between customer intent and customer value.

Primary design question:

> What is the smallest design change that helps more customers reach the next value moment?

Art-directed marketing surfaces — the homepage and other public marketing
routes — follow the
[art-directed marketing brief](./MARKETING.md#art-directed-marketing-surfaces).
On those surfaces, use the composition, mockup proportion, material, and
narrative that brief requires. Product UI (app shell, auth, settings) still
answers the question above.

---

## Design Bottlenecks

Design work is justified when evidence shows one of these is limiting throughput:

1. Customers do not understand the promise.
2. Customers cannot find the next step.
3. Customers do not trust the action.
4. Customers abandon due to visual or interaction friction.
5. Customers cannot perceive the value they received.
6. Customers do not know what to do next.

---

## Required Design Proposal Shape

- Current customer bottleneck:
- Evidence (analytics, session, interview, support, screenshot, or user behavior):
- Metric to improve:
- Smallest design change:
- Before/after verification:
- Rollback:

---

## Principles

- Clarity beats novelty.
- On art-directed marketing surfaces, the
  [marketing brief](./MARKETING.md#art-directed-marketing-surfaces) governs
  composition. Product UI still prefers clarity over novelty.
- Conversion-critical paths outrank decorative polish.
- Polish is required when lack of polish blocks trust or activation.
- Layout stability is part of correctness.
- When reviewing an art-directed viewport, check that the final crop and
  placement preserve the perspective established at capture. See the
  [composed-frame rule](./TRUTH.md#how-we-look) for the full lensing requirement.
- Apply the [motion rule](./TRUTH.md#how-we-look) in taste lint. Fail jittery
  or attention-grabbing motion when a recording or timestamped frames show it.
- Taste matters, but customer behavior is stronger evidence.
- For Jovie-owned intentionally art-directed or generated brand imagery, the
  camera must find the palette: controllable high-salience color is designed
  into the scene as a Jovie scene hue or neutral before capture/generation,
  while human biology, creator identity, safety, trademark, documentary, and
  other protected colors remain truthful.

---

## Shell, IA and the living canvas

**EVENT:** Tim White, 2026-10-29 ([JOV-9748](https://linear.app/jovie/issue/JOV-9748)):
the main content area is a living canvas, a cinematic window into the user's
world. Jovie is a circle that becomes the composer and compacts back to a circle
for voice. Chrome recedes; one motion grammar (circle, composer, voice) carries
presence. Every surface (app, Ovie, public, marketing) uses one shell and IA:
[`docs/design-system/shell-ia.md`](../docs/design-system/shell-ia.md), enforced by
`JOV-INV-047`.

**No floating chat widgets.** Across Jovie and Ovie, at every breakpoint, do not
put chat behind a floating support launcher or render its composer or
transcript in a detached corner pop-up. Use workspace Chat for conversations,
a docked composer for persistent input, or in-place Living UI for an action
that belongs to the current surface. Compact voice controls remain part of
the shell, not a launcher for a floating chat window.

---

## Anti-Goals

Do not spend design effort on:

- Visual novelty disconnected from activation, retention, trust, or revenue.
- Redesigning stable surfaces because they feel old.
- Animations that do not improve comprehension or conversion.
- Dominant delight that has not passed the executable intentionality gate in
  [`packages/ui/theme/motion-policy.ts`](../packages/ui/theme/motion-policy.ts).
- Component churn without product bottleneck evidence.

The marketing brief covers public marketing routes only. It leaves product UI
on the rules above.

---

## Relationship to Root Design System

`../DESIGN.md` is the operational design-system reference. This file defines why and when design work matters; `../DESIGN.md` defines how to execute it correctly.

UI judge calibration set: [`docs/screenshots/ui-escape-holdout/holdout.json`](../docs/screenshots/ui-escape-holdout/holdout.json) (HumanHoldoutSet v1). Its `fail` items render the escape classes in the UI escape corpus (`uiEscapeCorpus` in `scripts/invariants/assurance-matrix.json`), and its `pass` items are certified screens. Vision and coherence judges must be calibrated against it before they can block.

---

## Changelog

| Date | Change | Source |
|---|---|---|
| 2026-10-29 | Living-canvas north star; one shell and IA across all surfaces (JOV-INV-047). | Tim White (JOV-9748) |
| 2026-10-23 | Scoped an art-directed marketing exception to smallest-change guidance. Product UI rules are unchanged. | Homepage art-direction brief; founder wording review |
| 2026-08-21 | Canonized scene-first color harmony for Jovie-owned generated brand imagery. | Tim White approval |
| 2026-07-17 | Created as domain canon under `/canon`. | Tim White |
