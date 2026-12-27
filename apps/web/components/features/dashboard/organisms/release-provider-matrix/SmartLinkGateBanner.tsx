'use client';

import { Icon } from '@/components/atoms/Icon';
import { DrawerButton, DrawerSurfaceCard } from '@/components/molecules/drawer';
import { UpgradeButton } from '@/components/molecules/UpgradeButton';
import { LINEAR_SURFACE } from '@/features/dashboard/tokens';
import { UPGRADE_OFFER_LINES } from '@/lib/billing/offer/paywall';
import { cn } from '@/lib/utils';

// Free release pages already open before release day, so the row offers what
// Pro really adds to them, in the words the offer page uses.
const RELEASE_TAPS = UPGRADE_OFFER_LINES.find(line => line.id === 'taps')!;

type SmartLinkGateBannerProps = {
  readonly className?: string;
} & (
  | {
      /** Soft-cap mode: all links work, but prompt to request higher limit */
      readonly mode: 'soft-cap';
      readonly releasedCount: number;
      readonly softCap: number;
    }
  | {
      /** Unreleased mode: offer first-week reporting */
      readonly mode: 'unreleased';
      readonly unreleasedCount: number;
    }
);

export function SmartLinkGateBanner(props: SmartLinkGateBannerProps) {
  const { className } = props;
  if (props.mode === 'unreleased') {
    return (
      <UpgradeButton
        className={className}
        notice={{
          shape: 'row',
          title: RELEASE_TAPS.title,
          detail: RELEASE_TAPS.detail,
        }}
      />
    );
  }

  return (
    <DrawerSurfaceCard
      as='aside'
      variant='card'
      className={cn(LINEAR_SURFACE.bannerCard, className)}
      aria-label='Smart Link Limit Notice'
    >
      <div className='flex items-start gap-3 px-4 py-3'>
        <div className='flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/8'>
          <Icon
            name='Sparkles'
            className='h-4 w-4 text-tertiary-token'
            aria-hidden='true'
          />
        </div>
        <div className='min-w-0 flex-1'>
          <p className='text-app font-caption text-primary-token'>
            You have {props.releasedCount} smart links
          </p>
          <p className='mt-0.5 text-pretty text-2xs leading-[1.35] text-secondary-token'>
            Need more than {props.softCap}? Request a higher limit.
          </p>
          <DrawerButton asChild tone='ghost' size='sm' className='mt-1.5 w-fit'>
            <a href='mailto:support@jov.ie?subject=Smart%20link%20limit%20increase%20request'>
              Email support
            </a>
          </DrawerButton>
        </div>
      </div>
    </DrawerSurfaceCard>
  );
}
