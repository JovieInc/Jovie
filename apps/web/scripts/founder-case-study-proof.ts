/**
 * Check two private, account-bound production receipts before drafting a public
 * case study. Run with:
 * pnpm --filter @jovie/web exec tsx scripts/founder-case-study-proof.ts TIM_ID TIM.json JOVIE_ID JOVIE.json
 *
 * Use the verified account identifiers recorded as the receipt subjectIds. Keep the input files
 * outside the checkout. Only the evidence summary is safe to use as a draft
 * input. Review the underlying results before writing any public claims.
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import {
  AGENT_DOGFOOD_KINDS,
  dogfoodReceiptProvesOutcome,
  isDogfoodReceipt,
} from '@/lib/agent-os/dogfood-receipt';

const ACCOUNTS = ['Tim', 'Jovie'] as const;

export function summarizeFounderCaseStudyProof(
  receipts: readonly [unknown, unknown],
  subjectIds: readonly [string, string]
) {
  const [timId, jovieId] = subjectIds;
  if (!timId.trim() || !jovieId.trim() || timId.trim() === jovieId.trim()) {
    throw new Error('Expected two distinct account identifiers');
  }

  const runs = ACCOUNTS.map((account, index) => {
    const receipt = receipts[index];
    if (
      !isDogfoodReceipt(receipt) ||
      receipt.subjectId !== subjectIds[index] ||
      receipt.product !== 'jov' ||
      receipt.environment !== 'production' ||
      !AGENT_DOGFOOD_KINDS.some(kind => kind === receipt.kind) ||
      !dogfoodReceiptProvesOutcome(receipt) ||
      !receipt.missionObservation
    ) {
      throw new Error(
        `Missing passing production agent outcome for ${account}`
      );
    }

    return {
      account,
      commitSha: receipt.commitSha,
      deploymentId: receipt.deploymentId,
      checkedOutcomes: receipt.missionObservation.checks.length,
    };
  });

  const [tim, jovie] = runs;
  if (
    tim.commitSha !== jovie.commitSha ||
    tim.deploymentId !== jovie.deploymentId
  ) {
    throw new Error(
      'Both accounts must be checked on the same production build'
    );
  }

  return runs.map(({ account, checkedOutcomes }) => ({
    account,
    checkedOutcomes,
  }));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    const [timId, timFile, jovieId, jovieFile, ...extra] =
      process.argv.slice(2);
    if (!timId || !timFile || !jovieId || !jovieFile || extra.length)
      throw new Error('Expected two account identifiers and receipt files');
    const receipts: [unknown, unknown] = [
      JSON.parse(readFileSync(timFile, 'utf8')),
      JSON.parse(readFileSync(jovieFile, 'utf8')),
    ];
    const summary = summarizeFounderCaseStudyProof(receipts, [timId, jovieId]);
    console.log(JSON.stringify(summary, null, 2));
  } catch {
    // File paths and parser diagnostics can contain private account data.
    console.error(
      'Expected passing Tim and Jovie production agent receipts from the same build, in that order.'
    );
    process.exitCode = 1;
  }
}
