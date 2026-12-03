/**
 * Home presentation join: when the revenue cone only knows checkout is
 * unmeasured, but production Golden Path already names claim as the live
 * stranger bottleneck (JOV-11623), lead Home with that cert surface instead
 * of a measurement apology.
 */

import { APP_ROUTES } from '@/constants/routes';
import type { FunnelView } from '@/lib/analytics/funnel-view';
import type { CompanyBlocker } from './company-blocker';

export const PROD_CERT_CLAIM_ISSUE = 'JOV-11623' as const;

const CLAIM_NEXT_ACTION = `Fix the claim Golden Path surface tracked on ${PROD_CERT_CLAIM_ISSUE}, then rerun production certification. See Certifications.`;

/**
 * Rewrite an unproven checkout cone blocker into the live prod-cert claim
 * bottleneck when that surface is failed or blocked.
 */
export function joinHomeBlockerWithProdCert(
  blocker: CompanyBlocker | null,
  prodCert: Pick<FunnelView, 'bottleneckId' | 'stages'> | null | undefined
): CompanyBlocker | null {
  if (!blocker || !prodCert) return blocker;
  if (blocker.kind !== 'certification') return blocker;
  if (blocker.step !== 'checkout_payment_entitlement') return blocker;
  // Proven checkout red stays checkout; only the unmeasured/stale case yields.
  if (blocker.tone !== 'warn') return blocker;
  if (prodCert.bottleneckId !== 'claim') return blocker;

  const claim = prodCert.stages.find(stage => stage.id === 'claim');
  if (!claim || (claim.status !== 'failed' && claim.status !== 'blocked')) {
    return blocker;
  }

  const detail = claim.detail?.trim();
  const evidenceHref =
    claim.evidenceUrl && /^https?:\/\//i.test(claim.evidenceUrl)
      ? claim.evidenceUrl
      : APP_ROUTES.ADMIN_CERTIFICATIONS;

  return {
    ...blocker,
    id: 'certification:onboarding_auth_claim',
    step: 'onboarding_auth_claim',
    tone: 'bad',
    text: detail
      ? `Production claim certification is ${claim.status}: ${detail} Work ${PROD_CERT_CLAIM_ISSUE} on Certifications.`
      : `Production claim is the live stranger bottleneck (${PROD_CERT_CLAIM_ISSUE}). See Certifications.`,
    nextAction: CLAIM_NEXT_ACTION,
    detailsHref: evidenceHref,
  };
}
