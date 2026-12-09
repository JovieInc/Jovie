'use client';

import { LoadingSkeleton } from '@jovie/ui';
import { Icon } from '@/components/atoms/Icon';
import { ContextualUpgradePrompt } from '@/components/molecules/ContextualUpgradePrompt';
import { DrawerButton, DrawerSurfaceCard } from '@/components/molecules/drawer';
import { LINEAR_SURFACE } from '@/features/dashboard/tokens';
import { PRO_PLAN_DISPLAY_NAME } from '@/lib/config/plan-prices';
import { ENTITLEMENT_REGISTRY } from '@/lib/entitlements/registry';
import { usePlanGate } from '@/lib/queries/usePlanGate';
import { cn } from '@/lib/utils';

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
      /** Unreleased mode: encourage upgrading for pre-release pages */
      readonly mode: 'unreleased';
      readonly unreleasedCount: number;
      readonly upcomingReleaseTitle?: string;
    }
);

function SmartLinkGateIcon() {
  return (
    <div className='flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/8'>
      <Icon
        name='Sparkles'
        className='h-4 w-4 text-tertiary-token'
        aria-hidden='true'
      />
    </div>
  );
}

const CAPABILITY = 'canAccessFutureReleases';

function UnreleasedSmartLinkPrompt({
  className,
  unreleasedCount,
  upcomingReleaseTitle,
}: Extract<SmartLinkGateBannerProps, { mode: 'unreleased' }>) {
  const {
    plan,
    isLoading,
    isError,
    isPro,
    nudgeState,
    canAccessFutureReleases,
  } = usePlanGate();

  if (
    (plan !== null && plan !== 'free') ||
    isError ||
    isPro ||
    canAccessFutureReleases ||
    !ENTITLEMENT_REGISTRY.pro.booleans[CAPABILITY] ||
    unreleasedCount <= 0
  ) {
    return null;
  }

  if (isLoading) {
    return (
      <LoadingSkeleton
        height='h-56 sm:h-40'
        label='Checking Subscription Availability'
      />
    );
  }

  if (
    plan !== 'free' ||
    (nudgeState !== 'never_trialed' &&
      nudgeState !== 'recently_lapsed' &&
      nudgeState !== 'stale_lapsed')
  ) {
    return null;
  }

  const releaseLabel = unreleasedCount === 1 ? 'release' : 'releases';
  const countLabel = `${unreleasedCount} upcoming ${releaseLabel}`;
  const buttonLabel =
    nudgeState === 'recently_lapsed'
      ? `Reclaim ${PRO_PLAN_DISPLAY_NAME}`
      : nudgeState === 'stale_lapsed'
        ? `Get ${PRO_PLAN_DISPLAY_NAME}`
        : undefined;

  return (
    <ContextualUpgradePrompt
      capability={CAPABILITY}
      label='Smart Link Upgrade Prompt'
      work={{
        preview: (
          <>
            {buttonLabel ? countLabel : `You have ${countLabel}`}
            {upcomingReleaseTitle && (
              <span className='block break-words'>{upcomingReleaseTitle}</span>
            )}
          </>
        ),
      }}
      availability={{
        reason: 'upgrade_needed',
        buttonLabel,
        benefit: 'Share a countdown page so fans know when your music is out.',
      }}
      continuation={{
        label: 'Continue With Free',
        detail: 'Your released smart links stay live.',
      }}
      className={className}
      icon={<SmartLinkGateIcon />}
    />
  );
}

export function SmartLinkGateBanner(props: SmartLinkGateBannerProps) {
  const className = cn(LINEAR_SURFACE.bannerCard, props.className);
  if (props.mode === 'unreleased') {
    return <UnreleasedSmartLinkPrompt {...props} className={className} />;
  }

  return (
    <DrawerSurfaceCard
      as='aside'
      variant='card'
      className={className}
      aria-label='Smart Link Limit Notice'
    >
      <div className='flex items-start gap-3 px-4 py-3'>
        <SmartLinkGateIcon />
        <div className='min-w-0 flex-1'>
          <p className='text-pretty text-app font-caption text-primary-token tabular-nums'>
            You have {props.releasedCount} smart links
          </p>
          <p className='mt-0.5 text-pretty text-2xs leading-snug text-secondary-token tabular-nums'>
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
