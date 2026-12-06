import assert from 'node:assert/strict';
import test from 'node:test';
import { excessViolations, scan } from './flat-buttons.mjs';

const css = source => ['apps/web/styles/test.css', source];
const tsx = source => ['packages/ui/atoms/sample.tsx', source];

test('rejects the old Stream Now class and the real light and dark token stacks', () => {
  const violations = scan([
    [
      'apps/web/components/features/release/SmartLinkProviderButton.tsx',
      `
      export const SMART_LINK_PRIMARY_PROVIDER_BUTTON_CLASSNAME =
        'group flex min-h-13 w-full items-center justify-center gap-2 rounded-full border border-btn-primary bg-btn-primary px-5 text-btn-primary-foreground shadow-button-inset transition-[background-color,border-color,color,box-shadow,opacity] duration-subtle hover:border-btn-primary-hover hover:bg-btn-primary-hover disabled:pointer-events-none disabled:opacity-[var(--state-disabled-opacity)]';
    `,
    ],
    css(`
      :root { --shadow-button-inset: 0px 4px 4px -1px oklch(0% 0 0 / 6%), 0px 1px 1px 0px oklch(0% 0 0 / 12%); }
      .dark { --shadow-button-inset: rgba(0,0,0,0) 0 8px 2px, rgba(0,0,0,.01) 0 5px 2px, rgba(0,0,0,.04) 0 3px 2px, rgba(0,0,0,.07) 0 1px 1px, rgba(0,0,0,.08) 0 0 1px; }
    `),
  ]);
  assert.equal(violations.length, 3);
  assert.ok(violations.some(hit => hit.subject === 'shadow-button-inset'));
  assert.ok(violations.every(hit => hit.reason === 'stacked shadow'));
});

test('rejects CSS paint, aliased tokens, Tailwind variants and inline button styles', () => {
  const violations = scan([
    css(`
      :root { --paint: radial-gradient(white, black); --btn-bg: var(--paint); }
      button:hover { background: var(--btn-bg); }
      .purchase::after { background-color: white; }
      .checkout-button { @apply hover:bg-linear-to-r; }
      .checkout-button .sheen { opacity: .5; }
    `),
    tsx(`
      const paint = 'hover:shadow-[inset_0_1px_white] before:bg-white focus-visible:[background-image:conic-gradient(red,blue)]';
      const styles = { boxShadow: 'inset 0 1px white' };
      export const action = <button className={cn('purchase', paint)} style={styles} />;
    `),
  ]);
  assert.deepEqual(violations.map(hit => hit.reason).sort(), [
    'gradient',
    'gradient',
    'gradient',
    'gradient',
    'highlight, sheen or bevel',
    'inset shadow',
    'inset shadow',
    'painted pseudo-element',
    'painted pseudo-element',
  ]);
});

test('allows flat fills, focus rings, and single outer separation shadows', () => {
  assert.deepEqual(
    scan([
      css(`
      .button { background: var(--color-bg); box-shadow: 0 2px 3px color-mix(in oklab, var(--ink) 20%, transparent); }
      button::before { content: ''; position: absolute; }
      .album-art { background: linear-gradient(white, black); }
    `),
      tsx(
        `export const action = <button className="bg-btn-primary ring-inset focus-visible:ring-2 shadow-[0_1px_rgba(0,0,0,.1)]" />;`
      ),
    ]),
    []
  );
});

test('ratchets repeat violations by path, paint and count independently of line numbers', () => {
  const path = 'apps/web/button.tsx';
  const prior = {
    path,
    subject: 'shadow-[inset_0_1px_white]',
    reason: 'inset shadow',
    line: 1,
  };
  const moved = { ...prior, line: 9 };
  const added = { ...prior, line: 10 };
  const different = { ...prior, subject: 'bg-linear-to-r', reason: 'gradient' };
  assert.deepEqual(
    excessViolations([moved, added, different], {
      [`${path} | ${prior.subject} | ${prior.reason}`]: 1,
    }),
    [added, different]
  );
});
