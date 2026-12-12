import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import tailwindcss from '@tailwindcss/postcss';
import postcss from 'postcss';
import { describe, expect, it } from 'vitest';

const WEB_ROOT = join(import.meta.dirname, '..', '..', '..');

/**
 * TIM-86: Tailwind v4 emitted no rule for `h-app-control-sm` even though
 * `--app-shell-control-height-sm` is 28px, because the token lived only in the
 * legacy `apps/web/tailwind.config.js` theme and v4 loads no JS config unless
 * the entry CSS says `@config`. Every consumer that used the class without a
 * competing height class collapsed to content height (CompositeField size
 * `sm` measured 26px).
 *
 * The token now lives in the v4 theme that is actually compiled
 * (`styles/tailwind-foundation.css`). This compiles that entry with the same
 * PostCSS pipeline the app builds with, so a removed or renamed theme entry
 * fails here instead of shrinking controls in the product.
 */

const CONTROL_UTILITIES = [
  'h-app-control-sm',
  'max-h-app-control-sm',
  'w-app-control-sm',
  'px-app-control-x',
] as const;

async function compileControlUtilities(): Promise<string> {
  const result = await postcss([
    tailwindcss({ base: join(WEB_ROOT, 'app') }),
  ]).process(
    [
      '@import "tailwindcss" source(none);',
      '@import "../styles/tailwind-foundation.css" reference;',
      `@source inline("${CONTROL_UTILITIES.join(' ')}");`,
    ].join('\n'),
    { from: join(WEB_ROOT, 'app', 'globals.css') }
  );
  return result.css;
}

function source(relativePath: string): string {
  return readFileSync(join(WEB_ROOT, relativePath), 'utf8');
}

describe('compact control height token compiles (TIM-86)', () => {
  it('keeps the control height token at 28px', () => {
    expect(source('styles/design-system.css')).toContain(
      '--app-shell-control-height-sm: 28px'
    );
  });

  it('declares the compact control spacing in the compiled v4 theme', () => {
    const foundation = source('styles/tailwind-foundation.css');
    expect(foundation).toMatch(
      /--spacing-app-control-sm:\s*var\(--app-shell-control-height-sm\)/
    );
    expect(foundation).toMatch(
      /--spacing-app-control-x:\s*var\(--app-shell-control-padding-x\)/
    );
    // The legacy JS config is not read by v4, so it must not be the only
    // declaration site again (an @config directive would re-enable it).
    expect(source('app/globals.css')).not.toContain('@config');
  });

  it.each(CONTROL_UTILITIES)('emits a rule for %s', async utility => {
    const css = await compileControlUtilities();
    expect(css).toMatch(
      new RegExp(`\\.${utility}\\s*\\{[^}]*var\\(--spacing-app-control`)
    );
  });

  it('resolves the emitted height rule through the 28px token', async () => {
    const css = await compileControlUtilities();
    expect(css).toMatch(
      /\.h-app-control-sm\s*\{[^}]*height:\s*var\(--spacing-app-control-sm, var\(--app-shell-control-height-sm\)\)/
    );
  });
});
