import { Button } from '@jovie/ui';
import { XCircle } from 'lucide-react';
import Link from 'next/link';
import { ContentSectionHeader } from '@/components/molecules/ContentSectionHeader';
import { ContentSurfaceCard } from '@/components/molecules/ContentSurfaceCard';
import { UpgradeButton } from '@/components/molecules/UpgradeButton';
import { StandaloneProductPage } from '@/components/organisms/StandaloneProductPage';
import { APP_ROUTES } from '@/constants/routes';
import { readCheckoutCancelStatus } from '@/lib/stripe/checkout-cancel-status.server';
import { CheckoutCancelAnalytics } from './CheckoutCancelAnalytics';

const STATUS_COPY = {
  unpaid: {
    title: 'Checkout cancelled',
    subtitle: 'You weren’t charged.',
  },
  paid: {
    title: 'Payment received',
    subtitle: 'Check your billing settings for your payment.',
  },
  unknown: {
    title: 'Checkout status',
    subtitle: 'We can’t tell if you were charged yet.',
  },
} as const;

export default async function CheckoutCancelPage({
  searchParams,
}: {
  readonly searchParams: Promise<{ attempt?: string | string[] }>;
}) {
  const { attempt } = await searchParams;
  const status = await readCheckoutCancelStatus(attempt);
  const copy = STATUS_COPY[status];

  return (
    <StandaloneProductPage width='sm' centered>
      <CheckoutCancelAnalytics />
      <ContentSurfaceCard className='overflow-hidden'>
        <ContentSectionHeader
          density='compact'
          title={copy.title}
          subtitle={copy.subtitle}
        />

        <div className='space-y-5 px-5 py-5 text-center sm:px-6'>
          {status === 'unpaid' ? (
            <div className='mx-auto flex h-14 w-14 items-center justify-center rounded-full border border-[color-mix(in_oklab,var(--linear-warning)_32%,var(--app-shell-frame-seam))] bg-[color-mix(in_oklab,var(--linear-warning)_10%,var(--app-shell-content-surface))]'>
              <XCircle className='h-7 w-7 text-(--linear-warning)' />
            </div>
          ) : null}

          {status === 'unpaid' ? (
            <p className='text-pretty text-app leading-5 text-secondary-token'>
              You can come back at any time and restart checkout when you’re
              ready.
            </p>
          ) : null}

          <div className='flex flex-col gap-2 sm:flex-row'>
            {status === 'unpaid' ? (
              <UpgradeButton
                className='w-full sm:flex-1 [&_button]:w-full'
                size='lg'
              >
                Try again
              </UpgradeButton>
            ) : null}
            <Button asChild variant='secondary' size='lg' className='flex-1'>
              <Link href={APP_ROUTES.DASHBOARD}>Back to dashboard</Link>
            </Button>
          </div>
        </div>
      </ContentSurfaceCard>
    </StandaloneProductPage>
  );
}
