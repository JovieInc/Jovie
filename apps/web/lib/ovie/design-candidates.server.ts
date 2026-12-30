import 'server-only';

import { createHash } from 'node:crypto';
import { put } from '@vercel/blob';
import { getBlobWithRetry } from '@/lib/blob/get-with-retry';
import { privateBlobOptions } from '@/lib/blob/private-store';

import {
  DESIGN_CANDIDATE_MAX_IMAGE_BYTES,
  DESIGN_CANDIDATE_STATUS_SCHEMA,
  type DesignCandidateImageKind,
  type DesignCandidateSubmission,
  designCandidateBlobPath,
  designCandidateCardInput,
  designCandidateIdempotencyKey,
  designCandidateImageName,
  designCandidateImagePath,
} from './design-candidates';
import { summerCardId } from './summer-card-digest';
import { fileSummerCard } from './summer-card-filing.server';
import { summerCardInputSchema } from './summer-cards';
import { getSummerCard } from './summer-cards.server';

const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

export class DesignCandidateError extends Error {
  constructor(
    readonly code: string,
    readonly status: number
  ) {
    super(code);
  }
}

function decodePng(base64: string, kind: DesignCandidateImageKind): Buffer {
  const bytes = Buffer.from(base64, 'base64');
  if (bytes.length > DESIGN_CANDIDATE_MAX_IMAGE_BYTES) {
    throw new DesignCandidateError(`${kind}_too_large`, 413);
  }
  if (!bytes.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new DesignCandidateError(`${kind}_not_png`, 400);
  }
  return bytes;
}

async function storeImage(
  submission: DesignCandidateSubmission,
  kind: DesignCandidateImageKind,
  bytes: Buffer,
  options: Awaited<ReturnType<typeof privateBlobOptions>>
): Promise<string> {
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const name = designCandidateImageName(kind, sha256);
  await put(
    designCandidateBlobPath(submission.requestId, submission.candidate, name),
    bytes,
    {
      // Pen frames are private designs: never a public URL.
      ...options,
      contentType: 'image/png',
      addRandomSuffix: false,
      // Content-addressed: an overwrite writes the same bytes.
      allowOverwrite: true,
    }
  );
  return designCandidateImagePath(
    submission.requestId,
    submission.candidate,
    name
  );
}

export type DesignCandidateFiled = {
  readonly outcome: 'created' | 'replayed';
  readonly cardId: string;
  readonly evidence: readonly string[];
};

/**
 * Store the candidate's images privately and file its Ovie card. The same
 * candidate submitted again replays; different images for the same
 * candidate conflict, because Tim may already be looking at the first ones.
 */
export async function fileDesignCandidate(
  submission: DesignCandidateSubmission,
  origin: string
): Promise<DesignCandidateFiled> {
  const frame = decodePng(submission.frame, 'frame');
  const render = submission.render
    ? decodePng(submission.render, 'render')
    : null;
  const options = await privateBlobOptions();
  const paths = [await storeImage(submission, 'frame', frame, options)];
  if (render)
    paths.push(await storeImage(submission, 'render', render, options));
  // Card evidence is https only; a local http origin files no image links.
  const evidence = origin.startsWith('https://')
    ? paths.map(path => `${origin}${path}`)
    : [];
  // Parsed so a long surface or new card limit fails here, not in Ovie.
  const input = summerCardInputSchema.parse(
    designCandidateCardInput(submission, evidence)
  );
  const result = await fileSummerCard(input);
  if (result.outcome === 'conflict') {
    throw new DesignCandidateError('candidate_conflict', 409);
  }
  return {
    outcome: result.outcome === 'replayed' ? 'replayed' : 'created',
    cardId: result.card.id,
    evidence,
  };
}

/** Where Tim's answer stands; the driver writes the lock from `locked`. */
export async function readDesignCandidateStatus(
  requestId: string,
  candidate: string
) {
  const cardId = summerCardId(
    designCandidateIdempotencyKey(requestId, candidate)
  );
  const card = await getSummerCard(cardId);
  if (!card) return null;
  return {
    schema: DESIGN_CANDIDATE_STATUS_SCHEMA,
    requestId,
    candidate,
    cardId,
    status: card.status,
    locked: card.status === 'approved' && card.resolution === 'founder',
    decidedAt: card.decidedAt,
    resolution: card.resolution,
    notes: card.comment,
  } as const;
}

/** The stored PNG for the image route, or null when it does not exist. */
export async function readDesignCandidateImage(
  requestId: string,
  candidate: string,
  imageName: string
) {
  const blob = await getBlobWithRetry(
    designCandidateBlobPath(requestId, candidate, imageName),
    { ...(await privateBlobOptions()), useCache: false },
    'design-candidates.image'
  );
  return blob && blob.statusCode === 200 && blob.stream ? blob : null;
}
