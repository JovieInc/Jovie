import CheckoutCancelAnalytics from './CheckoutCancelAnalytics';
import { CheckoutExitView } from './CheckoutExitView';
import { checkoutExit } from './status';

export default async function CheckoutCancelPage({
  searchParams,
}: {
  searchParams: Promise<{ attempt?: string | string[] }>;
}) {
  const { attempt } = await searchParams;
  const status = await checkoutExit(
    typeof attempt === 'string' ? attempt : undefined
  );
  return (
    <>
      {status === 'expired' && <CheckoutCancelAnalytics />}
      <CheckoutExitView status={status} />
    </>
  );
}
