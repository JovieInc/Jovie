import '../../../styles/system-b-app.css';
import { getDashboardData } from '@/app/app/(shell)/dashboard/actions';
import {
  getProofCodeAction,
  sendProofAction,
} from '@/app/claim/status/actions';
import { ClaimStatusScreen } from '@/app/claim/status/ClaimStatusScreen';
import { claimView } from '@/app/claim/status/claim-status';
import { UpgradeProfilePreview } from '@/components/organisms/billing/UpgradeProfilePreview';
import { hasSubscriberExport } from '@/lib/billing/offer/has-export.server';
import { resolveUpgradeNextStep } from '@/lib/billing/upgrade-preview';
import { loadUpgradePreview } from '@/lib/billing/upgrade-preview.server';
import { artistProofStage } from '@/lib/claim/artist-proof';
import { readClaimVerification } from '@/lib/claim/claim-verification';
import { CheckoutSuccessClient } from './CheckoutSuccessClient';

async function loadBuyerPreview() {
  try {
    const { selectedProfile } = await getDashboardData();
    const preview = await loadUpgradePreview(selectedProfile);
    const record = readClaimVerification(selectedProfile?.settings);
    const stage = artistProofStage(record);
    const handle = selectedProfile?.username;
    const proof =
      selectedProfile &&
      handle &&
      stage &&
      record?.status === 'pending_verification'
        ? {
            stage,
            record,
            handle,
            profileId: selectedProfile.id,
          }
        : null;
    const hasEmails =
      selectedProfile?.isPublic && !selectedProfile.isVerified && !proof
        ? await hasSubscriberExport(selectedProfile.id)
        : false;
    return { preview, proof, hasEmails };
  } catch {
    // The confirmation never waits on the preview.
    return { preview: null, proof: null, hasEmails: false };
  }
}

/**
 * The screen after paying (JOV-17982). Payment state is confirmed on the
 * client against the checkout session; the server only adds the buyer's own
 * page and the most useful next step for it.
 */
export default async function CheckoutSuccessPage() {
  const { preview, proof, hasEmails } = await loadBuyerPreview();
  const now = new Date();
  return (
    <CheckoutSuccessClient
      hasEmails={hasEmails}
      claimStage={proof?.stage ?? null}
      claimScreen={
        proof ? (
          <ClaimStatusScreen
            proof={claimView(proof, now)}
            now={now}
            error={null}
            paidCheckout
            getCodeAction={getProofCodeAction}
            sendProofAction={sendProofAction}
            preview={
              preview ? <UpgradeProfilePreview preview={preview} /> : null
            }
          />
        ) : null
      }
      preview={preview}
      nextStep={resolveUpgradeNextStep(preview, Date.now())}
    />
  );
}
