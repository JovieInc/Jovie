'use client';

import { type ReactNode, useRef, useState, useSyncExternalStore } from 'react';
import { DrawerButton, DrawerSurfaceCard } from '@/components/molecules/drawer';
import { UpgradeButton } from '@/components/molecules/UpgradeButton';
import { type ClaimId, claim, requireClaim } from '@/lib/billing/offer/claims';
import { OFFER } from '@/lib/billing/offer/offer';
import { priceLockDisclosure } from '@/lib/billing/price-lock-view';
import type { BooleanEntitlement } from '@/lib/entitlements/registry';
import { usePricingOptionsQuery } from '@/lib/queries/usePricingOptionsQuery';

type Availability =
  | {
      readonly reason: 'upgrade_needed';
      readonly buttonLabel?: string;
      readonly benefit: string;
      readonly usageClaim?: ClaimId;
    }
  | {
      readonly reason:
        | 'setup_needed'
        | 'unavailable'
        | 'allowance_exhausted'
        | 'approval_needed';
      readonly detail: string;
    };

interface ContextualUpgradePromptProps {
  readonly capability: BooleanEntitlement;
  readonly label: string;
  readonly work: { readonly preview: ReactNode } | { readonly empty: string };
  readonly availability: Availability;
  readonly continuation: {
    readonly label: string;
    readonly detail: string;
  };
  readonly icon?: ReactNode;
  readonly className?: string;
}

const subscribe = () => () => {};
const getServerSnapshot = () => false;

function ContextualOffer({
  capability,
  availability,
  children,
}: Pick<ContextualUpgradePromptProps, 'capability'> & {
  readonly availability: Extract<Availability, { reason: 'upgrade_needed' }>;
  readonly children: ReactNode;
}) {
  const planName = OFFER.plans.pro.displayName;
  const { data } = usePricingOptionsQuery();
  const lock = data?.priceLock;
  const priceCopy = lock?.month
    ? priceLockDisclosure(lock.month)
    : data
      ? requireClaim('price.pro')
      : null;
  const usage = availability.usageClaim ? claim(availability.usageClaim) : null;

  return (
    <>
      <p className='mt-0.5 text-pretty text-2xs leading-snug text-secondary-token tabular-nums'>
        <span className='tabular-nums'>
          {priceCopy ?? 'Review your subscription price before paying.'}
        </span>
        {priceCopy && <> {claim('billing.renewal')}</>}
      </p>
      {usage && (
        <p className='mt-0.5 text-pretty text-2xs leading-snug text-secondary-token tabular-nums'>
          {usage}
        </p>
      )}
      <div className='mt-1.5 flex flex-wrap items-start gap-2'>
        <UpgradeButton
          variant='secondary'
          size='sm'
          className='w-fit'
          context={{ capability, reason: availability.reason }}
        >
          {availability.buttonLabel ?? `Upgrade to ${planName}`}
        </UpgradeButton>
        {children}
      </div>
    </>
  );
}

export function ContextualUpgradePrompt({
  capability,
  label,
  work,
  availability,
  continuation,
  icon,
  className,
}: ContextualUpgradePromptProps) {
  const storageKey = `contextual-upgrade-dismissed:${capability}`;
  const previouslyDismissed = useSyncExternalStore(
    subscribe,
    () => {
      try {
        return globalThis.sessionStorage.getItem(storageKey) === '1';
      } catch {
        return false;
      }
    },
    getServerSnapshot
  );
  const [dismissedHere, setDismissedHere] = useState(false);
  const confirmationRef = useRef<HTMLParagraphElement>(null);

  if (dismissedHere) {
    return (
      <p
        ref={confirmationRef}
        tabIndex={-1}
        className='sr-only focus:not-sr-only focus:px-4 focus:py-3'
      >
        {continuation.detail}
      </p>
    );
  }
  if (previouslyDismissed) return null;

  const continueButton = (
    <DrawerButton
      tone='ghost'
      size='sm'
      className='w-fit'
      onClick={() => {
        try {
          globalThis.sessionStorage.setItem(storageKey, '1');
        } catch {}
        setDismissedHere(true);
        requestAnimationFrame(() => confirmationRef.current?.focus());
      }}
    >
      {continuation.label}
    </DrawerButton>
  );

  return (
    <DrawerSurfaceCard
      as='aside'
      variant='card'
      intent='transient'
      className={className}
      aria-label={label}
    >
      <div className='flex items-start gap-3 px-4 py-3'>
        {icon}
        <div className='min-w-0 flex-1'>
          <p className='text-pretty text-app font-caption text-primary-token tabular-nums'>
            {'preview' in work ? work.preview : work.empty}
          </p>
          <p className='mt-0.5 text-pretty text-2xs leading-snug text-secondary-token'>
            {availability.reason === 'upgrade_needed'
              ? availability.benefit
              : availability.detail}
          </p>
          <p className='mt-0.5 text-pretty text-2xs leading-snug text-secondary-token'>
            {continuation.detail}
          </p>
          {availability.reason === 'upgrade_needed' ? (
            <ContextualOffer
              capability={capability}
              availability={availability}
            >
              {continueButton}
            </ContextualOffer>
          ) : (
            <div className='mt-1.5'>{continueButton}</div>
          )}
        </div>
      </div>
    </DrawerSurfaceCard>
  );
}
