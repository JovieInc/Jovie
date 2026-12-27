import '../../../styles/system-b-app.css';
import { UpgradeScreenSkeleton } from '@/components/organisms/billing/UpgradeScreenSkeleton';

export default function BillingSuccessLoading() {
  return <UpgradeScreenSkeleton variant='confirmation' />;
}
