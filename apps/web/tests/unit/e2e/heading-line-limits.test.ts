import { describe, expect, it } from 'vitest';
import {
  isMarketingHeadingMatrixDecorative,
  MARKETING_HEADING_MATRIX_DECORATIVE_SELECTOR,
} from '../../e2e/utils/heading-line-limits';

type ClosestCarrier = {
  closest(selector: string): ClosestCarrier | null;
};

function mockElement(closestResult: ClosestCarrier | null): ClosestCarrier {
  return {
    closest: (selector: string) =>
      selector === MARKETING_HEADING_MATRIX_DECORATIVE_SELECTOR
        ? closestResult
        : null,
  };
}

describe('isMarketingHeadingMatrixDecorative', () => {
  it('is true only inside the decorative marker subtree', () => {
    const decorativeRoot: ClosestCarrier = {
      closest: selector =>
        selector === MARKETING_HEADING_MATRIX_DECORATIVE_SELECTOR
          ? decorativeRoot
          : null,
    };
    const demo = mockElement(decorativeRoot);
    const page = mockElement(null);
    expect(isMarketingHeadingMatrixDecorative(page as never)).toBe(false);
    expect(isMarketingHeadingMatrixDecorative(demo as never)).toBe(true);
    expect(isMarketingHeadingMatrixDecorative(decorativeRoot as never)).toBe(
      true
    );
  });
});

describe('MARKETING_HEADING_MATRIX_DECORATIVE_SELECTOR', () => {
  it('targets the marketing heading matrix decorative marker', () => {
    expect(MARKETING_HEADING_MATRIX_DECORATIVE_SELECTOR).toBe(
      '[data-marketing-heading-matrix-decorative]'
    );
  });
});
