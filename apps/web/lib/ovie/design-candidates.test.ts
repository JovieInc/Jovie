import { describe, expect, it } from 'vitest';
import {
  DESIGN_CANDIDATE_SUBMISSION_SCHEMA,
  designCandidateCardInput,
  designCandidateImagePath,
  designCandidateSubmissionSchema,
  isDesignCandidateFrame,
} from './design-candidates';
import { summerCardInputSchema } from './summer-cards';

const submission = designCandidateSubmissionSchema.parse({
  schema: DESIGN_CANDIDATE_SUBMISSION_SCHEMA,
  requestId: 'checkout-1a2b3c4d',
  candidate: '1',
  surface: 'checkout',
  why: 'conversion',
  penNodeIds: ['node-1'],
  frame: 'iVBORw0KGgo=',
});

describe('design candidate cards', () => {
  it('files a taste card that never locks a frame on silence', () => {
    const frame = new URL(
      designCandidateImagePath(
        'checkout-1a2b3c4d',
        '1',
        'frame-0123456789abcdef'
      ),
      'https://jov.ie'
    ).href;
    const card = summerCardInputSchema.parse(
      designCandidateCardInput(submission, [frame])
    );
    expect(card).toMatchObject({
      idempotencyKey: 'design-loop_checkout-1a2b3c4d_1',
      kind: 'taste',
      title: 'Lock this checkout redesign?',
      defaultDecision: 'reject',
      evidence: [frame],
    });
    expect(card.facts[0]).toBe('Why now: checkout loses paying users.');
  });

  it('rejects unknown fields and ids that could escape the blob prefix', () => {
    expect(
      designCandidateSubmissionSchema.safeParse({
        ...submission,
        requestId: '../secrets',
      }).success
    ).toBe(false);
    expect(
      designCandidateSubmissionSchema.safeParse({ ...submission, extra: 1 })
        .success
    ).toBe(false);
  });

  it('recognises a stored frame by its path, relative or absolute', () => {
    const path = designCandidateImagePath('a-1', '2', 'frame-0123456789abcdef');
    expect(isDesignCandidateFrame(path)).toBe(true);
    expect(isDesignCandidateFrame(`https://jov.ie${path}`)).toBe(true);
    expect(
      isDesignCandidateFrame(
        designCandidateImagePath('a-1', '2', 'render-0123456789abcdef')
      )
    ).toBe(false);
    expect(isDesignCandidateFrame('https://example.com/frame.png')).toBe(false);
  });
});
