import { expect } from 'vitest';

const TERTIARY_TEXT = /^(?:[\w-]+:|\[[^\]]+\]:)*text-tertiary-token(?:\/\d+)?$/;
const QUATERNARY_TEXT = /^(?:[\w-]+:|\[[^\]]+\]:)*text-quaternary-token/;

function classesOf(root: ParentNode): string[] {
  const out: string[] = [];
  for (const el of Array.from(root.querySelectorAll('*'))) {
    out.push(...Array.from(el.classList));
  }
  return out;
}

/**
 * Contract for the WCAG AA dark-mode text fix: muted text renders with
 * `text-tertiary-token` and no rendered element carries a quaternary text
 * class. Scans `document.body` so portalled content (menus, dialogs) counts.
 */
export function expectTertiaryNotQuaternary(
  root: ParentNode = document.body
): void {
  const classes = classesOf(root);
  expect(
    classes.some(c => TERTIARY_TEXT.test(c)),
    'expected a muted element using text-tertiary-token'
  ).toBe(true);
  expect(
    classes.filter(c => QUATERNARY_TEXT.test(c)),
    'quaternary is decoration only; use text-tertiary-token for text'
  ).toEqual([]);
}
