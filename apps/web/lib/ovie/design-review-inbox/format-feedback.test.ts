import { describe, expect, it } from 'vitest';
import { DESIGN_REVIEW_INBOX_CATALOG } from './catalog';
import { formatDesignReviewFeedbackMarkdown } from './format-feedback';

describe('formatDesignReviewFeedbackMarkdown', () => {
  it('includes pins, strokes summary, and deep links', () => {
    const item = DESIGN_REVIEW_INBOX_CATALOG[0]!;
    const body = formatDesignReviewFeedbackMarkdown(
      item,
      {
        pins: [
          {
            id: 'p1',
            assetDigest: item.contentDigest,
            revision: item.revision,
            x: 0.32,
            y: 0.18,
            note: 'Tighten hero spacing',
          },
        ],
        strokes: [
          {
            id: 's1',
            assetDigest: item.contentDigest,
            revision: item.revision,
            points: [
              [0.1, 0.2],
              [0.15, 0.25],
            ],
          },
        ],
        notes: 'Ship after profile rail matches Pen.',
      },
      'https://ovie.jov.ie'
    );
    expect(body).toContain('## Design review (Ovie)');
    expect(body).toContain('profile-public-desktop');
    expect(body).toContain('(32%, 18%)');
    expect(body).toContain('Tighten hero spacing');
    expect(body).toContain('1 freehand stroke');
    expect(body).toContain('/app/ov/design-review?item=profile-public-desktop');
    expect(body).toContain('JovieInc/Jovie#28180');
  });
});
