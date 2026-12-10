'use client';

import { Button, Tooltip, TooltipContent, TooltipTrigger } from '@jovie/ui';
import { Lock } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef } from 'react';
import { UpgradeButton } from '@/components/molecules/UpgradeButton';
import { APP_ROUTES } from '@/constants/routes';
import { track } from '@/lib/analytics';
import { PRO_PLAN_DISPLAY_NAME } from '@/lib/config/plan-prices';

interface SettingsPlanGateLabelProps {
  readonly planName?: string;
  readonly featureContext?: string;
}

export function SettingsPlanGateLabel({
  planName = PRO_PLAN_DISPLAY_NAME,
  featureContext,
}: Readonly<SettingsPlanGateLabelProps>) {
  const hasTrackedRef = useRef(false);

  useEffect(() => {
    if (!hasTrackedRef.current && featureContext) {
      track('upgrade_nudge_shown', {
        feature: featureContext,
        plan_required: planName,
      });
      hasTrackedRef.current = true;
    }
  }, [featureContext, planName]);

  const handleUpgradeClick = () => {
    track('upgrade_nudge_clicked', {
      feature: featureContext ?? 'unknown',
      plan_required: planName,
    });
  };

  const tooltipLabel = featureContext
    ? `${featureContext} is available on ${planName}`
    : `Available on ${planName}`;

  const planLabel = (
    <span className='inline-flex gap-1.5'>
      <Lock className='h-3.5 w-3.5 shrink-0 self-center' aria-hidden='true' />
      <span className='self-center'>{planName}</span>
    </span>
  );

  const trigger = (
    <TooltipTrigger asChild>
      <Button
        type='button'
        variant='link'
        size='sm'
        asChild={planName !== PRO_PLAN_DISPLAY_NAME}
        aria-label={`Upgrade to ${planName}`}
        onClick={handleUpgradeClick}
      >
        {planName === PRO_PLAN_DISPLAY_NAME ? (
          planLabel
        ) : (
          <Link href={APP_ROUTES.PRICING}>{planLabel}</Link>
        )}
      </Button>
    </TooltipTrigger>
  );

  return (
    <Tooltip>
      {planName === PRO_PLAN_DISPLAY_NAME ? (
        <UpgradeButton asChild>{trigger}</UpgradeButton>
      ) : (
        trigger
      )}
      <TooltipContent side='top'>
        <span>{tooltipLabel}</span>
      </TooltipContent>
    </Tooltip>
  );
}
