'use client';

import { useEffect } from 'react';
import { WAITLIST_FRONT_DOOR_CONTEXT } from '@/data/homepageFrontDoorCta';
import { AuthLayout } from '@/features/auth';
import { track } from '@/lib/analytics';
import {
  PRODUCTION_WAITLIST_CANARY_RUN_HEADER,
  PRODUCTION_WAITLIST_CANARY_STORAGE_KEY,
} from '@/lib/canaries/production-waitlist-client';
import { ONBOARDING_FUNNEL_EVENTS } from '@/lib/onboarding/funnel-events';
import type { GoldenPathAdmissionReason } from '@/lib/waitlist/golden-path-admission';
import {
  isHeldOutcome,
  type WaitlistDisplayOutcome,
  WaitlistOutcomeView,
} from './WaitlistOutcomeView';

interface WaitlistSuccessViewProps {
  readonly hold?: GoldenPathAdmissionReason | null;
  readonly recheckAdmission?: boolean;
  readonly outcome?: WaitlistDisplayOutcome;
  readonly onRetry?: () => void;
  /** Optional contact email shown in the completion receipt. */
  readonly email?: string | null;
  /** jov.ie handle held by the reservation profile, when one exists. */
  readonly reservedHandle?: string | null;
  /** When places open again, only for an artist held because today is full. */
  readonly placesOpenAt?: string | null;
}

export function WaitlistSuccessView({
  hold,
  recheckAdmission,
  outcome = 'pending',
  onRetry,
  email,
  reservedHandle,
  placesOpenAt,
}: Readonly<WaitlistSuccessViewProps>) {
  useEffect(() => {
    if (
      outcome !== 'save_failed' &&
      outcome !== 'rate_limited' &&
      outcome !== 'receipt_unavailable'
    ) {
      track(ONBOARDING_FUNNEL_EVENTS.WAITLIST_CONFIRMATION_VIEWED, {
        surface: 'waitlist_receipt',
        outcome,
        ...WAITLIST_FRONT_DOOR_CONTEXT,
      });

      const syntheticRunId = globalThis.sessionStorage?.getItem(
        PRODUCTION_WAITLIST_CANARY_STORAGE_KEY
      );
      if (syntheticRunId) {
        void fetch('/api/canary/waitlist/receipt', {
          method: 'POST',
          headers: { [PRODUCTION_WAITLIST_CANARY_RUN_HEADER]: syntheticRunId },
        }).finally(() => {
          globalThis.sessionStorage?.removeItem(
            PRODUCTION_WAITLIST_CANARY_STORAGE_KEY
          );
        });
      }
    }
  }, [outcome]);

  const view = (
    <WaitlistOutcomeView
      hold={hold}
      recheckAdmission={recheckAdmission}
      outcome={outcome}
      onRetry={onRetry}
      email={email}
      reservedHandle={reservedHandle}
      placesOpenAt={placesOpenAt}
    />
  );
  if (isHeldOutcome(outcome)) return view;
  return (
    <AuthLayout
      formTitle='Sign-up status'
      showFormTitle={false}
      showFooterPrompt={false}
      layoutVariant='stack'
      chrome='splash-b'
    >
      {view}
    </AuthLayout>
  );
}
