import '../../../styles/system-b-app.css';
import { getDashboardData } from '@/app/app/(shell)/dashboard/actions';
import {
  resolveUpgradeNextStep,
  type UpgradePreview,
} from '@/lib/billing/upgrade-preview';
import { loadUpgradePreview } from '@/lib/billing/upgrade-preview.server';
import { CheckoutSuccessClient } from './CheckoutSuccessClient';

async function loadBuyerPreview(): Promise<UpgradePreview | null> {
  try {
    const { selectedProfile } = await getDashboardData();
    return await loadUpgradePreview(selectedProfile);
  } catch {
    // The confirmation never waits on the preview.
    return null;
  }
}

/**
 * The screen after paying (JOV-17982). Payment state is confirmed on the
 * client against the checkout session; the server only adds the buyer's own
 * page and the most useful next step for it.
 */
export default async function CheckoutSuccessPage() {
  const preview = await loadBuyerPreview();
  return (
    <CheckoutSuccessClient
      preview={preview}
      nextStep={resolveUpgradeNextStep(preview, Date.now())}
    />
  );
}
