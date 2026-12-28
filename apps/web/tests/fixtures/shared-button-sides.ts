import { expect } from 'vitest';

const TEXT_BUTTON = ['sm', 'md', 'lg', 'marketing']
  .map(size => `:is(button, a)[data-size="${size}"]:not([data-variant="link"])`)
  .join(',');

/**
 * Button owns the space beside its words (JOV-18371). Run after each render in
 * a component's test, this reads the classes that reached the DOM, so a value
 * passed through a constant or a wrapper counts too. Rows and the 28px header
 * face keep their own, and badges are not buttons.
 */
export function expectSharedButtonSides(root: ParentNode = document) {
  const narrowed = Array.from(root.querySelectorAll(TEXT_BUTTON)).filter(
    button =>
      !button.classList.contains('w-full') &&
      !button.classList.contains('min-h-7') &&
      Array.from(button.classList).some(name =>
        /^px-(?:1\.5|[23](?:\.5)?)$/.test(name)
      )
  );
  expect(narrowed.map(button => button.textContent)).toEqual([]);
}
