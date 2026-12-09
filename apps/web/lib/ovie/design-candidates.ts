import { z } from 'zod';
import type { summerCardInputSchema } from './summer-cards';

/**
 * Design loop stage 3 (docs/design-system/DESIGN_LOOP.md, JOV-16727): a Pen
 * candidate drawn on Tim's Mac becomes one Ovie card. The driver submits the
 * candidate with its frame (and the production render it replaces); the
 * frame shows first on the card, and Tim's yes locks it as the target.
 */
export const DESIGN_CANDIDATE_SUBMISSION_SCHEMA =
  'jovie.design-loop-candidate-submission/v1';
export const DESIGN_CANDIDATE_STATUS_SCHEMA =
  'jovie.design-loop-candidate-status/v1';

/** Per image, before base64. A frame over this is exported smaller. */
export const DESIGN_CANDIDATE_MAX_IMAGE_BYTES = 1_500_000;
/** Two base64 images plus the JSON around them, under the 4.5 MB limit. */
export const DESIGN_CANDIDATE_MAX_BODY_BYTES = 4_200_000;

export const DESIGN_CANDIDATE_IMAGE_KINDS = ['frame', 'render'] as const;
export type DesignCandidateImageKind =
  (typeof DESIGN_CANDIDATE_IMAGE_KINDS)[number];

const WHY_LABELS = {
  'no-locked-frame': 'no locked Pen frame yet',
  taste: 'fails the taste rules',
  conversion: 'loses paying users',
} as const;

const segment = z.string().regex(/^[a-z0-9][a-z0-9-]{0,79}$/u);
const base64Png = z
  .string()
  .min(8)
  .max(Math.ceil((DESIGN_CANDIDATE_MAX_IMAGE_BYTES * 4) / 3) + 4)
  .regex(/^[A-Za-z0-9+/]+={0,2}$/u);

export const designCandidateSubmissionSchema = z
  .object({
    schema: z.literal(DESIGN_CANDIDATE_SUBMISSION_SCHEMA),
    requestId: segment,
    candidate: z.string().regex(/^[a-z0-9][a-z0-9-]{0,19}$/u),
    surface: z.string().trim().min(1).max(60),
    why: z.enum(['no-locked-frame', 'taste', 'conversion']),
    penNodeIds: z.array(z.string().trim().min(1).max(80)).min(1).max(50),
    /** The drawn frame, PNG, base64. */
    frame: base64Png,
    /** The current production render of the surface, PNG, base64. */
    render: base64Png.nullable().default(null),
  })
  .strict();

export type DesignCandidateSubmission = z.infer<
  typeof designCandidateSubmissionSchema
>;

export const designCandidateStatusQuerySchema = z.object({
  requestId: segment,
  candidate: z.string().regex(/^[a-z0-9][a-z0-9-]{0,19}$/u),
});

export const DESIGN_CANDIDATE_CARD_PREFIX = 'design-loop_';

/** One card per candidate: the key is the card's identity. */
export function designCandidateIdempotencyKey(
  requestId: string,
  candidate: string
): string {
  return `${DESIGN_CANDIDATE_CARD_PREFIX}${requestId}_${candidate}`;
}

/** Content-addressed, so a stored image never changes under its card. */
export function designCandidateImageName(
  kind: DesignCandidateImageKind,
  sha256: string
): string {
  return `${kind}-${sha256.slice(0, 16)}`;
}

export const DESIGN_CANDIDATE_IMAGE_NAME = /^(frame|render)-[0-9a-f]{16}$/u;

export function designCandidateBlobPath(
  requestId: string,
  candidate: string,
  imageName: string
): string {
  return `design-loop/${requestId}/${candidate}/${imageName}.png`;
}

export const DESIGN_CANDIDATE_IMAGE_ROUTE = '/api/ovie/design-candidates/';

export function designCandidateImagePath(
  requestId: string,
  candidate: string,
  imageName: string
): string {
  const route = DESIGN_CANDIDATE_IMAGE_ROUTE;
  return `${route}${requestId}/${candidate}/${imageName}`;
}

/** True for the pathname of a stored candidate frame (not the render). */
export function isDesignCandidateFrame(ref: string): boolean {
  let pathname = ref;
  try {
    pathname = new URL(ref, 'https://jov.ie').pathname;
  } catch {
    return false;
  }
  const name = pathname.slice(pathname.lastIndexOf('/') + 1);
  return (
    pathname.startsWith(DESIGN_CANDIDATE_IMAGE_ROUTE) &&
    DESIGN_CANDIDATE_IMAGE_NAME.test(name) &&
    name.startsWith('frame')
  );
}

/**
 * The Ovie card for a candidate. Taste, so silence never locks a frame: it
 * rejects at the deadline and the surface stays in the redesign queue.
 * `evidence` is the frame first, then the production render.
 */
export function designCandidateCardInput(
  submission: DesignCandidateSubmission,
  evidence: readonly string[]
): z.input<typeof summerCardInputSchema> {
  const why = WHY_LABELS[submission.why];
  return {
    idempotencyKey: designCandidateIdempotencyKey(
      submission.requestId,
      submission.candidate
    ),
    kind: 'taste',
    product: 'jov',
    title: `Lock this ${submission.surface} redesign?`,
    body: [
      `Candidate ${submission.candidate} for ${submission.surface}.`,
      'The new Pen frame first, then the page as it ships today.',
    ].join(' '),
    recommendation: 'Yes locks this frame as the target; Codex then builds it.',
    defaultIfSilent: 'Not locked. The surface stays in the redesign queue.',
    preflightReceiptId: null,
    evidence: [...evidence],
    facts: [
      `Why now: ${submission.surface} ${why}.`,
      'Yes locks the frame. No sends it back for another draw.',
    ],
    defaultDecision: 'reject',
  };
}
