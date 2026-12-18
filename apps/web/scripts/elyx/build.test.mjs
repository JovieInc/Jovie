import postcss from 'postcss';
import { describe, expect, it } from 'vitest';
import {
  darkScope,
  darkScopeSelectors,
  elyxValue,
  memberName,
  renderTokens,
} from './build.mjs';

describe('memberName', () => {
  it('kebab-cases keys and prefixes leading digits so Elyx accepts them', () => {
    expect(memberName('surfaceCanvas')).toBe('surface-canvas');
    expect(memberName('text.primary')).toBe('text-primary');
    expect(memberName('8')).toBe('n8');
    expect(memberName('--2xl--')).toBe('n2xl');
  });
});

describe('elyxValue', () => {
  it('rewrites CSS oklch to the comma form Elyx parses', () => {
    expect(elyxValue('color', 'oklch(0.2 0.01 260)')).toBe(
      'oklch(0.2, 0.01, 260deg)'
    );
    expect(elyxValue('color', 'oklch(62% 0.18 240deg / 0.5)')).toBe(
      'oklch(62%, 0.18, 240deg, 0.5)'
    );
  });

  it('passes hex colours and px through and converts rem to px', () => {
    expect(elyxValue('color', '#030406')).toBe('#030406');
    expect(elyxValue('dimension', '32px')).toBe('32px');
    expect(elyxValue('dimension', '0.5rem')).toBe('8px');
    expect(elyxValue('number', '1.5')).toBe('1.5');
  });

  it('refuses values Elyx tokens cannot hold', () => {
    expect(elyxValue('dimension', 'calc(100% - 2px)')).toBeNull();
    expect(elyxValue('dimension', 'var(--space-2)')).toBeNull();
  });
});

describe('renderTokens', () => {
  it('emits one tokens block per group, marks the file generated and reports skips', () => {
    const { out, skipped } = renderTokens({
      color: {
        surfaceCanvas: { $type: 'color', $value: '#030406' },
        'surface-canvas': { $type: 'color', $value: '#ffffff' },
      },
      space: {
        8: { $type: 'dimension', $value: '2rem' },
        fluid: { $type: 'dimension', $value: 'clamp(1rem, 2vw, 2rem)' },
      },
      radius: {},
    });
    expect(out).toMatch(/^\/\/ @generated/);
    expect(out).toContain(
      'export color = tokens {\n  surface-canvas: #030406\n}'
    );
    expect(out).toContain('export space = tokens {\n  n8: 32px\n}');
    expect(out).not.toContain('export radius');
    expect(skipped).toEqual(['color.surface-canvas', 'space.fluid']);
  });
});

describe('darkScope', () => {
  it('maps production dark selectors onto the Elyx .dark wrapper', () => {
    expect(
      darkScopeSelectors([
        ':root.dark .card',
        'html.dark .card',
        ':root',
        'html:not(.dark) .card',
        '.plain',
      ])
    ).toEqual([
      ':root.dark .card',
      ':root .dark .card',
      'html.dark .card',
      ':root .dark .card',
      ':root',
      '.dark',
      '.plain',
    ]);
  });

  it('rewrites rules in a real stylesheet and drops light-only rules', async () => {
    const { css } = await postcss([darkScope]).process(
      ':root{--a:1}\nhtml:not(.dark) .x{color:red}\n.y{color:blue}',
      { from: undefined }
    );
    expect(css).toMatch(/:root,\s*\.dark\s*\{--a:1\}/);
    expect(css).not.toContain('color:red');
    expect(css).toContain('.y{color:blue}');
  });
});
