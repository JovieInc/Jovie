/**
 * Paths that must stay `unsupported-surface` forever (TIM-87 / JOV-16988).
 *
 * A negative routing assertion is only worth its ink if the path can never
 * legitimately gain a story. Naming a real component is a trap: the next
 * certification slice registers it and the "still unmapped" assertion breaks
 * for a reason that has nothing to do with the behaviour under test.
 *
 * Every fixture here is deliberately uncapturable:
 *  - a deliberate-red a11y fixture exists to be wrong, so no story may show it
 *  - an unmapped route path names no component at all
 *
 * `pr-visual-story-capture-registration.test.mjs` fails if an assertion in this
 * tree treats a registered path as unmapped.
 */

/** A deliberate-red a11y fixture: capturing it would certify broken markup. */
export const DELIBERATE_RED_FIXTURE =
  'apps/web/components/features/admin/fixtures/static-click.a11y-red.tsx';

/** A path with no component behind it; nothing can ever route it. */
export const UNMAPPED_SURFACE = 'apps/web/app/.well-known/unmapped/page.tsx';

/** Every path a negative routing assertion may name. */
export const UNROUTED_PATHS = Object.freeze([
  DELIBERATE_RED_FIXTURE,
  UNMAPPED_SURFACE,
]);
