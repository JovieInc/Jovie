// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  isMarketingHeadingMatrixDecorative,
  MARKETING_HEADING_MATRIX_DECORATIVE_SELECTOR,
} from '../../e2e/utils/heading-line-limits';

describe('isMarketingHeadingMatrixDecorative', () => {
  it('is true only inside the decorative marker subtree', () => {
    document.body.innerHTML = `
      <main>
        <h1 id="page">Page</h1>
        <div data-marketing-heading-matrix-decorative>
          <h2 id="demo">Demo</h2>
        </div>
        <div inert><h2 id="inert">Inert</h2></div>
        <div aria-hidden="true"><h2 id="hidden">Hidden</h2></div>
      </main>
    `;
    const page = document.getElementById('page')!;
    const demo = document.getElementById('demo')!;
    const inert = document.getElementById('inert')!;
    const hidden = document.getElementById('hidden')!;
    expect(isMarketingHeadingMatrixDecorative(page)).toBe(false);
    expect(isMarketingHeadingMatrixDecorative(demo)).toBe(true);
    expect(isMarketingHeadingMatrixDecorative(inert)).toBe(false);
    expect(isMarketingHeadingMatrixDecorative(hidden)).toBe(false);
  });
});

describe('MARKETING_HEADING_MATRIX_DECORATIVE_SELECTOR', () => {
  it('matches the decorative data attribute', () => {
    document.body.innerHTML =
      '<div data-marketing-heading-matrix-decorative><h2>x</h2></div>';
    expect(
      document.querySelector(MARKETING_HEADING_MATRIX_DECORATIVE_SELECTOR)
    ).toBeTruthy();
  });
});
