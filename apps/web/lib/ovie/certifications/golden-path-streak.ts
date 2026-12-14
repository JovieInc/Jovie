import { z } from 'zod';
import { certificationVerdict } from '../../../../../scripts/lib/prod-cert.mjs';
import { isCompleteCertificate } from '../../../../../scripts/lib/prod-cert-evidence.mjs';
import type { ProdGoldenPathReceipt } from './prod-golden-path-ledger';

const run = z.string().regex(/^[1-9]\d{0,18}:[1-9]\d{0,8}$/u);
const ring = z.object({
  lastRed: run.nullable(),
  greens: z.array(run),
});
export const streakSchema = z.object({ staging: ring, production: ring });
export type GoldenPathStreaks = z.infer<typeof streakSchema>;
export const stagingWalkSchema = z
  .object({
    run,
    sha: z.string().regex(/^[a-f0-9]{40}$/u),
    state: z.enum(['passed', 'failed', 'unavailable']),
  })
  .strict();
export type StagingWalk = z.infer<typeof stagingWalkSchema>;

const required = 3;
export function goldenPathQualification(streaks?: GoldenPathStreaks) {
  const staging = streaks?.staging.greens.length ?? 0;
  const production = streaks?.production.greens.length ?? 0;
  return {
    required,
    staging,
    production,
    certified: staging >= required && production >= required,
  };
}

function compare(a: string, b: string) {
  const [idA, attemptA] = a.split(':');
  const [idB, attemptB] = b.split(':');
  return (
    Number(BigInt(idA) - BigInt(idB)) || Number(attemptA) - Number(attemptB)
  );
}

export function recordWalk(
  current: GoldenPathStreaks | undefined,
  target: keyof GoldenPathStreaks,
  key: string,
  passed: boolean
): GoldenPathStreaks {
  const streaks = current ?? {
    staging: { lastRed: null, greens: [] },
    production: { lastRed: null, greens: [] },
  };
  const { lastRed, greens } = streaks[target];
  if (lastRed && compare(key, lastRed) <= 0) return streaks;
  return {
    ...streaks,
    [target]: passed
      ? { lastRed, greens: [...new Set([...greens, key])].sort(compare) }
      : { lastRed: key, greens: greens.filter(id => compare(id, key) > 0) },
  };
}

export function recordProductionWalk(
  current: GoldenPathStreaks | undefined,
  receipts: readonly ProdGoldenPathReceipt[]
) {
  const first = receipts[0];
  const match = first?.runUrl?.match(
    /^https:\/\/github\.com\/jovieinc\/jovie\/actions\/runs\/([1-9]\d{0,18})(?:\/attempts\/([1-9]\d{0,8}))?$/iu
  );
  if (!match || receipts.every(receipt => receipt.carriedFrom)) return current;
  const passed =
    receipts.every(
      receipt =>
        receipt.runUrl === first.runUrl &&
        receipt.sha === first.sha &&
        receipt.status === 'passed'
    ) &&
    isCompleteCertificate(
      certificationVerdict([...receipts], { servedSha: first.sha })
    );
  return recordWalk(
    current,
    'production',
    `${match[1]}:${match[2] ?? 1}`,
    passed
  );
}
