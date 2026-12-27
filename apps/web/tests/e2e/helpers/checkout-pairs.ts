import { z } from 'zod';
import { isSafePreviewBaseUrl } from '../../helpers/vercel-preview';

const sizes = {
  '390x844': { width: 390, height: 844 },
  '1440x900': { width: 1440, height: 900 },
};

export function checkoutViewport(size: string | undefined) {
  if (size === undefined) return undefined;
  if (size === '390x844' || size === '1440x900') return sizes[size];
  throw new Error('Expected Checkout viewport 390x844 or 1440x900');
}

const sha = z.string().regex(/^[0-9a-f]{40}$/u);
const positiveId = z.string().regex(/^[1-9]\d*$/u);
const receipt = z.strictObject({
  schema: z.literal('jovie.staging-checkout-evidence/v1'),
  appSha: sha,
  deploymentId: z.string().regex(/^dpl_[A-Za-z0-9]+$/u),
  origin: z
    .string()
    .refine(
      origin =>
        isSafePreviewBaseUrl(origin) &&
        !origin.includes('-git-') &&
        new URL(origin).origin === origin
    ),
  harnessSha: sha,
  track: z.enum(['paid', 'controls']),
  runId: positiveId,
  producerIntegrity: z.literal('success'),
});

const viewport = z.strictObject({ width: z.int(), height: z.int() });
const journey = z.strictObject({
  receipt,
  runAttempt: positiveId,
  round: z.int(),
  journeyId: z.uuid().toLowerCase(),
  stripeMode: z.literal('test'),
  retryIndex: z.literal(0),
  status: z.literal('passed'),
  reset: z.literal('passed'),
  home: viewport,
  checkout: viewport,
  result: z.union([
    z.strictObject({
      freshSignIn: viewport,
      paidTasksPersisted: z.literal(true),
    }),
    z.strictObject({
      cancelTasksLocked: z.literal(true),
      declineTasksLocked: z.literal(true),
    }),
  ]),
});

export function validateCheckoutPairs(input: unknown) {
  const rows = z.array(journey).length(12).parse(input);
  const target = rows[0];
  const journeys = new Set<string>();
  const slots = new Set<string>();
  for (const [index, row] of rows.entries()) {
    const { track } = row.receipt;
    if (
      row.runAttempt !== target.runAttempt ||
      row.receipt.runId !== target.receipt.runId ||
      row.receipt.appSha !== target.receipt.appSha ||
      row.receipt.deploymentId !== target.receipt.deploymentId ||
      row.receipt.origin !== target.receipt.origin ||
      row.receipt.harnessSha !== target.receipt.harnessSha
    ) {
      throw new Error('Mixed Checkout build or run attempt');
    }
    const { width, height } = row.checkout;
    const size = `${width}x${height}`;
    checkoutViewport(size);
    const slot = `${row.round}:${track}:${size}`;
    if (
      row.round !== Math.floor(index / 4) + 1 ||
      slots.has(slot) ||
      journeys.has(row.journeyId)
    ) {
      throw new Error('Duplicate or out-of-order Checkout journey');
    }
    slots.add(slot);
    journeys.add(row.journeyId);
    const { result } = row;
    const paid = 'freshSignIn' in result;
    if (paid !== (track === 'paid')) {
      throw new Error('Wrong Checkout outcome for track');
    }
    const matches = (v: typeof row.home) =>
      v.width === width && v.height === height;
    if (!matches(row.home) || (paid && !matches(result.freshSignIn))) {
      throw new Error('Checkout viewport changed during journey');
    }
  }
  return { pairs: 3, journeys: journeys.size };
}
