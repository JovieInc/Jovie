'use client';

import { Button, type ButtonProps } from '@jovie/ui';
import { Slot } from '@radix-ui/react-slot';
import { Lock, Rocket } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { track } from '@/lib/analytics';
import { upgradeOfferHref } from '@/lib/billing/artist-presence-upgrade';
import { PRO_PLAN_DISPLAY_NAME } from '@/lib/config/plan-prices';
import { StateNotice } from './StateNotice';

interface UpgradeButtonProps {
  /** Say what the limit is in the approved row or bar, with Get Pro beside it. */
  readonly notice?: {
    readonly shape: 'row' | 'bar';
    readonly title: string;
    readonly detail?: string;
  };
  readonly className?: string;
  /** Compose an existing button (including tooltip triggers), retaining its label and style. */
  readonly asChild?: boolean;
  readonly children?: React.ReactNode;
  readonly variant?: 'primary' | 'secondary' | 'outline' | 'ghost';
  readonly size?: 'sm' | 'md' | 'lg';
  readonly priceId?: string; // Optional attribution only. The server reads the buyer’s price.
}

export function UpgradeButton({
  className,
  asChild = false,
  notice,
  children = `Upgrade to ${PRO_PLAN_DISPLAY_NAME}`,
  variant = 'primary',
  size = 'md',
  priceId,
}: UpgradeButtonProps) {
  const router = useRouter();
  const handleClick = (event?: React.MouseEvent<HTMLElement>) => {
    event?.stopPropagation();
    track('upgrade_button_clicked', {
      flow_type: 'offer',
      price_id: priceId ?? null,
    });
    router.push(
      upgradeOfferHref(
        globalThis.location.pathname + globalThis.location.search
      )
    );
  };
  if (notice) {
    const bar = notice.shape === 'bar';
    const upgrade = { label: 'Get Pro', onClick: () => handleClick() };
    return (
      <StateNotice
        {...notice}
        state={bar ? 'messages-out' : 'needs-pro'}
        icon={bar ? undefined : <Lock aria-hidden />}
        className={className}
        action={bar ? upgrade : undefined}
        quiet={bar ? undefined : upgrade}
      />
    );
  }
  const mappedSize: ButtonProps['size'] = size === 'md' ? 'default' : size;
  return (
    <div className={className}>
      {asChild ? (
        <Slot onClick={handleClick}>{children}</Slot>
      ) : (
        <Button
          onClick={handleClick}
          type='button'
          variant={variant}
          size={mappedSize}
          className='inline-flex items-center gap-2'
        >
          <Rocket aria-hidden className='h-4 w-4' />
          {children}
        </Button>
      )}
    </div>
  );
}
