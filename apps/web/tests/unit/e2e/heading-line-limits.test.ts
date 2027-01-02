import { describe, expect, it } from 'vitest';
import {
  isIsolatedMarketingHeadingMatrixDecorativeHost,
  isMarketingHeadingMatrixDecorative,
  MARKETING_HEADING_MATRIX_DECORATIVE_SELECTOR,
} from '../../e2e/utils/heading-line-limits';

type ClosestCarrier = {
  closest(selector: string): ClosestCarrier | null;
  hasAttribute(name: string): boolean;
  getAttribute(name: string): string | null;
};

function mockHost(isolation: {
  inert?: boolean;
  ariaHidden?: boolean;
}): ClosestCarrier {
  const host: ClosestCarrier = {
    closest: selector =>
      selector === MARKETING_HEADING_MATRIX_DECORATIVE_SELECTOR ? host : null,
    hasAttribute: name => (name === 'inert' ? Boolean(isolation.inert) : false),
    getAttribute: name =>
      name === 'aria-hidden' && isolation.ariaHidden ? 'true' : null,
  };
  return host;
}

function mockElement(closestResult: ClosestCarrier | null): ClosestCarrier {
  return {
    closest: (selector: string) =>
      selector === MARKETING_HEADING_MATRIX_DECORATIVE_SELECTOR
        ? closestResult
        : null,
    hasAttribute: () => false,
    getAttribute: () => null,
  };
}

describe('isIsolatedMarketingHeadingMatrixDecorativeHost', () => {
  it('is true when the host is inert or aria-hidden', () => {
    expect(
      isIsolatedMarketingHeadingMatrixDecorativeHost(
        mockHost({ inert: true }) as never
      )
    ).toBe(true);
    expect(
      isIsolatedMarketingHeadingMatrixDecorativeHost(
        mockHost({ ariaHidden: true }) as never
      )
    ).toBe(true);
    expect(
      isIsolatedMarketingHeadingMatrixDecorativeHost(mockHost({}) as never)
    ).toBe(false);
  });
});

describe('isMarketingHeadingMatrixDecorative', () => {
  it('is true only inside an isolated decorative marker subtree', () => {
    const isolatedRoot = mockHost({ inert: true });
    const visibleMarkerRoot = mockHost({});
    const demo = mockElement(isolatedRoot);
    const misplaced = mockElement(visibleMarkerRoot);
    const page = mockElement(null);
    expect(isMarketingHeadingMatrixDecorative(page as never)).toBe(false);
    expect(isMarketingHeadingMatrixDecorative(misplaced as never)).toBe(false);
    expect(isMarketingHeadingMatrixDecorative(demo as never)).toBe(true);
    expect(isMarketingHeadingMatrixDecorative(isolatedRoot as never)).toBe(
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
