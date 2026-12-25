'use client';

import { Button } from '@jovie/ui';
import { CheckSquare, Lock } from 'lucide-react';
import Link from 'next/link';
import { NavigationDestinationReady } from '@/components/features/dashboard/NavigationDestinationReady';
import { UpgradeButton } from '@/components/molecules/UpgradeButton';
import { PageShell } from '@/components/organisms/PageShell';
import { APP_ROUTES } from '@/constants/routes';
import { PRO_PLAN_DISPLAY_NAME } from '@/lib/config/plan-prices';
import { cn } from '@/lib/utils';

interface TasksUpgradeContentProps {
  readonly heading: string;
  readonly description: string;
  readonly secondaryLabel: string;
  readonly secondaryHref?: string;
  readonly onSecondaryClick?: () => void;
  readonly compact?: boolean;
  readonly testId?: string;
}

function TasksUpgradeContent({
  heading,
  description,
  secondaryLabel,
  secondaryHref,
  onSecondaryClick,
  compact = false,
  testId,
}: TasksUpgradeContentProps) {
  return (
    <div
      className={cn(
        'mx-auto flex w-full flex-col items-center justify-center text-center',
        compact
          ? 'py-3'
          : 'max-w-xl rounded-3xl border border-subtle bg-surface-1 px-8 py-14'
      )}
      data-testid={testId}
    >
      <div className='mb-4 flex h-11 w-11 items-center justify-center rounded-full bg-surface-0'>
        {compact ? (
          <Lock className='h-5 w-5 text-tertiary-token' aria-hidden='true' />
        ) : (
          <CheckSquare
            className='h-5 w-5 text-warning-text'
            aria-hidden='true'
          />
        )}
      </div>
      <h2 className='text-balance text-base font-semibold tracking-[-0.025em] text-primary-token'>
        {heading}
      </h2>
      <p className='mt-2 max-w-md text-app leading-normal text-secondary-token'>
        {description}
      </p>
      <div className='mt-6 flex flex-wrap items-center justify-center gap-3'>
        <UpgradeButton size='sm'>{`Upgrade to ${PRO_PLAN_DISPLAY_NAME}`}</UpgradeButton>
        {secondaryHref ? (
          <Button asChild variant='outline' size='sm'>
            <Link href={secondaryHref}>{secondaryLabel}</Link>
          </Button>
        ) : (
          <Button variant='outline' size='sm' onClick={onSecondaryClick}>
            {secondaryLabel}
          </Button>
        )}
      </div>
    </div>
  );
}

export function TasksWorkspaceUpgradeInterstitial() {
  return (
    <PageShell
      frame='none'
      contentPadding='none'
      data-testid='tasks-upgrade-interstitial'
    >
      <NavigationDestinationReady destination='tasks' />
      <section className='flex min-h-0 flex-1 items-center justify-center px-6 py-6'>
        <TasksUpgradeContent
          heading='Upgrade to access Tasks'
          description='Upgrade to manage the work for each release in one task workspace.'
          secondaryHref={APP_ROUTES.RELEASES}
          secondaryLabel='Back to Releases'
        />
      </section>
    </PageShell>
  );
}

export function ReleasePlanUpgradeInterstitial({
  releaseTitle,
}: Readonly<{ releaseTitle?: string | null }>) {
  const releaseName = releaseTitle?.trim() || 'this release';

  return (
    <div
      className='mx-auto flex max-w-2xl px-4 py-6'
      data-testid='release-plan-upgrade-interstitial'
    >
      <TasksUpgradeContent
        heading='Upgrade to Track Release Tasks'
        description={`Upgrade to track the tasks for ${releaseName} in one place.`}
        secondaryHref={APP_ROUTES.RELEASES}
        secondaryLabel='Back to Releases'
      />
    </div>
  );
}

export function CompactReleasePlanUpgradeCard({
  onDismiss,
}: Readonly<{ onDismiss: () => void }>) {
  return (
    <TasksUpgradeContent
      compact
      heading='Upgrade to Track Release Tasks'
      description='Upgrade to track the tasks for this release in one place.'
      onSecondaryClick={onDismiss}
      secondaryLabel='Maybe Later'
      testId='compact-release-plan-upgrade-card'
    />
  );
}
