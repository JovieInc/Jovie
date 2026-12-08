import { describe, expect, it } from 'vitest';
import { DESIGN_REVIEW_INBOX_CATALOG } from './catalog';
import { validateDesignReviewMarks } from './validate-feedback';

describe('validateDesignReviewMarks', () => {
  it('rejects empty feedback', () => {
    const item = DESIGN_REVIEW_INBOX_CATALOG[0]!;
    expect(
      validateDesignReviewMarks({
        contract: 'jovie.design-review-feedback/v1',
        itemId: item.id,
        actionId: 'a1',
        pins: [],
        strokes: [],
      })
    ).toMatch(/pin or draw/);
  });

  it('rejects marks on the wrong digest', () => {
    const item = DESIGN_REVIEW_INBOX_CATALOG[0]!;
    expect(
      validateDesignReviewMarks({
        contract: 'jovie.design-review-feedback/v1',
        itemId: item.id,
        actionId: 'a1',
        pins: [
          {
            id: 'p1',
            assetDigest: 'wrong',
            revision: item.revision,
            x: 0.1,
            y: 0.2,
            note: 'x',
          },
        ],
        strokes: [],
      })
    ).toMatch(/bind/);
  });
});
