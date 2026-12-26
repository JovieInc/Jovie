import { Button } from '@jovie/ui';
import { CircleCheck, Clock, XCircle } from 'lucide-react';
import Link from 'next/link';

import { ContentSectionHeader } from '@/components/molecules/ContentSectionHeader';
import { ContentSurfaceCard } from '@/components/molecules/ContentSurfaceCard';
import { UpgradeButton } from '@/components/molecules/UpgradeButton';
import { StandaloneProductPage } from '@/components/organisms/StandaloneProductPage';
import { APP_ROUTES } from '@/constants/routes';

const messages = {
  expired: {
    title: 'Checkout expired',
    subtitle: 'You weren’t charged for this checkout.',
    Icon: XCircle,
  },
  paid: {
    title: 'Payment received',
    subtitle: 'You can check your plan in billing.',
    Icon: CircleCheck,
  },
  unknown: {
    title: 'Checkout status',
    subtitle:
      'We can’t confirm your payment yet. Check billing before trying again.',
    Icon: Clock,
  },
};

export function CheckoutExitView({
  status,
}: {
  readonly status: keyof typeof messages;
}) {
  const { title, subtitle, Icon } = messages[status];
  return (
    <StandaloneProductPage width='sm' centered>
      <ContentSurfaceCard className='overflow-hidden'>
        <ContentSectionHeader
          density='compact'
          title={title}
          subtitle={subtitle}
        />

        <div className='space-y-5 px-5 py-5 text-center sm:px-6'>
          <div className='mx-auto flex h-14 w-14 items-center justify-center rounded-full border border-subtle bg-surface-1'>
            <Icon className='h-7 w-7 text-secondary-token' />
          </div>

          <div className='flex flex-col gap-2 sm:flex-row'>
            {status === 'expired' ? (
              <UpgradeButton
                className='w-full sm:flex-1 [&_button]:w-full'
                size='lg'
              >
                Try again
              </UpgradeButton>
            ) : (
              <Button asChild size='lg' className='flex-1'>
                <Link href={APP_ROUTES.BILLING}>Check billing</Link>
              </Button>
            )}
            <Button asChild variant='secondary' size='lg' className='flex-1'>
              <Link href={APP_ROUTES.DASHBOARD}>Back to dashboard</Link>
            </Button>
          </div>
        </div>
      </ContentSurfaceCard>
    </StandaloneProductPage>
  );
}
