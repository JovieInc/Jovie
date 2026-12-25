import type {
  M2RevenuePathReceipt,
  M2RevenuePathStepName,
} from '@/lib/canaries/m2-revenue-path';
import type { ConeEvidence, ConeRequirementId } from './eligibility';
import { LIVE_MAX_AGE_MS } from './eligibility-cache';

const M2_STEP_REQUIREMENTS: Record<M2RevenuePathStepName, ConeRequirementId> = {
  signed_out: 'entry',
  claim: 'claim',
  pro_checkout_199: 'offer_checkout',
  activation: 'activation',
};

/** One receipt per signup step from a live run of the revenue-path canary. */
export async function revenuePathEvidence(
  runCanary: () => Promise<M2RevenuePathReceipt>
): Promise<ConeEvidence[]> {
  try {
    const receipt = await runCanary();
    return (Object.keys(M2_STEP_REQUIREMENTS) as M2RevenuePathStepName[]).map(
      name => {
        const step = receipt.steps.find(item => item.name === name);
        const base = {
          maxAgeMs: LIVE_MAX_AGE_MS,
          ref: null,
          requirement: M2_STEP_REQUIREMENTS[name],
          source: `m2-revenue-path:live#${name}`,
        };
        if (!step) {
          return {
            ...base,
            detail: 'The canary did not run this step.',
            observedAt: null,
            status: 'unknown' as const,
          };
        }
        // No answer from the app is not a failed check: it stays "not green",
        // but nobody is held for good because one probe was slow or challenged.
        if (!step.ok && (step.unanswered || step.edgeBlock)) {
          return {
            ...base,
            detail: 'The canary got no answer from the app for this step.',
            observedAt: step.finishedAt,
            status: 'unknown' as const,
          };
        }
        return {
          ...base,
          detail: step.ok ? 'Step passed.' : 'Step failed.',
          observedAt: step.finishedAt,
          status: step.ok ? ('green' as const) : ('red' as const),
        };
      }
    );
  } catch {
    // The raw error can carry tokens or PII, so the receipt never repeats it.
    return Object.entries(M2_STEP_REQUIREMENTS).map(([name, requirement]) => ({
      detail: 'Live revenue-path probe could not run: upstream error',
      maxAgeMs: LIVE_MAX_AGE_MS,
      observedAt: null,
      ref: null,
      requirement,
      source: `m2-revenue-path:live#${name}`,
      status: 'unknown' as const,
    }));
  }
}
