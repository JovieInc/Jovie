'use client';

import { useEffect, useId, useRef } from 'react';
import type { NotificationChannel } from '@/types/notifications';

export type SubmitState =
  | { kind: 'idle' }
  | { kind: 'pending' }
  | { kind: 'pending_confirmation'; channel: NotificationChannel }
  | { kind: 'subscribed'; channel: NotificationChannel }
  | { kind: 'error'; message: string; invalidChannel?: NotificationChannel };

export function useAlertGrowthValidation(
  submitState: SubmitState,
  channel: NotificationChannel
) {
  const phoneInputId = useId();
  const emailInputId = useId();
  const consentId = useId();
  const errorId = useId();
  const phoneInputRef = useRef<HTMLInputElement>(null);
  const emailInputRef = useRef<HTMLInputElement>(null);
  const isFieldInvalid =
    submitState.kind === 'error' && submitState.invalidChannel === channel;
  const descriptionIds = isFieldInvalid ? `${consentId} ${errorId}` : consentId;

  useEffect(() => {
    if (submitState.kind !== 'error') return;
    if (submitState.invalidChannel === 'sms') phoneInputRef.current?.focus();
    if (submitState.invalidChannel === 'email') emailInputRef.current?.focus();
  }, [submitState]);

  return {
    phoneInputId,
    emailInputId,
    consentId,
    errorId,
    phoneInputRef,
    emailInputRef,
    isFieldInvalid,
    descriptionIds,
  };
}

export const US_COUNTRY_CODE = 'US';

export function getInputValidationError(
  isSms: boolean,
  phoneE164: string | null,
  email: string | null
): string | null {
  if (isSms && !phoneE164) return 'Please enter a valid US phone number.';
  if (!isSms && !email) return 'Please enter a valid email address.';
  return null;
}
